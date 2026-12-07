---
title: 初始化系统与启动优化
description: "从内核交接给第一个进程讲起，解释 systemd 单元、依赖与启动顺序，并给出把嵌入式设备启动时间从 30 秒压到 5 秒的可操作方法。"
type: knowledge
stage: 3
level: 3
tags: [systemd, 启动优化, init, 服务管理]
---
# 初始化系统与启动优化

## 要解决的问题

内核启动完之后，板子上还没有你的程序。中间隔着「第一个用户态进程」和「一堆服务的启动顺序」。这一层出了问题，表现为三种症状：**设备开机黑屏很久、服务时有时无不稳定、改了配置重启不生效**。

会写驱动的人很多，能从内核交给 init 一直捋到应用起来的少。这一页补的就是这一段。

## 前置知识

- 能在板子上跑起来一个程序（[交叉编译与工具链](./toolchain)）
- 知道进程与信号（[Linux 系统编程](./system-programming)）
- 会用 `dmesg` 和 `strace`

## 必须掌握

- 启动链路：BootROM → U-Boot → 内核 → init → 应用
- PID 1 的职责：回收孤儿进程、转发信号、拉起服务
- systemd 单元类型：service / socket / timer / target
- 依赖关系：`After` 与 `Requires` 的区别
- 服务生命周期：`Type=simple` 与 `Type=notify` 的差异
- 启动优化：并行化、延迟启动、裁剪、预链接
- 日志：`journalctl` 的过滤与持久化

## 一、启动链路

```text
上电
 └─► BootROM        芯片固化代码，从启动介质读第一级引导
      └─► SPL / U-Boot   初始化 DRAM、加载内核与设备树
           └─► 内核     解压、初始化子系统、挂载根文件系统
                └─► init（PID 1）  拉起服务
                     └─► 你的应用
```

排查启动问题，第一步永远是**分段计时**。不知道慢在哪一段，优化都是猜。

| 段 | 从哪看 | 典型耗时 |
| --- | --- | --- |
| BootROM + SPL | 串口最早那几行 | 几十毫秒 |
| U-Boot | `U-Boot SPL` 到 `Starting kernel` | 0.3–2 秒 |
| 内核 | `Starting kernel` 到 `Run /sbin/init` | 0.5–5 秒 |
| init + 服务 | `Run /sbin/init` 到应用就绪 | 1–30 秒，差距最大 |

内核段可以用 `initcall_debug` 拿到每个初始化函数的耗时：

```bash
# 内核命令行加参数
initcall_debug printk.time=1

# 启动后按耗时排序
dmesg | grep initcall | sort -k5 -t: -n | tail -20
```

## 二、PID 1 到底做什么

内核启动的最后一个动作是执行 `/sbin/init`，这个进程就是 PID 1。它的三件事必须清楚：

1. **孤儿进程回收**：任何父进程退出的子进程都会被挂到 PID 1 名下，PID 1 必须负责 `wait`，否则变成僵尸
2. **信号转发**：PID 1 对大多数信号有特殊处理，容器里 `kill -9 1` 无效就是这个原因
3. **服务编排**：按依赖顺序拉起其它进程

自己写一个最小的 init 只用几十行（fork + exec + waitpid 循环），这也是理解 systemd 为什么复杂的最好方式：一旦要处理依赖、重启、日志、并行，手写 init 会迅速失控。

## 三、systemd 单元

一个最简服务单元，放在 `/etc/systemd/system/gateway.service`：

```ini
[Unit]
Description=Serial gateway
After=network.target
Wants=network.target

[Service]
Type=simple
ExecStart=/usr/bin/gateway -c /etc/gateway.conf
Restart=on-failure
RestartSec=2
User=root
Environment=LOG_LEVEL=info

[Install]
WantedBy=multi-user.target
```

### After 不等于 Requires

这是最容易搞错的一组：

| 配置 | 含义 | 用错会怎样 |
| --- | --- | --- |
| `After=network.target` | 只保证顺序，不保证对方启动成功 | 网络没起来，你的服务照样启动然后失败 |
| `Requires=network.target` | 对方失败则自己也失败 | 网络抖动一次，服务被连带停掉 |
| `Wants=network.target` | 想要对方起来，但对方失败不影响自己 | 最常用，容错最好 |
| `BindsTo=` | 对方消失自己立刻停 | 适合强绑定的硬件服务 |

**实践结论**：顺序用 `After`，依赖用 `Wants`，只有在「对方停我也必须停」时才用 `Requires`。

### Type=simple 与 Type=notify

`Type=simple` 的意思是「进程一 fork 出来就算启动成功」。如果你的程序启动后要花 3 秒初始化硬件，systemd 会在这 3 秒里认为服务已就绪，后续依赖它的服务可能抢跑。

`Type=notify` 要求程序主动调用 `sd_notify(0, "READY=1")` 告知就绪：

```c
#include <systemd/sd-daemon.h>

int main(void)
{
    if (hw_init() != 0) {
        sd_notifyf(0, "STATUS=hardware init failed");
        return 1;
    }

    sd_notify(0, "STATUS=ready");
    sd_notify(0, "READY=1");

    app_run();
    return 0;
}
```

