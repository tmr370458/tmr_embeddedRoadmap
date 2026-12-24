---
title: 故障排查专题
description: "把嵌入式现场最常见的问题整理成证据链：HardFault、偶发复位、总线锁死、RTOS 栈溢出、Linux 崩溃、CPU 高占用、内存泄漏、网络超时与内核 oops。"
type: knowledge
stage: 3
level: 3
tags: [故障排查, GDB, perf, ftrace, strace, 逻辑分析仪]
platform: STM32 Cortex-M / Linux ARM32 与 ARM64 / x86 主机
software: GDB 13+、OpenOCD 0.12+、perf、ftrace、strace、ASan、Valgrind、Wireshark
refs: GDB、OpenOCD、Linux perf/ftrace、ASan、Wireshark 官方文档与站内调试章节
verified: 2026-12
status: 理论说明
limits: 案例用于训练定位思路，当前环境未逐项复现；命令参数需按目标板和内核版本调整
---
# 故障排查专题

## 要解决的问题

工程现场的大部分时间不是“写功能”，而是“解释为什么它不工作”。真正拉开差距的不是记住更多命令，而是形成固定的证据链：**先复现，再取现场，再缩小范围，最后才改代码。** 跳过前面几步直接猜，最容易出现“改了一个地方暂时好了，过两天又回来”的循环。

这一页把 MCU 与 Linux 的常见故障放在同一张排查地图里。先判断问题属于哪一层，再选工具；不要手里只有 `printf` 就什么故障都用打印。

## 先判断：什么时候看代码，什么时候看波形

| 怀疑方向 | 首选工具 | 先收集什么证据 |
| --- | --- | --- |
| 程序跑飞、空指针、数组越界 | GDB、故障寄存器、map 文件、ASan/UBSan | PC/LR、CFSR/HFSR、调用栈、出错地址 |
| 电源跌落、复位、时钟不稳 | 示波器 | 复位脚、供电纹波、时钟和使能时序 |
| 总线无应答、数据错位、时序不满足 | 逻辑分析仪 | SDA/SCL、MOSI/MISO/SCK、片选、ACK 位 |
| 任务延迟、优先级反转、周期抖动 | 逻辑分析仪、RTOS trace、栈水位 | 时间戳、上下文切换点、阻塞原因 |
| Linux 进程异常退出 | 退出码、core dump、GDB、dmesg | 信号编号、调用栈、内存映射、OOM 记录 |
| CPU 占用高但不知道谁在跑 | `top`、`perf`、`ftrace` | 用户态/内核态比例、热点函数与调用栈 |
| 内存缓慢增长或分配失败 | `/proc/<pid>/smaps`、ASan、Valgrind、kmemleak | RSS 趋势、泄漏点、slab 与页缓存 |
| 网络偶发超时、断连、半包 | `ss`、`strace`、`tcpdump`、Wireshark | 连接状态、阻塞系统调用、重传与 RST |
| 内核 oops、驱动 probe 失败 | `dmesg`、`addr2line`、`ftrace`、GDB | 出错指令、模块名、调用栈、设备树匹配 |

一个实用顺序是：**软件崩溃先抓现场，硬件异常先看波形，性能问题先量再改，网络问题先抓连接状态和数据包。**

## 案例 1 · MCU 进入 HardFault

**现象**：设备运行几分钟后进入 `HardFault_Handler`，重新上电偶尔恢复正常，但没有规律。

**证据**：

1. 在故障处理函数里保存 `SCB->CFSR`、`SCB->HFSR`、`SCB->BFAR`、`SCB->MMFAR`。
2. 从 MSP/PSP 栈帧中取出出错时的 `PC` 和 `LR`。
3. 用 `arm-none-eabi-addr2line -e firmware.elf <pc>` 或反汇编定位到源码行。

**定位**：若 `CFSR` 的 `PRECISERR` 置位且 `BFAR` 指向上某个外设地址，通常是外设时钟没有使能就访问寄存器；若 `PC` 为 0 或随机值，则更像函数指针为空或被栈溢出覆盖。

