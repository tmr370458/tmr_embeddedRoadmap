---
title: Linux 方向知识栈
description: "嵌入式 Linux 岗位知识栈：系统编程、驱动、BSP、调试与加分项，按面试频率排序并给出最小达标线。"
type: guide
stage: 3
direction: linux
level: 3
frequency: high
tags: [求职, Linux, 知识栈, 驱动]
---
# Linux 方向知识栈

Linux 岗的面试是**一条链**：从应用层问到驱动层，再问到内核机制。任何一层断了都会掉分。

## 面试频率排序

| 排序 | 主题 | 频率 | 典型问法 |
| --- | --- | --- | --- |
| 1 | 系统编程 | ★★★ | 进程线程、IPC、epoll |
| 2 | 字符设备驱动 | ★★★ | `file_operations`、`copy_to_user` |
| 3 | 并发与同步 | ★★★ | 自旋锁、互斥锁、中断上下文 |
| 4 | 设备树 | ★★★ | `compatible` 怎么匹配 |
| 5 | 调试 | ★★★ | oops、内存泄漏、strace |
| 6 | BSP / 启动流程 | ★★ | u-boot、根文件系统、交叉编译 |
| 7 | 网络编程 | ★★ | TCP 状态、粘包 |
| 8 | 构建系统 | ★ | Yocto / Buildroot |

## 0. 前置：基础

达不到这一层，后面的内容看了也白看。

| 项 | 要求 |
| --- | --- |
| shell | 常用命令、管道、重定向、脚本 |
| 文件与权限 | `rwx`、`chmod`、`umask`、硬链接与软链接 |
| 进程与信号 | `fork` / `exec` / `wait`、`SIGTERM` 与 `SIGKILL` |
| 构建 | Makefile 看得懂，会写简单规则 |
| C 语言 | 指针、内存、结构体，见 [C 语言](../base/c) |

## 1. 系统编程

### 要解决的问题

在用户态完成文件、进程、线程、网络、IPC 的操作。

### 必须能讲清

**进程与线程**

- `fork` 之后父子进程共享什么、复制什么（写时复制）
- 线程共享地址空间，进程不共享
- `pthread` 的 `join` 和 `detach` 区别

**IPC 五种**

| 方式 | 特点 | 场景 |
| --- | --- | --- |
| 管道 | 半双工、亲缘进程 | shell 管道 |
| 消息队列 | 有边界、可优先 | 任务分发 |
| 共享内存 | 最快 | 大数据共享，需自己加锁 |
| 信号量 | 计数同步 | 配合共享内存 |
| socket | 可跨机器 | 网络、本地域 |

**IO 多路复用**

```c
/* epoll 三件套 */
int ep = epoll_create1(0);
epoll_ctl(ep, EPOLL_CTL_ADD, fd, &ev);
epoll_wait(ep, events, MAX, timeout);
```

**追问**：select / poll / epoll 的区别？

| | select | poll | epoll |
| --- | --- | --- | --- |
| 复杂度 | O(n) | O(n) | O(1) |
| fd 上限 | 1024 | 无 | 无 |
| 触发方式 | 水平 | 水平 | 水平 + 边缘 |
| 适用 | 少量连接 | 中等 | 大量连接 |

**加分**：能说出边缘触发必须配非阻塞 IO，且要一次读完。

### 面试会怎么问

> “写一个 TCP 服务器，1 万个连接，用什么模型？”

答题路径：epoll 边缘触发 + 非阻塞 + 线程池 → 讲清为什么不用 select → 讲清惊群怎么避免（`EPOLLEXCLUSIVE`）。

### 最小验证

- [ ] 写一个 epoll 服务器，能处理 1000 个连接
- [ ] 用共享内存 + 信号量做一个生产者消费者
- [ ] 能讲清 fork 后文件描述符的引用计数

## 2. 字符设备驱动

### 要解决的问题

让用户态程序能通过 `/dev/xxx` 访问硬件。

### 最小骨架

```c
static int my_open(struct inode *i, struct file *f) { return 0; }
static ssize_t my_read(struct file *f, char __user *buf,
                       size_t n, loff_t *off)
{
    if (copy_to_user(buf, kbuf, n)) return -EFAULT;
    return n;
}

static const struct file_operations fops = {
    .owner = THIS_MODULE,
    .open  = my_open,
    .read  = my_read,
};
```

### 必须能讲清

- `file_operations` 里每个回调什么时候被调用
- `copy_to_user` / `copy_from_user` 为什么不能直接解引用
- 主设备号和次设备号的作用
- `insmod` / `rmmod` 时资源怎么申请和释放
- 为什么用 `miscdevice` 或 `cdev` 注册

### 面试会怎么问

> “驱动 probe 函数没被调用，怎么查？”

答题路径：设备树 `compatible` 是否匹配 → `of_match_table` 是否写对 → 驱动是否编译进内核 → `dmesg` 有没有报错 → 用 `/sys/bus/platform/devices` 确认设备存在。

### 最小验证

- [ ] 写一个 hello 字符驱动，能 `cat /dev/hello`
- [ ] 故意写错 `compatible`，用 `dmesg` 定位
- [ ] 用 `strace` 观察用户态调用了哪些 syscall

## 3. 并发与同步

### 要解决的问题

多核、中断、抢占同时存在时，保护共享数据。

### 四种机制

| 机制 | 能睡眠 | 场景 |
| --- | --- | --- |
| 自旋锁 | 否 | 短临界区、中断上下文 |
| 互斥锁 | 是 | 长临界区、进程上下文 |
| 原子操作 | 否 | 单个计数 |
| RCU | 否（读侧） | 读多写少 |

### 必须能讲清

