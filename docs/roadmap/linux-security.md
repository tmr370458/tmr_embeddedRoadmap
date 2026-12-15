---
title: 嵌入式 Linux 安全
description: "威胁建模、Secure Boot 信任链、FIT 签名、dm-verity、密钥存储、调试口生命周期、capabilities/seccomp、签名 OTA 与防回滚，一套设备安全边界清单。"
type: knowledge
stage: 3
level: 3
tags: [Linux, 安全, Secure Boot, dm-verity, 密钥]
---
# 嵌入式 Linux 安全

## 要解决的问题

「固件加了 CRC」不等于安全，「开了 SSH 密码」也不等于安全。设备一旦出货，攻击者可以拆机、读 Flash、接调试口、重放旧固件。安全要解决的是**资产、攻击面、信任根和恢复能力**四件事，而不是某一个开关。

这一页给一套能落地的检查顺序：先建模，再建信任链，再收紧接口，最后验证更新与恢复。

## 前置知识

[Bootloader 与 OTA](./bootloader) 的签名与回滚，[初始化与启动优化](./systemd) 的启动流程。

## 必须掌握

- 威胁建模：资产、攻击面、缓解措施
- Secure Boot 信任链：ROM → SPL → U-Boot → kernel → rootfs
- FIT 镜像签名、dm-verity、IMA
- 密钥存储：OTP、TEE、TPM、安全元件
- 调试口与生产模式
- Linux capabilities、seccomp、只读根文件系统
- 签名 OTA、防回滚与恢复

## 一、先写威胁模型

没有威胁模型的「安全加固」通常是给自己找麻烦。用一张表把话说清楚：

| 资产 | 攻击面 | 影响 | 缓解 |
| --- | --- | --- | --- |
| 固件 | 升级接口、调试口 | 植入后门 | 签名、关闭调试 |
| 设备身份密钥 | Flash、内存 | 冒充设备 | OTP/TEE 存储、每设备密钥 |
| 用户数据 | 存储、网络 | 泄露 | 加密、最小权限 |
| 控制指令 | 网络、串口 | 误动作/破坏 | 认证、白名单 |
| 升级通道 | 服务器、传输 | 降级/劫持 | TLS、签名、防回滚 |

先问三个问题：攻击者能物理接触设备吗？能控制网络吗？能拿到一台样机做逆向吗？答案不同，方案完全不同。

## 二、Secure Boot 信任链

```text
BootROM（不可改）
  → 验证 SPL / 第一阶段引导
    → 验证 U-Boot
      → 验证 kernel + DTB（FIT 签名）
        → 挂载 dm-verity 保护的 rootfs
```

每一级都必须验证下一级，且验证公钥不能被上一级之外的代码替换。常见实现：

- U-Boot 的 `CONFIG_FIT_SIGNATURE`，用公钥验证 FIT 镜像
- ARM Trusted Firmware 的链式验证
- OP-TEE 作为安全世界，保存密钥和做验签

**只签 kernel 不签 rootfs 是半套安全**：攻击者可以改 rootfs 里的服务，照样拿到控制权。rootfs 完整性用 dm-verity（块级哈希树）或 IMA（文件级度量）。

## 三、dm-verity 与只读根文件系统

dm-verity 为每个块建哈希，根哈希由内核命令行或签名数据提供。任何块被改，读取时就会返回 I/O 错误。

```bash
veritysetup format rootfs.img rootfs.hash
veritysetup verify rootfs.img rootfs.hash "$ROOT_HASH"
```

配合只读挂载：

```text
rootfs 只读 + overlayfs 可写层
```

这样攻击者改了运行中的文件，重启就恢复；持久化数据放到单独的可写分区，并做加密或完整性保护。

## 四、密钥放哪