**修复**：先补时钟使能或空指针检查，再用栈填充法或 RTOS 的 `uxTaskGetStackHighWaterMark()` 验证栈余量。修复后故意复现一次同类故障，确认处理函数仍能抓到准确的 PC，而不是把异常掩盖掉。

**关联**：[调试与排错](./debug) · [底层机制](./low-level)

## 案例 2 · 偶发复位，日志里没有任何异常

**现象**：设备在电机启动或无线发送时偶发重启，串口没有 HardFault 记录。

**证据**：

1. 读取 MCU 的复位原因寄存器，区分上电复位、看门狗、软件复位和低电压复位。
2. 用示波器同时观察供电轨和复位脚，触发条件设为电压跌落或复位脉冲。
3. 对照复位发生时刻，检查大电流负载、LDO 余量和去耦电容位置。

**定位**：如果复位原因寄存器显示低电压或没有软件异常，而示波器在电机启动瞬间看到供电轨跌落，根因是电源与瞬态负载，不是 C 代码。

**修复**：增加储能与去耦、限制电机启动电流、给关键外设单独稳压；软件侧增加上电延时和欠压保护。验证时要在最坏负载下连续触发，而不是只看空载波形。

**关联**：[电路与数电](./circuit) · [可靠性设计](./reliability) · [低功耗设计](./low-power)

## 案例 3 · I2C 通信卡死或偶发无 ACK

**现象**：程序在等待 I2C 标志位时卡死，或读回来的数据偶尔全为 `0xFF`。

**证据**：用逻辑分析仪抓 SDA、SCL 和片选，检查起始条件、7 位地址、读写位、ACK 位、时钟拉伸和停止条件。总线一直为低时，还要确认是从机拉低 SDA，还是主机在异常状态没有释放总线。

**定位**：常见原因包括上拉电阻过大导致上升沿过慢、从机地址左移/右移写错、重复起始条件不对、缺少超时退出，或者主从电平不匹配。软件卡死往往只是“没有 ACK 却不退出”的表现。

**修复**：给阻塞等待加超时和总线恢复流程，修正上拉与电平，必要时降低时钟频率；修复后用逻辑分析仪确认最慢边沿和 ACK 都满足时序，而不是只看功能恢复正常。

**关联**：[通信协议](./protocols)

## 案例 4 · RTOS 任务偶尔超时，优先级越高越严重

**现象**：高优先级控制任务偶尔错过周期，低优先级日志任务运行后更容易出现。

**证据**：

1. 记录任务就绪、阻塞、抢占的时间点，用 GPIO 翻转或 RTOS trace 画出时间线。
2. 查看每个任务的最小栈水位和队列深度。
3. 检查共享资源是否用互斥量保护，以及持有互斥量期间是否做了长耗时操作。

**定位**：若高优先级任务等待低优先级任务持有的互斥量，而中优先级任务持续抢占，就会出现优先级反转；若高优先级任务本身栈溢出，则会覆盖邻近内存，表现为随机超时或死机。

**修复**：使用支持优先级继承的互斥量，缩短临界区，把日志和大块拷贝移出关键路径；栈大小按实测水位留余量。验证时人为增加低优先级任务的负载，观察高优先级周期是否仍稳定。

**关联**：[RTOS](./rtos) · [RTOS 深入](./rtos-deep)

## 案例 5 · Linux 进程异常退出

**现象**：服务运行一段时间后消失，脚本只看到退出码 `139` 或 `134`。

**证据**：`139 = 128 + 11` 表示 SIGSEGV，`134 = 128 + 6` 表示 SIGABRT。先看 `dmesg` 是否有 OOM 或段错误记录，再检查 core dump 是否开启：

```bash
ulimit -c unlimited
cat /proc/sys/kernel/core_pattern
gdb ./service core
(gdb) bt full
(gdb) info registers
(gdb) thread apply all bt
```

