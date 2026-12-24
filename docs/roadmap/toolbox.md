---
title: 调试工具速查与学习资料
description: "GDB、OpenOCD、J-Link、逻辑分析仪、示波器、perf、ftrace、strace、Wireshark 与 ASan 的学习资料、常用命令和练习方法。"
type: reference
stage: 3
level: 3
tags: [调试工具, GDB, OpenOCD, J-Link, perf, ftrace, strace, Wireshark]
platform: STM32 / Linux 主机 / ARM 嵌入式 Linux
software: GDB 13+、OpenOCD 0.12+、Linux 6.6 LTS、perf、ftrace、strace、tcpdump、Wireshark、ASan、Valgrind
refs: GDB、OpenOCD、SEGGER J-Link、Linux perf/ftrace、strace、tcpdump、Wireshark、Valgrind 官方文档
verified: 2026-12
status: 理论说明
limits: 命令参数随芯片、内核和工具版本变化，执行前需核对目标环境
---
# 调试工具速查与学习资料

## 怎么用这一页

这一页解决两个问题：**工具该学什么、去哪里学**，以及**现场常用命令是什么**。不要从头背到尾，先根据问题选一条线：

- MCU 死机、HardFault、打断点：GDB + OpenOCD 或 J-Link
- 通信时序、PWM、总线异常：逻辑分析仪 + 示波器
- Linux 性能、内存、系统调用：perf + ftrace + strace + ASan/Valgrind
- 网络超时、断连、丢包：`ss` + tcpdump + Wireshark
- GPU kernel 正确性与性能：compute-sanitizer + cuda-gdb + Nsight Systems + Nsight Compute

如果问题还没判断清楚属于哪一层，先看 [故障排查专题](./troubleshooting) 的分层表；MCU 专用流程看 [调试与排错](./debug)，Linux 性能测量看 [性能分析](./profiling)。

## 一、工具与资料总表