- 中断上下文为什么不能用互斥锁（会睡眠）
- 自旋锁为什么要关本地中断（`spin_lock_irqsave`）
- 原子操作能保证什么、不能保证什么（复合操作不行）
- RCU 的宽限期是什么意思

### 面试会怎么问

> “中断里要访问一个链表，用户态也要改，怎么保护？”

答题路径：方案一自旋锁 + `irqsave`；方案二读写锁；方案三 RCU（读多写少时最优）→ 讲清各自的代价。

## 4. 设备树

### 要解决的问题

把硬件描述从内核代码里分离出来，一块内核支持多种板子。

### 必须能讲清

```text
&i2c1 {
    status = "okay";
    sensor@48 {
        compatible = "vendor,sensor";
        reg = <0x48>;
    };
};
```

- `compatible` 怎么和驱动的 `of_match_table` 匹配
- `reg` 的含义（I2C 地址 / 寄存器基址 + 长度）
- `status = "okay"` 的作用
- 编译流程：`.dts` → `dtc` → `.dtb` → 内核解析

### 面试会怎么问

> “加了一个新传感器，设备树要怎么改？”

答题路径：找总线节点 → 加子节点 → 写 `compatible` 和 `reg` → 改 `status` → 重新编译 dtb → 用 `/proc/device-tree` 验证。

## 5. 调试

### 要解决的问题

内核出问题时，能把现象定位到代码行。

### 四个必会工具

| 工具 | 用途 |
| --- | --- |
| `dmesg` | 看内核日志，`probe` 失败第一站 |
| `strace` | 看系统调用，定位用户态卡在哪 |
| `gdb` + `vmlinux` | 调试内核，看调用栈 |
| `perf` | 性能热点，找 CPU 占用异常 |

### 必须能讲清

**oops 分析**

```text
Unable to handle kernel NULL pointer dereference at 00000000
PC is at my_probe+0x2c/0x80
```

步骤：拿到 PC → `addr2line -e vmlinux` → 定位到源码行 → 看寄存器值 → 推断空指针来源。

**内存泄漏**

- `kmemleak` 打开后看未释放的分配
- `/proc/meminfo` 观察增长
- 自己封装的 `kmalloc` / `kfree` 加计数

**卡死**

- `sysrq` 导出所有 CPU 的栈
- 看是否在等锁、等 IO
- `hung_task` 超时日志

### 面试会怎么问

> “系统跑一段时间就 OOM，怎么查？”

答题路径：`/proc/meminfo` 确认泄漏 → `kmemleak` 或 slab 统计找模块 → 定位分配点 → 看是否漏 `kfree` → 加引用计数检查。

## 6. BSP 与启动流程

### 要解决的问题

把 Linux 跑到一块新板子上。

### 启动链

```text
ROM → SPL → u-boot → kernel → initramfs / rootfs → init
```

### 必须能讲清

- u-boot 的作用：初始化 DDR、加载内核、传设备树
- 内核参数 `bootargs` 常用项
- 根文件系统三种形式（initramfs、NFS、Flash）
- 交叉编译工具链怎么选（`arm-linux-gnueabihf` vs `aarch64-linux-gnu`）

### 面试会怎么问

> “板子起不来，串口什么都没有，从哪查？”

答题路径：电源 → 时钟 → DDR 初始化 → u-boot 是否跑起来 → 串口波特率 → 引导介质 → 逐级缩小。

## 7. 网络编程

### 必须能讲清

- TCP 三次握手、四次挥手，`TIME_WAIT` 的作用
- 粘包怎么处理（长度前缀或分隔符）
- `SO_REUSEADDR` 解决什么
- 长连接怎么保活（心跳）

### 面试会怎么问

> “为什么会有粘包？怎么解决？”

答题路径：TCP 是字节流，没有消息边界 → 应用层加长度前缀 → 或固定分隔符 → 或定长。

## 8. 构建系统

### 加分项，不必须

- Yocto：层（layer）、配方（recipe）、`bitbake`
- Buildroot：菜单配置、包管理
- 能说清“为什么公司用 Yocto 不用 Buildroot”（可定制、可复用、支持多板）

## 最小达标线

达不到这条线，先别投 Linux 驱动岗：

- [ ] shell 和 Makefile 能独立写
- [ ] 多线程 + 线程同步能写对，能讲清死锁
- [ ] epoll 服务器能从零写出来
- [ ] 字符设备驱动能独立写，包括 `ioctl`
- [ ] 设备树能改，能解释 `compatible` 匹配
- [ ] 能分析一次 oops，定位到源码行
- [ ] 有一个能讲 15 分钟的 Linux 项目

## 6 个月怎么排

| 月 | 内容 |
| --- | --- |
| 1 | shell、Makefile、文件 IO、进程线程 |
| 2 | IPC、socket、epoll，写一个网关雏形 |
| 3 | 内核基础、字符设备驱动 |
| 4 | 设备树、platform 框架、中断与并发 |
| 5 | BSP：交叉编译、u-boot、根文件系统 |
| 6 | 调试专项 + 项目收尾 + 面试准备 |

**12 个月版**：把 5、6 月各扩成两个月，加入 Yocto 和真实板卡移植。

## MCU 转 Linux 的现实建议

如果已有 MCU 基础，优势是**硬件和调试**，短板是**操作系统和并发**。

最省力的路径：

1. 先用 Linux 做应用（串口采集 + 上报），建立“用户态”直觉
2. 再写字符驱动，理解内核态与用户态的边界
3. 最后碰 BSP，不要一上来就啃 u-boot

## 下一步

- 项目怎么写：[项目模板](../projects)
- 面试怎么答：[Linux 面试题](./questions)
- 底座不牢：[C 语言](../base/c) · [计算机基础](../base/cs)