**定位**：`bt full` 看崩溃函数和局部变量；如果栈顶在 `free` 或 `malloc`，优先怀疑堆越界、重复释放或 use-after-free。若是 SIGKILL 且 `dmesg` 有 OOM killer 记录，则要查 RSS 增长与内存限制，而不是当成普通崩溃。

**修复**：开启 ASan/UBSan 复现，修复越界或生命周期错误；补上资源释放路径和退出码日志。修复后在压力测试下连续运行，确认同一输入不再触发崩溃。

**关联**：[Linux 系统编程](./system-programming) · [性能分析](./profiling)

## 案例 6 · CPU 占用很高，但业务量并不大

**现象**：设备空闲时 CPU 仍接近 100%，串口响应变慢，温度明显升高。

**证据**：

```bash
top -H -p $(pidof service)
perf top -p $(pidof service)
perf record -g -p $(pidof service) -- sleep 10
perf report
```

**定位**：先看 `us`、`sy`、`wa` 比例。用户态热点可能是忙等循环、无界重试或哈希冲突；内核态热点可能是频繁系统调用、锁竞争或中断过多。若热点是 `poll` 或 `epoll_wait`，说明线程数量或超时设置有问题；若热点集中在某个业务函数，再看它是否在无效轮询。

**修复**：用事件等待替代忙等，合并频繁系统调用，限制日志和重连频率。修改后用同一负载复测 CPU 比例与尾延迟，确认优化没有把问题搬到别的线程。

**关联**：[性能分析](./profiling) · [系统架构与可测试性](./architecture)

## 案例 7 · 内存持续上涨或偶发分配失败

**现象**：服务跑几天后 RSS 翻倍，最终重启；或者总内存还有余量，但 `malloc` 开始失败。

**证据**：

```bash
PID=$(pidof service)
watch -n 5 "grep -E 'VmRSS|VmSize|Threads' /proc/$PID/status"
valgrind --leak-check=full --show-leak-kinds=all ./service
```

也可以在调试构建中开启 ASan：`gcc -fsanitize=address,undefined -g`。嵌入式裁剪系统若跑不了 Valgrind，就用 ASan 或自定义分配统计。

**定位**：RSS 单调上涨通常是未释放对象、缓存无上限或连接泄漏；RSS 稳定但分配失败更可能是碎片或池耗尽。注意区分页缓存、slab 和真正的进程堆泄漏，不要只看 `free` 的剩余值。

**修复**：补释放路径、给缓存设置上限、改用固定大小内存池；泄漏修复后用相同业务压测观察 RSS 斜率是否回到平坦。内核模块泄漏可用 `kmemleak` 或 slab 统计辅助判断。

**关联**：[性能分析](./profiling) · [Linux 内存管理](./linux-memory)

## 案例 8 · 网络连接偶发超时或断开

**现象**：客户端偶尔收不到响应，重连后恢复；日志里只有“timeout”，没有更具体的错误。

**证据**：

```bash
ss -tnp | grep service
strace -f -tt -T -p $(pidof service)
tcpdump -i any -nn -w capture.pcap 'tcp port 8080'
```

用 Wireshark 打开 `capture.pcap`，按三次握手、数据传输、ACK、重传、RST 的顺序对照时间线。

**定位**：连接处于 `SYN-SENT` 说明对端不可达或被防火墙丢弃；`CLOSE-WAIT` 堆积通常是应用没有关闭连接；`strace` 长时间不返回可能卡在 `read`、`connect` 或锁等待；大量重传则要查链路、对端处理速度和发送缓冲区。

**修复**：补超时、半关闭处理和断线重连，限制重连退避；修复后再抓一次包，确认没有残留的连接和未释放 fd。

**关联**：[网络与物联网接入](./network) · [Linux 系统编程](./system-programming)

## 案例 9 · Linux 内核 oops 或驱动 probe 失败

**现象**：加载驱动模块时打印 oops，或设备树节点存在但 `probe` 始终不进入。

**证据**：

