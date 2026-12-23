---
title: 调试与排错
description: "“能写出来”和“能修好”是两种能力。面试里问“你怎么定位一个偶发死机”，考的就是这一页。调试能力决定你交付的速度，也决定别人敢不敢把项目交给你。"
type: knowledge
tags: [调试, HardFault, GDB, 排错]
platform: STM32F103 / STM32F407（Cortex-M3 / M4）
software: arm-none-eabi-gcc 12+、GDB 13+、OpenOCD 0.12+
refs: ARMv7-M 架构手册、GDB 与 OpenOCD 官方文档
verified: 2026-12
status: 理论说明
limits: 示例以 STM32 为主，其他 Cortex-M 芯片需对照对应参考手册
---

# 调试与排错

## 要解决的问题

“能写出来”和“能修好”是两种能力。面试里问“你怎么定位一个偶发死机”，考的就是这一页。**调试能力决定你交付的速度，也决定别人敢不敢把项目交给你。**

## 前置知识

[底层机制](./low-level) 完成，知道栈、向量表、链接段。

## 必须掌握

- HardFault 现场分析与寄存器解读
- GDB + OpenOCD 的断点、watchpoint、内存查看
- map 文件定位 RAM/Flash 不足
- 栈溢出、野指针、未对齐访问的典型现象
- 逻辑分析仪与示波器的分工
- 分层排查：电源 → 时钟 → 复位 → 外设 → 代码

## 核心知识

### 分层排查：顺序不能乱

```text
1. 电源     每路电压对不对，纹波多大
2. 时钟     晶振起振了吗，PLL 锁了吗，SystemCoreClock 是多少
3. 复位     复位脚电平、复位原因寄存器
4. 下载/启动 BOOT 引脚、向量表、能否停在 main
5. 外设     寄存器有没有被写进去，时钟使能了吗
6. 代码     逻辑、时序、并发
```

**80% 的“玄学问题”在前三步。** 一上来就单步调试代码，是最慢的路径。

### HardFault：先看四个寄存器

进入 `HardFault_Handler` 时，硬件把现场压进了栈。先确认用的是哪个栈（MSP 或 PSP），再取栈帧：

```c
void HardFault_Handler(void)
{
    __asm volatile (
        "tst lr, #4        \n"   /* 看 EXC_RETURN 的 bit2 */
        "ite eq            \n"
        "mrseq r0, msp     \n"   /* 用的是主栈 */
        "mrsne r0, psp     \n"   /* 用的是进程栈 */
        "b hardfault_report\n"
    );
}

/* r0 指向栈帧：R0 R1 R2 R3 R12 LR PC xPSR */
void hardfault_report(uint32_t *frame)
{
    volatile uint32_t pc = frame[6];   /* 出错的那条指令地址 */
    volatile uint32_t lr = frame[5];   /* 谁调用的 */
    volatile uint32_t psr = frame[7];
    (void)pc; (void)lr; (void)psr;

    /* 在这里打断点，用 map 文件/反汇编把 pc 翻译成函数名 */
    for (;;) { }
}
```

同时读两个状态寄存器，能立刻区分原因：

| 寄存器 | 关键位 | 含义 |
| --- | --- | --- |
| `SCB->CFSR` | `IACCVIOL` | 取指越权（跳到非法地址） |
| | `DACCVIOL` | 数据访问越权（野指针写） |
| | `UNALIGNED` | 未对齐访问 |
| | `IBUSERR` / `PRECISERR` | 总线错误，常见于访问未使能外设 |
| `SCB->HFSR` | `FORCED` | 由上面的可配置错误升级而来 |
| | `VECTTBL` | 向量表读取失败（VTOR 配错） |

```c
void hardfault_dump(void)
{
    volatile uint32_t cfsr = SCB->CFSR;
    volatile uint32_t hfsr = SCB->HFSR;
    volatile uint32_t mmfar = SCB->MMFAR;
    volatile uint32_t bfar  = SCB->BFAR;
    (void)cfsr; (void)hfsr; (void)mmfar; (void)bfar;
}
```

**典型对应**

| 现象 | 常见原因 |
| --- | --- |
| `PRECISERR` + BFAR 是外设地址 | 外设时钟没使能就访问寄存器 |
| `IACCVIOL` + PC 是 0 或随机值 | 函数指针为空 / 栈被踩 |
| `UNALIGNED` | 强制转换 `uint32_t*` 到一个奇地址 |
| 进 HardFault 前刚调用 memcpy | 目标缓冲区溢出 |

### GDB + OpenOCD

不依赖 IDE 的调试方式，面试和 Linux 环境都用得上：

```bash
# 终端 1：启动调试服务
openocd -f interface/stlink.cfg -f target/stm32f4x.cfg

# 终端 2：连接
arm-none-eabi-gdb build/firmware.elf
(gdb) target extended-remote :3333
(gdb) monitor reset halt
(gdb) load
(gdb) break main
(gdb) continue
```

常用命令：

