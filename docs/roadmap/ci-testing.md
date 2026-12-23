---
title: CI/CD 与硬件在环测试
description: "从主机单元测试、交叉编译、静态分析，到 QEMU 仿真、硬件在环、产物归档与签名发布：一套嵌入式持续集成流水线，含 GitHub Actions 与自托管 runner 示例。"
type: knowledge
stage: 3
level: 3
tags: [CI, 测试, GitHub Actions, HIL, 工程化]
platform: 通用主机 / 交叉编译目标 / 自托管板卡
software: CMake 3.20+、CTest、GitHub Actions、QEMU、GDB / OpenOCD
refs: GitHub Actions 文档、CMake/CTest 文档、QEMU 文档
verified: 2026-12
status: 理论说明
limits: HIL runner 需要自备硬件与供电控制，示例不是开箱即用的生产流水线
---
# CI/CD 与硬件在环测试

## 要解决的问题

嵌入式项目最容易出现的回归不是「代码编译不过」，而是「编译过了、上板不对」。手工验证依赖某台电脑、某个板子、某根线，换个人就复现不了。CI 的价值是把「能构建、能测、能追溯」变成每次提交都自动发生的事。

这一页按成本从低到高排五层测试，再给一条能落地的最小流水线。

## 前置知识

[工程化能力](./engineering) 的 CMake、CTest、Sanitizer，[交叉编译与工具链](./toolchain) 的 sysroot。

## 必须掌握

- 主机单元测试与目标板测试的分工
- 交叉编译在 CI 里的缓存与复现
- 静态分析与警告策略
- QEMU 仿真能测什么、不能测什么
- 硬件在环（HIL）的触发、复位与结果回传
- 产物归档、版本标记与签名

## 一、五层测试金字塔

| 层级 | 跑在哪 | 能发现什么 | 成本 | 频率 |
| --- | --- | --- | --- | --- |
| 主机单元测试 | x86 runner | 纯逻辑、协议、状态机 | 低 | 每次提交 |
| 交叉编译 | x86 runner | 工具链、头文件、链接 | 低 | 每次提交 |
| 静态分析 | x86 runner | 空指针、越界、未初始化 | 低 | 每次提交 |
| QEMU 仿真 | x86 runner | 启动、驱动 probe、系统集成 | 中 | 每次合并 |
| 硬件在环 | 自托管 runner + 板子 | 真实外设、时序、功耗 | 高 | 每日/发布前 |

原则：**能下沉到上一层的测试，不要放到下一层**。业务逻辑不要依赖板子，否则 CI 永远跑不快。

## 二、最小流水线

```yaml
name: firmware-ci
on:
  push:
    branches: [master]
  pull_request:

jobs:
  host:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Configure
        run: cmake -S . -B build-host -DENABLE_SANITIZERS=ON -DCMAKE_BUILD_TYPE=Debug
      - name: Build
        run: cmake --build build-host -j
      - name: Test
        run: ctest --test-dir build-host --output-on-failure

  firmware:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Install toolchain
        run: sudo apt-get update && sudo apt-get install -y gcc-arm-none-eabi
      - name: Configure
        run: cmake -S . -B build-fw -DCMAKE_TOOLCHAIN_FILE=cmake/arm-none-eabi.cmake
      - name: Build
        run: cmake --build build-fw -j
      - name: Size gate
        run: |
          size=$(arm-none-eabi-size build-fw/firmware.elf | awk 'NR==2 {print $1+$2}')
          echo "flash=$size"
          test "$size" -lt 262144
      - uses: actions/upload-artifact@v4
        with:
          name: firmware-${{ github.sha }}
          path: build-fw/firmware.*
```

三个细节：

- **产物名带 commit**，出问题能追溯到代码
- **大小门禁**用退出码，不用人眼看日志
- **不要在 CI 里 `|| true`**，那等于把失败藏起来

## 三、缓存与可复现

工具链和依赖下载最耗时，缓存 key 要绑定版本：

```yaml
- uses: actions/cache@v4
  with:
    path: ~/.cache/toolchain
    key: toolchain-${{ runner.os }}-${{ hashFiles('tools/toolchain.version') }}
```

可复现要求记录：工具链版本、CMake 版本、编译器路径、配置选项、子模块 commit。产物旁边放一个 `build-info.json`，比在聊天记录里找「当时用的哪个版本」可靠。

## 四、静态分析与警告

最低配：`-Wall -Wextra -Werror`。再加 `cppcheck` 或 `clang-tidy`，但不要一次开几百条规则：

```bash
cppcheck --enable=warning,performance,portability \
  --error-exitcode=1 -I include src/
```

`--error-exitcode=1` 是关键，否则 CI 永远绿。新项目从零告警开始，老项目先冻结存量，只拦新增。

## 五、QEMU 能测什么

能测：启动流程、设备树匹配、platform probe、字符设备、文件系统挂载、网络协议栈基本路径。

不能测：真实时序、模拟外设精度、功耗、EMC、掉电行为。

```bash
qemu-system-aarch64 -M virt -cpu cortex-a53 -m 512M -nographic \
  -kernel Image -dtb virt.dtb \
  -append "console=ttyAMA0 root=/dev/vda" \
  -drive file=rootfs.ext4,format=raw,if=virtio
```

在 QEMU 里跑一个 smoke test：启动到登录、加载模块、`dmesg` 无 error、跑一次用户态测试，然后关机。退出码由脚本控制，别只看串口输出。

## 六、硬件在环

HIL 的核心不是「有块板子」，而是**可自动复位、可自动烧录、可自动判定**：

```text
CI job → 自托管 runner → USB 继电器复位 → 烧录 → 串口抓日志 → 匹配关键字 → 退出码
```

最小实现：

- 自托管 runner 接在板子旁边
- `pyocd`/`openocd` 烧录
- 串口脚本等待 `TEST PASS`，超时失败
- 继电器或 USB hub 控制复位
- 每个用例独立复位，避免状态污染

HIL 不要每次提交都跑全量，按标签触发：`hil`、`nightly`、`release`。板子资源有限，排队和超时策略要写清楚。

## 七、发布与签名

```text
tag → 构建 → 测试 → 生成 bin/hex → 计算哈希 → 签名 → 归档 → 发布
```

签名私钥放 CI secret 是最低配，更好的是放 HSM 或独立签名服务。产物至少保留：elf、bin、map、`build-info.json`、测试报告、签名文件。

版本号建议 `major.minor.patch+commit`，固件头里写死版本和构建时间，设备上报时能对上。

## 八、常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| CI 绿但上板挂 | 只编译不测 | 加 QEMU smoke 或 HIL |
| 构建结果每次不同 | 时间戳/路径进二进制 | 可复现构建，固定环境 |
| 缓存导致旧依赖 | key 没绑版本 | key 加锁文件哈希 |
| HIL 偶发失败 | 没复位/串口残留 | 每例复位、清缓冲 |
| 测试跑太久 | 全量在每次提交跑 | 分层 + 标签触发 |
| 私钥进日志 | 脚本 `set -x` | 关闭敏感变量回显 |

## 九、验收

- [ ] 每次提交自动跑主机单测和交叉编译
- [ ] 静态分析有非零退出码门禁
- [ ] QEMU 能跑一次启动到关机的 smoke test
- [ ] HIL 能自动复位、烧录、判定并回传结果
- [ ] 产物可追溯到 commit、工具链和配置

## 关联章节

- [工程化能力](./engineering)：CMake、CTest、GDB
- [交叉编译与工具链](./toolchain)：工具链与 sysroot
- [嵌入式 Linux](./embedded-linux)：QEMU 与内核构建