| 工具 | 解决的问题 | 推荐资料 | 最小练习 |
| --- | --- | --- | --- |
| GDB | 崩溃现场、断点、调用栈、内存查看 | [GDB 官方手册](https://sourceware.org/gdb/documentation/) | 用 core dump 打印完整调用栈 |
| OpenOCD | SWD/JTAG 调试服务、烧录、复位 | [OpenOCD 文档](https://openocd.org/doc/html/index.html) | 用命令行完成下载、复位、断点 |
| J-Link | SEGGER 调试探针、RTT、GDB Server | [J-Link 产品与文档](https://www.segger.com/products/debug-probes/j-link/) | `JLinkExe` 连接板卡并读取芯片信息 |
| 逻辑分析仪 | 数字时序与协议解码 | [Saleae 文档](https://www.saleae.com/)、[sigrok Wiki](https://sigrok.org/wiki/Main_Page) | 抓一次 I2C 并读出地址和 ACK |
| 示波器 | 电平、电源纹波、时钟与模拟信号 | [SparkFun 示波器入门](https://learn.sparkfun.com/tutorials/how-to-use-an-oscilloscope/all) | 测 PWM 频率、占空比和电源纹波 |
| perf | CPU 热点、调用栈、硬件事件 | [perf wiki](https://perf.wiki.kernel.org/) | 对一个循环抓 `perf record` 并生成报告 |
| ftrace | 内核函数调用树、调度与中断事件 | [Linux ftrace 文档](https://docs.kernel.org/trace/ftrace.html) | 用 `function_graph` 抓一次文件读取 |
| strace | 系统调用、阻塞点、错误码 | [strace 官网](https://strace.io/) | 用 `strace -c` 找出调用最多的 syscall |
| tcpdump / Wireshark | 抓包、握手、重传、RST 与协议分析 | [tcpdump 文档](https://www.tcpdump.org/)、[Wireshark 文档](https://www.wireshark.org/docs/) | 抓一次 TCP 连接并按时间线解释 |
| ASan / Valgrind | 越界、UAF、内存泄漏、未定义行为 | [ASan 文档](https://clang.llvm.org/docs/AddressSanitizer.html)、[Valgrind 手册](https://valgrind.org/docs/manual/manual.html) | 故意写越界并读出精确行号 |
| GPU 工具 | kernel 错误、同步竞争、性能瓶颈 | [CUDA 工具文档](https://docs.nvidia.com/cuda/) | 用 `compute-sanitizer` 抓一次越界 |

## 二、GDB

### 要学什么

先学“启动方式、断点、栈、内存、线程”五件事，再学远程调试和 watchpoint。嵌入式场景还要理解 ELF、调试符号、优化等级以及 `-O0 -g` 与 release 构建的区别。

### 常用命令

```bash
# 启动用户态程序或附加到进程
gdb ./service
gdb -p 1234
gdb ./service core

# 常用批处理
(gdb) set pagination off
(gdb) run
(gdb) bt full
(gdb) thread apply all bt
(gdb) info registers
(gdb) x/16gx 0x7fffffffe000
(gdb) break src/main.c:42
(gdb) watch sensor_value
(gdb) continue
(gdb) quit
```

MCU 远程调试：

```bash
arm-none-eabi-gdb build/firmware.elf
(gdb) target extended-remote :3333
(gdb) monitor reset halt
(gdb) load
(gdb) break main
(gdb) continue
```

### 练习标准

- 能不看教程写出 `bt`、`info registers`、`x`、`watch` 的用途。
- 能从 core dump 判断 SIGSEGV、SIGABRT 和普通退出分别该看什么。
- 能在没有 IDE 的情况下完成下载、复位、断点、查看变量。
- 知道优化构建下变量显示 `<optimized out>` 时该改编译选项还是看汇编。

## 三、OpenOCD

### 要学什么

理解三类配置文件：`interface`（调试器）、`target`（芯片）和板级脚本；理解 SWD 引脚、复位方式、Flash bank 与半主机。学会用 telnet 或 GDB 连上调试服务，而不是只会点 IDE 按钮。

### 常用命令

```bash
# 启动调试服务
openocd -f interface/stlink.cfg -f target/stm32f4x.cfg

# 一条命令完成烧录并复位
openocd -f interface/stlink.cfg -f target/stm32f1x.cfg \
  -c "program build/firmware.elf verify reset exit"

# 连接 OpenOCD 命令行
telnet localhost 4444
(ocd) flash info 0
(ocd) reset halt
(ocd) flash write_image erase build/firmware.bin 0x08000000
(ocd) reset run
```

### 练习标准

- 能说出 `interface`、`target`、`transport`、`adapter speed` 分别控制什么。
- 能解释 GDB 的 `monitor` 命令和 OpenOCD 命令的关系。
- 能在 GDB 连不上时检查 SWD 引脚复用、目标供电、时钟和复位配置。
- 能区分“Flash 烧进去了但没运行”和“根本没有连上目标”。

## 四、J-Link

### 要学什么

J-Link 与 OpenOCD 解决同一类问题，区别在工具链、驱动和 RTT。学习重点是命令行烧录、GDB Server、RTT 日志，以及芯片型号与供电电压的匹配。

### 常用命令

```bash
# 交互式烧录（Windows 可直接运行 JLink.exe）
JLinkExe -device STM32F407VG -if SWD -speed 4000
(JLink) connect
(JLink) erase
(JLink) loadfile build/firmware.hex
(JLink) r
(JLink) g
(JLink) exit

# 给 GDB 提供远程调试服务
JLinkGDBServer -device STM32F407VG -if SWD -speed 4000

# RTT 日志需要固件中增加 RTT 控制块，然后用客户端读取
JLinkRTTClient
```

### 练习标准

- 能用 `JLinkExe` 连接目标并读出芯片型号、电压和 Flash 信息。
- 能通过 `JLinkGDBServer` 让 GDB 打断点并观察变量。
- 能用 RTT 输出日志，且知道它不依赖 UART 引脚。
- 能判断 `Cannot connect to target` 是接线、供电、复位还是接口速度问题。

## 五、逻辑分析仪

### 要学什么

重点不是“看见高低电平”，而是设置采样率、通道、触发条件、协议解码和测量时间关系。嵌入式里最常用 UART、I2C、SPI、CAN 和 GPIO 调试。

### 常用操作

1. 先接好共地、探头和触发条件，采样率至少覆盖信号最高频率的数倍。
2. 触发放在起始位、片选下降沿、ACK 位或异常脉冲上。
3. 添加对应协议解码器，核对地址、读写位、数据和停止条件。
4. 同时抓一个 GPIO 标志位和总线信号，把软件执行点放进时间线。

若使用 PulseView / sigrok 命令行，可先查设备列表再采样：

```bash
sigrok-cli --list-supported
sigrok-cli -d fx2lafw --config samplerate=24M --samples 10M -o capture.sr
sigrok-cli -i capture.sr -P uart:baudrate=115200:rx=0
```

### 练习标准

- 能抓出 UART 一个字节的起始位、8 个数据位和停止位。
- 能判断 I2C 无 ACK 是地址错误、从机忙还是上拉问题。
- 能测量两个 GPIO 翻转之间的时间差，并解释任务延迟。
- 知道采样率不够时波形会失真，数字通道不能替代示波器看模拟波形。

## 六、示波器

### 要学什么

学习探头、带宽、采样率、触发、耦合方式、带宽限制、测量项和接地安全。示波器负责看“电压随时间怎么变”，与逻辑分析仪分工明确。

### 常用设置

| 场景 | 设置 |
| --- | --- |
| 测 PWM 频率和占空比 | 电压档位先粗后细，触发设为上升沿，打开频率和占空比测量 |
| 看电源纹波 | 打开带宽限制，使用短地线或弹簧地针，必要时 AC 耦合 |
| 看复位脉冲 | 单次触发，触发条件设为下降沿，观察复位脚与供电的先后关系 |
| 看通信上升沿 | 测上升时间，确认上拉电阻、负载和寄生电容是否导致边沿过慢 |
| 看电机启动瞬态 | 同时看电源轨与使能信号，确认是否存在跌落或振铃 |

### 练习标准

- 能正确设置探头衰减比，避免读数差了 10 倍。
- 能用单次触发抓到一次偶发复位脉冲。
- 能区分“信号幅度正常但边沿太慢”和“电源轨真的跌落”。
- 知道接地夹接错位置可能造成短路或引入测量噪声。

## 七、perf

### 要学什么

先学 `top`、`record`、`report`、`stat`、`script` 五个入口，再了解采样频率、调用栈展开、火焰图和权限限制。性能问题先测量 CPU 热点和事件计数，再改代码。

### 常用命令

```bash
# 实时看热点
perf top -p $(pidof service)

# 采样 10 秒并保留调用栈
perf record -F 99 -g -p $(pidof service) -- sleep 10
perf report

# 统计事件
perf stat -e cycles,instructions,cache-misses,context-switches \
  -p $(pidof service) -- sleep 5

# 查看系统调用和事件
perf trace -p $(pidof service)
perf list
perf script > out.perf
```

火焰图需要搭配 `stackcollapse-perf.pl` 与 `flamegraph.pl`，或使用 `perf script report` 相关工具。采样频率越高，观测越细，但对系统干扰也越大；短时间抓取后立即停止。

### 练习标准

- 能对一个故意写死的循环抓热点并定位函数。
- 能解释用户态、内核态和等待时间的比例。
- 能根据 `cache-misses`、`context-switches` 判断是内存访问还是调度问题。
- 知道 `perf_event_paranoid` 导致权限失败时该调整什么，以及生产环境不应随意放开。

## 八、ftrace

### 要学什么

理解 `function`、`function_graph`、事件追踪三类 tracer，知道 tracefs 路径、缓冲区大小与开销。适合分析启动慢、内核函数耗时、调度延迟和中断关断。

### 常用命令

```bash
# 较新内核通常使用 tracefs
cd /sys/kernel/tracing

echo 0 > tracing_on
echo function_graph > current_tracer
echo 1 > tracing_on
# 运行待分析操作
echo 0 > tracing_on
cat trace | head -100
```

事件追踪示例：

```bash
echo 1 > events/sched/sched_switch/enable
echo 1 > events/irq/enable
echo 1 > tracing_on
cat trace
echo 0 > tracing_on
```

使用 `trace-cmd` 时：

```bash
trace-cmd record -p function_graph -g do_initcalls
trace-cmd report | head -100
```

### 练习标准

- 能用 `function_graph` 找出调用树中最耗时的函数。
- 能用 `sched_switch` 事件观察任务切换和延迟尖峰。
- 知道 `function_graph` 开销大，不能长时间全量开启。
- 能通过 `buffer_size_kb` 和过滤条件控制追踪数据量。

## 九、strace

### 要学什么

把系统调用看作程序与内核的边界。先学 `-f`、`-tt`、`-T`、`-e`、`-o`、`-c`，再学如何根据 `EAGAIN`、`EINTR`、`ENOENT`、`ETIMEDOUT` 判断阻塞与错误路径。

### 常用命令

```bash
# 跟踪所有线程并显示相对时间和耗时
strace -f -tt -T -p $(pidof service)

# 只跟踪文件操作
strace -e trace=openat,read,write,close ./service

# 统计每个系统调用的次数与总耗时
strace -c ./service

# 保存到文件，避免终端影响被测进程
strace -f -o trace.log ./service
```

### 练习标准

- 能用 `strace -c` 找出循环里反复 `openat` 的代码。
- 能判断程序卡在 `read`、`futex`、`connect` 还是 `wait4`。
- 知道 strace 开销很大，生产环境只做短时间、窄范围追踪。
- 能把 `strace` 与 `perf` 结合：前者看调用边界，后者看函数热点。

## 十、tcpdump 与 Wireshark

### 要学什么

先看懂 TCP 三次握手、数据传输、ACK、重传、FIN 与 RST，再学习过滤表达式和连接状态。抓包前先确认抓的是哪块网卡、哪个端口和哪个时间窗口。

### 常用命令

```bash
# 抓取指定端口并保存完整包
tcpdump -i any -nn -s 0 -w capture.pcap 'tcp port 8080'

# 读取抓包并显示时间戳和地址
tcpdump -r capture.pcap -nn -tttt

# 查看连接状态与持有者
ss -tnp
ss -tan state close-wait
```

把 `capture.pcap` 用 Wireshark 打开，按连接过滤，检查握手是否完成、谁先发 FIN、是否出现大量重传或 RST。若是二进制协议，再补协议解析器或对照十六进制内容。

### 练习标准

- 能在一个 TCP 会话中找出握手、请求、响应和关闭四段。
- 能根据 `CLOSE-WAIT` 堆积判断应用没有调用 `close`。
- 能区分“应用没发出去”“链路丢包”和“对端不回 ACK”。
- 能用 `ss` 和抓包互相印证，而不是只看应用日志里的 timeout。

## 十一、ASan、UBSan 与 Valgrind

### 要学什么

先区分编译期消毒器和动态分析器：ASan/UBSan 需要重新编译、开销较低；Valgrind 不需要重编译，开销较高但对未修改程序有效。理解越界、UAF、双重释放、未初始化读取和泄漏的差别。

### 常用命令

```bash
# 编译并运行 ASan + UBSan
gcc -fsanitize=address,undefined -fno-omit-frame-pointer -g app.c -o app
./app

# 运行 Valgrind 泄漏检查
valgrind --leak-check=full --show-leak-kinds=all ./app

# 生成并查看 core，再用 GDB 读取
ulimit -c unlimited
./app
gdb ./app core
```

### 练习标准

- 能故意制造一次数组越界，读出文件、行号和访问宽度。
- 能区分内存泄漏、内存碎片和页缓存增长。
- 能解释为什么写越界有时不会立刻崩溃，但会在别处出现异常。
- 知道交叉编译到嵌入式板卡时消毒器依赖目标平台运行库。

## 十二、GPU 与 AI Infra 调试工具

这一组先知道用途，具体优化方法在独立知识库的 [GPU 架构与 CUDA](https://tmr370458.github.io/ai-infra-knowledge-base/ai-infra/gpu) 和 [算子开发与优化](https://tmr370458.github.io/ai-infra-knowledge-base/ai-infra/operators) 中展开。

| 工具 | 用途 | 常用命令 |
| --- | --- | --- |
| `nvidia-smi` | 查看 GPU、显存、温度和进程占用 | `nvidia-smi`、`nvidia-smi dmon -s pucm` |
| Nsight Systems | 看 CPU/GPU 时间线和 kernel 调度 | `nsys profile -o report ./app`、`nsys stats report.nsys-rep` |
| Nsight Compute | 看单个 kernel 的占用率、吞吐和访存瓶颈 | `ncu --set full -o report ./app`、`ncu -i report.ncu-rep` |
| compute-sanitizer | 检查 kernel 越界、竞态、未初始化读取 | `compute-sanitizer --tool memcheck ./app` |
| cuda-gdb | 调试 GPU kernel 中的线程与断点 | `cuda-gdb --args ./app` |
| PyTorch profiler | 看算子耗时、显存和 CPU/GPU 交互 | `torch.profiler.profile(...)` |

GPU 调试最容易被忽略的是“同步”：`cudaMemcpy` 默认同步拷贝、隐式同步和 kernel 启动是异步的，纯 CPU 计时会把等待时间算进错误位置。先用 Nsight Systems 看时间线，再用 Nsight Compute 下钻单个 kernel。

## 十三、学习顺序

1. 先用 **GDB + OpenOCD/J-Link** 建立“下载、断点、变量、调用栈”的基本手感。
2. 再学**逻辑分析仪和示波器**：把软件行为与引脚/电源波形对应起来。
3. 进入 Linux 后补 **strace、ASan、Valgrind**：先解决崩溃和内存问题。
4. 再做性能时学 **perf、ftrace、tcpdump/Wireshark**。
5. 进入 GPU 与 AI Infra 后补 **nsys、ncu、compute-sanitizer、cuda-gdb**。

每个工具至少完成一次“制造一个问题 → 用工具抓到证据 → 修复 → 用同一方法确认恢复”。只看命令清单不算会，能独立解释一条证据链才算会。

## 关联章节

- [调试与排错](./debug)：MCU 故障处理与 HardFault
- [性能分析](./profiling)：Linux 性能与内存问题
- [故障排查专题](./troubleshooting)：按现象选择工具
- [GPU 架构与 CUDA](https://tmr370458.github.io/ai-infra-knowledge-base/ai-infra/gpu)：GPU 工具的实际场景
- [AI Infra 总览](https://tmr370458.github.io/ai-infra-knowledge-base/ai-infra/)：GPU、算子和推理系统路线