| 命令 | 用途 |
| --- | --- |
| `info registers` | 看全部寄存器 |
| `x/16wx 0x20000000` | 按字查看内存 |
| `watch var` | 变量被改时停下（硬件 watchpoint，数量有限） |
| `bt` | 调用栈（需栈未被破坏） |
| `disassemble /m` | 源码与汇编混合 |
| `monitor reset halt` | 通过 OpenOCD 复位并停住 |

**watchpoint 是查“谁改了我的变量”的最快手段**，比加打印快得多。

### map 文件：RAM 不够时唯一可信的账本

```bash
arm-none-eabi-size build/firmware.elf
#    text    data     bss     dec     hex
#   24512    1024    8192   33728    83c0
```

- `text`：Flash 中的代码 + 常量
- `data`：有初值的全局变量（占用 Flash 和 RAM）
- `bss`：无初值的全局变量（只占 RAM）

**RAM 占用 ≈ data + bss + heap + stack**。栈溢出往往不是“用得多”，而是某个任务/中断嵌套太深。

在 map 文件里按大小排序找“谁最占地方”：

```bash
arm-none-eabi-nm --size-sort -S build/firmware.elf | tail -20
```

### 栈溢出：最隐蔽的一类 bug

现象：改一个不相关的局部变量，另一个模块的行为变了；或者函数返回后跳到随机地址。

```c
/* 启动时把栈区域填成固定图案，运行一段时间后扫"水位" */
#define STACK_PATTERN 0xA5A5A5A5u

void stack_paint(uint32_t *base, uint32_t words)
{
    for (uint32_t i = 0; i < words; i++) base[i] = STACK_PATTERN;
}

uint32_t stack_used_words(const uint32_t *base, uint32_t words)
{
    uint32_t i = 0;
    while (i < words && base[i] == STACK_PATTERN) i++;
    return words - i;
}
```

**FreeRTOS 项目直接用 `uxTaskGetStackHighWaterMark()`**，不要自己造。

### 逻辑分析仪 vs 示波器

| 工具 | 看什么 | 典型问题 |
| --- | --- | --- |
| 逻辑分析仪 | 数字时序、协议解码 | I2C 无 ACK、SPI 错位、UART 乱码 |
| 示波器 | 模拟波形、上升沿、纹波 | 电源跌落、信号反射、振铃 |

**判断口诀**：怀疑“协议/时序”用逻辑分析仪；怀疑“电平/电源/模拟”用示波器。

### 偶发问题的处理流程

```text
1. 能不能稳定复现？        不能 → 先加日志/计数，等它再发生
2. 复现时现场是什么？      状态机在哪、哪个中断在跑、电压多少
3. 最近改了什么？          回退到上一个可用版本，二分定位
4. 是数据错还是控制流错？  数据错查内存/并发；控制流错查栈/函数指针
5. 能否缩小到最小复现？    能，就已经解决了 80%
```

**“偶发”通常不是随机，而是某个条件很少同时满足。** 找到那个条件，问题就变成必现。

## 最小验证方法

1. 故意写一个空指针调用，能在 30 秒内从 HardFault 定位到源码行
2. 故意让一个任务栈溢出，能被检测到而不是随机死机
3. 用 GDB 在不去 IDE 的情况下完成“下载 → 断点 → 看变量”
4. 用 `nm --size-sort` 找出工程里最大的 3 个符号并解释
5. 制造一次 I2C 无 ACK，用逻辑分析仪读出地址和应答位

## 常见错误与排查

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 一进中断就 HardFault | 中断向量表没重定位 | 检查 `SCB->VTOR` |
| 改了 A 变量 B 也变 | 数组越界 / 栈溢出 | 开栈检测，查缓冲区长度 |
| 下载后不运行 | BOOT 引脚 / 复位电路 | 量 BOOT0，手动复位 |
| GDB 连不上 | 调试口被禁用 / 时钟太低 | 检查 SWD 引脚复用，降速连接 |
| 断点打不上 | 优化把代码合并了 | 调试用 `-O0 -g` |
| `printf` 卡死 | 半主机模式 / 串口阻塞 | 重定向 `_write`，或改 DMA |
| 偶发复位 | 看门狗 / 电源跌落 / 未处理异常 | 读复位原因寄存器 |
| map 里 RAM 够但还是溢出 | 栈没算进去 | 减任务栈或加深调用 |

遇到 RTOS 调度、Linux 崩溃、内存泄漏或网络超时，继续看 [故障排查专题](./troubleshooting)：那里按“现象 → 证据 → 定位 → 修复”整理了九类现场案例。

每个调试工具的官方资料、常用命令和练习标准，集中在 [调试工具速查与学习资料](./toolbox)。

## 在电赛里怎么用

比赛只有四天，调试效率直接决定成绩。模块库里每个模块都配了“最小验证”和“常见错误与排查”，可以当作现场排查手册：

- 波形与日志手段：[通信与调试](../contest/modules-code/debug)
- 上位机看曲线：[Python 上位机](../contest/modules-code/host)
- 现场用按键改参数：[按键与 OLED](../contest/modules-code/ui)