| 方案 | 安全性 | 成本 | 适用 |
| --- | --- | --- | --- |
| 固件里写死 | 低，读 Flash 即得 | 最低 | 不推荐 |
| OTP/eFuse | 中，读出受限制 | 低 | 公钥哈希、设备 ID |
| TEE/安全世界 | 高 | 中 | 私钥运算、attestation |
| TPM/安全元件 | 高 | 高 | 设备身份、密钥存储 |

原则：**公钥可以公开，私钥永远不进设备**。设备端只保存公钥或公钥哈希；签名在服务器或 HSM 完成。每台设备最好有独立身份密钥，避免一台被破全部沦陷。

密钥轮换要提前设计：固件里保留一个「密钥版本」，新公钥用旧私钥签名后下发；旧公钥泄露时，通过版本号拒绝旧签名。

## 五、调试口与生产模式

开发阶段需要 UART、JTAG、ADB、SSH；量产必须按策略关闭或加认证：

- 熔断调试口，或设置「生产模式」位
- 关闭 U-Boot 命令行和网络启动
- 禁用 root 空密码，SSH 只允许密钥
- 关闭不必要的服务，减少攻击面
- 保留一个受控的恢复通道，但恢复镜像也必须验签

**不要用「隐藏菜单」当安全**。攻击者能读 Flash，就能找到你的隐藏命令。

## 六、最小权限

```bash
# 给服务只留必要 capability
setcap cap_net_bind_service=+ep /usr/bin/myserver

# systemd 单元里收紧
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
RestrictAddressFamilies=AF_INET AF_INET6
```

能不用 root 就不用 root；必须用，就拆成小服务加 capability，而不是整个程序 `setuid(0)`。seccomp 再进一步限制可调用的系统调用，但规则要从实际 trace 生成，不要拍脑袋。

## 七、签名 OTA 与防回滚

```text
服务器：固件 → 哈希 → 私钥签名 → 元数据（版本、长度、哈希）
设备：下载 → 验签 → 校验版本 > 当前 → 写入备用区 → 重启切换
```

三个必须项：

1. **签名覆盖元数据**，不能只签固件体，否则版本号可被改
2. **防回滚计数器**存在 OTP/TEE，只能增加
3. **失败恢复**：新固件启动失败自动回旧区，且旧区不能被提前擦掉

## 八、验证清单

| 测试 | 方法 | 合格线 |
| --- | --- | --- |
| 未签名镜像 | 替换 kernel 后启动 | 拒绝启动并记录 |
| 篡改 rootfs | 改一个文件 | dm-verity 报错或拒绝挂载 |
| 旧版本固件 | 重放旧签名包 | 防回滚计数器拒绝 |
| 调试口 | 量产配置启动 | 无法进入命令行/无法读 Flash |
| 服务权限 | `ps`、`getcap` | 非 root、capability 最小 |
| 恢复流程 | 破坏当前固件 | 能回到可用旧固件 |

## 九、常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 签名了还能刷 | 只签 kernel 没签 rootfs | 全链路验签 + dm-verity |
| 旧固件能降级 | 版本号在可写区 | 单调计数器放 OTP/TEE |
| 私钥进了镜像 | 构建脚本写死 | 私钥只在 HSM/签名机 |
| 调试口关不掉 | 只改配置没熔断 | 生产模式 + eFuse |
| 服务全是 root | 图省事 | 拆服务 + capability |
| 恢复通道是后门 | 恢复镜像不验签 | 恢复也走签名 |

## 十、验收

- [ ] 能给定设备写出资产、攻击面、缓解措施三列表
- [ ] 能画出从 BootROM 到 rootfs 的信任链
- [ ] 能解释 dm-verity 与 IMA 的区别
- [ ] 能设计一套密钥存储与轮换方案
- [ ] 能验证未签名、篡改、降级三种攻击都被拒绝

## 关联章节

- [Bootloader 与 OTA](./bootloader)：签名、A/B 与回滚
- [初始化与启动优化](./systemd)：启动链与服务权限
- [Linux 存储与 I/O](./linux-storage)：只读根与持久化分区