```bash
dmesg | tail -80
journalctl -k -b | tail -80
cat /sys/bus/platform/devices/*/driver
cat /proc/device-tree/.../compatible
```

**定位**：oops 日志先看 `Unable to handle kernel ...` 附近的 PC、LR 和调用栈，用 `addr2line -e vmlinux <address>` 结合内核版本定位；若没有 oops 而是 probe 不执行，核对 `compatible` 字符串、设备树节点 `status`、驱动是否编进内核或模块、时钟和 GPIO 资源是否可选。

**修复**：补齐资源释放和错误路径，避免在 `probe` 中访问尚未准备好的硬件；修改设备树后重新编译 dtb 并确认实际加载的是新文件。验证时既看 `dmesg` 是否干净，也看 `/sys` 下设备与驱动是否真正绑定。

**关联**：[Linux 驱动开发](./linux-driver) · [嵌入式 Linux](./embedded-linux)

## 排查记录模板

每次遇到非平凡故障，都按下面的格式留一份记录。它既方便复盘，也能直接变成项目文档和深度讲解的素材：

```text
问题：
首次出现时间 / 复现条件 / 影响范围：

现象与退出码：

已收集证据：
  日志：
  寄存器 / 调用栈：
  波形 / 抓包：
  版本与配置：

缩小范围的过程：
  排除了哪些层：
  最小复现：
  根因判断及证据：

修复方案：
  改了什么：
  为什么不会再发生：

验证：
  复测命令：
  指标变化：
  遗留风险：
```

## 常见误区

| 误区 | 为什么危险 | 更好的做法 |
| --- | --- | --- |
| 一上来就改代码 | 没有证据，容易掩盖真正根因 | 先保存现场，再形成可验证假设 |
| 只加 `printf` | 打印改变时序，还可能阻塞中断和任务 | 关键路径用 GPIO 翻转、trace 或缓冲日志 |
| 看到重传就怪网络 | 可能是对端处理慢或发送缓冲区配置 | 同时看抓包、连接状态和应用阻塞点 |
| 看到内存高就加内存 | 泄漏或越界仍然存在 | 先区分泄漏、缓存、碎片与正常峰值 |
| 只验证“现在能跑” | 故障可能是条件触发 | 用故障注入和压力条件复测 |

## 最小验证

1. 人为触发一次空指针访问，能从故障寄存器或 core dump 定位到源码行。
2. 人为制造一次 I2C 无 ACK，能从逻辑分析仪波形读出地址与应答位。
3. 人为让一个 RTOS 任务栈溢出，能被栈水位或检测机制发现。
4. 用 `perf` 找出一个故意写入的死循环热点，并说明用户态与内核态差异。
5. 用 `strace -c` 找出一个程序里调用次数最多的系统调用。
6. 用一个最小 TCP 程序复现半关闭或慢客户端，能用 `ss` 和抓包解释状态变化。
7. 故意加载一个资源申请失败的驱动模块，能从 `dmesg` 说明错误路径是否回滚干净。

## 关联章节

- [调试工具速查与学习资料](./toolbox)：本文所用工具的官方资料、常用命令与练习标准
- [调试与排错](./debug)：MCU 侧 HardFault、GDB、map 文件与栈溢出的基础方法
- [性能分析](./profiling)：perf、ftrace、strace 与内存问题的完整测量流程
- [Linux 系统编程](./system-programming)：进程、文件描述符、epoll 与信号
- [网络与物联网接入](./network)：socket、断线重连与抓包
- [Linux 驱动开发](./linux-driver)：字符设备、设备树匹配与错误路径
- [RTOS 深入](./rtos-deep)：任务栈、优先级反转与同步机制
- [实践项目与验收](./practice-projects)：把故障注入写进项目测试计划
- [GPU 架构与 CUDA](https://tmr370458.github.io/ai-infra-knowledge-base/ai-infra/gpu)：GPU kernel 正确性与性能定位
- [算子开发与优化](https://tmr370458.github.io/ai-infra-knowledge-base/ai-infra/operators)：算子验证、数值稳定性与性能分析