配合单元里的 `Type=notify` 和 `TimeoutStartSec=30`，就能做到「真正就绪才算启动完成」。

## 四、启动优化

按收益从大到小排，不要一上来就编译内核。

| 手段 | 典型收益 | 代价 |
| --- | --- | --- |
| 砍掉不需要的服务 | 3–10 秒 | 无，纯收益 |
| 服务并行化（去掉多余 `After`） | 1–5 秒 | 需要理清真实依赖 |
| 应用延迟启动（等真正需要时再起） | 1–5 秒 | 首次使用有延迟 |
| 换更小的根文件系统（busybox） | 1–3 秒 | 功能受限 |
| 内核裁剪 | 0.5–2 秒 | 要反复试错 |
| 关闭串口控制台打印 | 0.1–0.5 秒 | 调试变难 |

先用 `systemd-analyze` 看总量和关键路径：

```bash
systemd-analyze                  # 总耗时
systemd-analyze blame            # 每个服务耗时，从大到小
systemd-analyze critical-chain   # 关键路径，只有这条链上的才值得优化
```

**只有出现在 `critical-chain` 里的服务才值得优化。** 一个耗时 8 秒但不在关键路径上的服务，删掉也不会让开机变快。

识别可以砍掉的服务：

```bash
systemctl list-unit-files --state=enabled
systemctl list-dependencies multi-user.target
```

嵌入式场景常见可以关掉的：`systemd-resolved`（不用 DNS）、`bluetooth`、`ModemManager`、`avahi-daemon`、`cups`。

## 五、日志

`journalctl` 比 `dmesg` 更完整，因为它同时收录内核和用户态日志：

```bash
journalctl -u gateway.service -f          # 跟踪单个服务
journalctl -b -1 -p err                   # 上一次启动的错误
journalctl --since "10 min ago" -o short  # 最近 10 分钟
journalctl -k                             # 只看内核
```

**默认日志在内存里，重启就丢。** 嵌入式设备要持久化，需要建目录并改配置：

```bash
mkdir -p /var/log/journal

# /etc/systemd/journald.conf
[Journal]
Storage=persistent
SystemMaxUse=64M
```

Flash 寿命有限的设备，建议 `Storage=volatile` 配合应用自己写关键日志，别让 journal 把 eMMC 写坏。

## 六、最小验证

| 步骤 | 做法 | 合格线 |
| --- | --- | --- |
| 1 | `systemd-analyze` 看总耗时 | 有明确数字，不是「感觉挺快」 |
| 2 | `critical-chain` 找出最长链 | 能说出前三个耗时服务 |
| 3 | 停用一个服务后重启计时 | 时间真的变短，证明它在关键路径上 |
| 4 | 拔网线后启动 | 服务不因网络缺失而卡死 |
| 5 | `journalctl -b -1` | 能看到上一次异常启动的记录 |
| 6 | 连续重启 10 次 | 应用每次都能起来，无竞态 |

第 4 步最容易被忽略：很多设备的服务在无网络时会卡在 DNS 解析上，现场断网就开不了机。

## 七、常见错误与排查

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 服务开机不启动 | 没 `systemctl enable`，或 `WantedBy` 写错 | `systemctl is-enabled` 确认 |
| 服务启动成功但功能不可用 | `Type=simple` 提前判定就绪 | 改 `Type=notify` 或加 `ExecStartPre` 等待 |
| 改了配置重启无效 | 改了 `/lib/systemd/system` 里的原文件 | 改 `/etc/systemd/system`，或 `systemctl daemon-reload` |
| 服务反复重启 | `Restart=always` 掩盖了真实错误 | 先看 `journalctl -u`，再决定重启策略 |
| 重启后时间跳变 | 没有 RTC，NTP 同步前时间是错的 | 早期服务不要依赖绝对时间 |
| 开机慢但 blame 里找不到 | 慢在 `ExecStartPre` 或 udev | 看 `critical-chain`，别只看 blame |
| 日志占满 Flash | journal 未限制大小 | 设 `SystemMaxUse` |
| 断电后文件系统损坏 | 没有只读根或日志型文件系统 | 用 overlayfs 或 ext4 + `data=journal` |

## 八、验收

- [ ] 能画出从 BootROM 到应用就绪的完整链路，并给每段标时间
- [ ] 能用 `initcall_debug` 找出最慢的内核初始化函数
- [ ] 能写出一个 `Type=notify` 的服务，并说明它比 `simple` 好在哪
- [ ] 能说清 `After` 与 `Requires` 的区别，并给出各自的使用场景
- [ ] 能把一台设备的启动时间优化 30% 以上，并说明每一秒从哪省下来
- [ ] 能配置日志持久化，并解释为什么 Flash 设备要限制大小

## 关联章节

- [嵌入式 Linux](./embedded-linux)：内核与根文件系统从哪来
- [交叉编译与工具链](./toolchain)：把服务程序编到板子上
- [性能分析](./profiling)：启动时间是性能分析的第一课
- [Linux 系统编程](./system-programming)：服务程序本身的写法
