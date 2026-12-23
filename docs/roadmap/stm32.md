---
title: STM32 外设
description: "STM32 是绝大多数嵌入式岗位的实际工作平台。这一阶段的目标不是“会用 HAL 库”，而是能对着参考手册把任何一个外设配起来。"
type: knowledge
stage: 1
tags: [STM32, 外设, DMA, 中断]
platform: STM32F103 / STM32F407（Cortex-M3 / M4）
software: STM32CubeMX、HAL 库、标准外设库、arm-none-eabi-gcc 12+
refs: RM0008、RM0090、STM32 参考手册与 HAL 源码
verified: 2026-12
status: 理论说明
limits: 寄存器和示例以 F1/F4 系列为主，其他型号需核对对应手册
---
# STM32 外设

## 要解决的问题

STM32 是绝大多数嵌入式岗位的实际工作平台。这一阶段的目标不是“会用 HAL 库”，而是**能对着参考手册把任何一个外设配起来**。

按讲次推进的版本见 [STM32 外设课](../courses/stm32)，共 10 讲，每讲给手册章节定位和验收标准。

## 前置知识

[51 入门](./8051) 完成，理解中断和定时器。

## 必须掌握

**基础外设**

- GPIO 八种模式，什么时候用复用开漏
- 时钟树：HSE / HSI / PLL / AHB / APB 分频，为什么串口波特率不对
- 定时器：PWM、输入捕获、编码器模式
- 中断与 NVIC：优先级分组、抢占与子优先级
- 串口：DMA 收发、空闲中断收不定长数据
- I2C / SPI：硬件外设与软件模拟各自的场景
- ADC：采样时间、多通道扫描、DMA

**进阶**

- DMA：为什么能减轻 CPU 负担，通道与请求映射
- 低功耗模式与唤醒
- Flash 读写与 OTA 基础
- 看门狗与复位原因判断

## 核心知识

### 时钟树：一切问题的源头

绝大多数“外设不工作”的问题，根子都在时钟。

```text
HSE 8MHz ──► PLL(×9) ──► SYSCLK 72MHz
                          │
                    ┌─────┴─────┐
                 AHB ÷1      APB1 ÷2   APB2 ÷1
                 72MHz       36MHz     72MHz
```

F103 的关键限制：

- APB1 最高 36MHz，APB2 最高 72MHz
- 挂在 APB1 的外设(USART2/3、I2C、SPI2)**不能超过 36MHz**
- 定时器时钟特殊：APB 分频不为 1 时，定时器时钟是 APB 的 2 倍

所以 APB1 的定时器实际跑在 72MHz。**不是 36MHz**。这一点算 PWM 频率时经常算错。

```c
/* 系统时钟初始化后必须确认 */
SystemCoreClockUpdate();
/* SystemCoreClock 应该是 72000000 */
```

### GPIO 八种模式

| 模式 | 使用场景 |
| --- | --- |
| 输入浮空 | 外部已有上下拉时 |
| 输入上拉 | 按键接地 |
| 输入下拉 | 按键接电源 |
| 模拟输入 | ADC 采集 |
| 推挽输出 | 普通输出、SPI |
| 开漏输出 | I2C |
| 复用推挽 | USART TX、SPI、PWM |
| 复用开漏 | I2C（硬件外设） |

最常见的错误：**把 USART 的 TX 配成普通推挽输出**，忘了配成复用推挽，结果没有波形。

```c
/* 寄存器版:PA9 配成复用推挽,50MHz */
GPIOA->CRH &= ~(0xFu << 4);
GPIOA->CRH |=  (0xBu << 4);   /* 1011: 复用推挽 50MHz */
```

### 中断优先级分组

Cortex-M3 的 4 位优先级分成**抢占优先级**和**子优先级**：

```c
NVIC_PriorityGroupConfig(NVIC_PriorityGroup_2);  /* 2位抢占 + 2位子优先级 */
```

规则：

- **抢占优先级高的可以打断抢占优先级低的**
- 抢占优先级相同时，子优先级高的先执行，但**不能打断**
- 抢占和子优先级都相同时，按中断号小的先执行

键位操作：

```c
NVIC_InitTypeDef nvic = {0};
nvic.NVIC_IRQChannel = USART1_IRQn;
nvic.NVIC_IRQChannelPreemptionPriority = 1;  /* 抢占 */
nvic.NVIC_IRQChannelSubPriority = 0;         /* 子优先级 */
nvic.NVIC_IRQChannelCmd = ENABLE;
NVIC_Init(&nvic);
```

**分组只能设置一次**，一般在 `main` 开头设。后面再改会导致已有中断行为异常。

### 串口 + DMA + 空闲中断

这是收不定长帧的常用方案，但不是所有场景的通用最佳解：它只解决「知道一帧结束」，**不解决 CPU 处理期间 DMA 继续写入的覆盖问题**。先分清两种 DMA 模式：

| 模式 | 行为 | 适用 | 风险 |
| --- | --- | --- | --- |
| Normal | 收满 `BufferSize` 停止，需软件重装 | 一次一帧、帧长有上限 | IDLE 到重装之间有窗口，期间到达的字节会丢 |
| Circular | 收满自动回绕，永不停止 | 连续流、背靠背帧 | 消费者落后超过一圈，旧数据被覆盖且无法恢复 |

**Normal 模式**的示例（只演示「抓长度 + 尽快搬走」，不要在中断里原地解析长帧）：

```c
static uint8_t  rx_buf[256];
static uint16_t rx_len;
static volatile bool rx_ready;

void uart1_init(void)
{
    /* ... 时钟、GPIO、UART 参数 ... */
    DMA_InitTypeDef dma = {0};
    dma.DMA_PeripheralBaseAddr = (uint32_t)&USART1->DR;
    dma.DMA_MemoryBaseAddr     = (uint32_t)rx_buf;
    dma.DMA_DIR                = DMA_DIR_PeripheralSRC;
    dma.DMA_BufferSize         = sizeof(rx_buf);
    dma.DMA_PeripheralInc      = DMA_PeripheralInc_Disable;
    dma.DMA_MemoryInc          = DMA_MemoryInc_Enable;
    dma.DMA_PeripheralDataSize = DMA_PeripheralDataSize_Byte;
    dma.DMA_MemoryDataSize     = DMA_MemoryDataSize_Byte;
    dma.DMA_Mode               = DMA_Mode_Normal;
    DMA_Init(DMA1_Channel5, &dma);

    USART_DMACmd(USART1, USART_DMAReq_Rx, ENABLE);
    DMA_Cmd(DMA1_Channel5, ENABLE);
    USART_ITConfig(USART1, USART_IT_IDLE, ENABLE);
}

void USART1_IRQHandler(void)
{
    if (USART_GetITStatus(USART1, USART_IT_IDLE) != RESET) {
        /* 清 IDLE 标志必须"先读 SR 再读 DR" */
        volatile uint32_t tmp = USART1->SR;
        tmp = USART1->DR;
        (void)tmp;

        rx_len = sizeof(rx_buf) - DMA_GetCurrDataCounter(DMA1_Channel5);
        /* 只做标记；主循环把 rx_buf 拷走后，再通知这里重装 */
        rx_ready = true;

        /* 重新装填会打开接收窗口：先关 DMA 再改计数，窗口内到达的字节会丢 */
        DMA_Cmd(DMA1_Channel5, DISABLE);
        DMA_SetCurrDataCounter(DMA1_Channel5, sizeof(rx_buf));
        DMA_Cmd(DMA1_Channel5, ENABLE);
    }
}
```

这段代码的接收窗口问题：从 IDLE 到重新 `ENABLE` 之间，USART 仍在收字节但 DMA 不写入，新到的字节会丢。要无损，用下面的循环模式，或者用双缓冲并在 IDLE 时交换缓冲区。

**Circular 模式 + 处理游标**的骨架：

```c
#define RX_SIZE 512u
static uint8_t  rx_buf[RX_SIZE];
static volatile uint16_t rx_tail;      /* 已处理到的位置 */
static volatile uint32_t rx_dropped;   /* 溢出丢字节计数 */

void uart1_init_circular(void)
{
    /* 同 Normal 配置，只改： */
    // dma.DMA_Mode = DMA_Mode_Circular;
    /* 打开 HT、TC、IDLE 三个中断 */
    DMA_ITConfig(DMA1_Channel5, DMA_IT_HT | DMA_IT_TC, ENABLE);
}

static void uart_rx_poll_from_isr(void)
{
    uint16_t head = (uint16_t)(RX_SIZE - DMA_GetCurrDataCounter(DMA1_Channel5));
    if (head == rx_tail)
        return;

    if (head > rx_tail) {
        /* 把 [rx_tail, head) 拷贝到消费队列，不在 ISR 里解析 */
        rx_enqueue_isr(rx_buf + rx_tail, head - rx_tail);
    } else {
        rx_enqueue_isr(rx_buf + rx_tail, RX_SIZE - rx_tail);
        rx_enqueue_isr(rx_buf, head);
    }
    rx_tail = head;
}

void USART1_IRQHandler(void)
{
    if (USART_GetITStatus(USART1, USART_IT_IDLE) != RESET) {
        volatile uint32_t tmp = USART1->SR;
        tmp = USART1->DR;
        (void)tmp;
        uart_rx_poll_from_isr();
    }
}

void DMA1_Channel5_IRQHandler(void)
{
    if (DMA_GetITStatus(DMA1_IT_HT5) != RESET) {
        DMA_ClearITPendingBit(DMA1_IT_HT5);
        uart_rx_poll_from_isr();          /* 半满，先取走一半，别等回绕 */
    }
    if (DMA_GetITStatus(DMA1_IT_TC5) != RESET) {
        DMA_ClearITPendingBit(DMA1_IT_TC5);
        uart_rx_poll_from_isr();          /* 全满，取走另一半 */
    }
}
```

循环模式的关键约束：

- **HT/TC 必须处理**。只在 IDLE 里取数据，连续长流会被 DMA 绕一圈覆盖
- **处理期间 DMA 仍在写**：ISR 只做「拷贝到队列 + 更新游标」，解析放主循环或任务里
- **溢出必须计数**。消费队列满时应丢弃并累加 `rx_dropped`；如果消费者落后超过 `RX_SIZE`，旧数据已被覆盖，无法靠游标恢复
- **Isr 与主循环共享游标**：`rx_tail` 只由处理侧写；若主循环也参与，必须用临界区或原子操作

三个坑：

1. **清 IDLE 必须读 SR 再读 DR**，只读 SR 清不掉
2. DMA 配置完要**先清再重装**，直接改计数器不生效
3. `rx_len`（Normal）或 `head`（Circular）必须在重装/处理前算出来，顺序错了就变成 0

### DMA 通道映射

F103 的 DMA 通道是**固定映射**的，不能随便选：

| 外设 | DMA1 通道 |
| --- | --- |
| USART1_RX | 5 |
| USART1_TX | 4 |
| USART2_RX | 6 |
| SPI1_RX | 2 |
| SPI1_TX | 3 |
| ADC1 | 1 |

**冲突是常见问题**：同一个通道同时被两个外设请求时，行为未定义。选外设时要先查映射表。

### 定时器 PWM

```c
/* 72MHz,APB1 定时器实际 72MHz */
/* 预分频 72-1 → 1MHz 计数 */
/* 周期 1000-1 → 1kHz PWM */
TIM_TimeBaseInitTypeDef tb = {0};
tb.TIM_Prescaler     = 72 - 1;
tb.TIM_Period        = 1000 - 1;
tb.TIM_CounterMode   = TIM_CounterMode_Up;
TIM_TimeBaseInit(TIM3, &tb);

/* 占空比 30% */
TIM_SetCompare2(TIM3, 300);
```

频率公式：

```text
f_pwm = f_tim / ((PSC + 1) × (ARR + 1))
```

调频率改 PSC 或 ARR,调占空比只改 CCR。**改 CCR 不改变频率**，这是调电机时的关键区别。

## 两条学习线

**寄存器线**：理解原理，面试常问，排错必需。

**HAL 线**：实际工作主流，效率高。

建议先寄存器点一个灯和一个串口，再全面转 HAL。只学 HAL 会在出问题时无从下手。

## 学习材料

| 材料 | 类型 | 说明 |
| --- | --- | --- |
| [江协科技 · STM32 入门教程](https://www.bilibili.com/video/BV1th411z7sn) | 🎬🟢 | 标准库为主，讲得极细，适合建立体系 |
| [DeepBlue · STM32 Tutorials](https://deepbluembedded.com/) | 🟡 | HAL + LL 双线，图文步骤清晰 |
| [野火 STM32 文档](https://doc.embedfire.com/) | 🟢 | 中文最全，外设例程齐全 |
| [正点原子文档](https://www.openedv.com/docs/) | 🟢 | 与野火互补，例程风格不同 |
| STM32 Reference Manual（RM0008 / RM0090 等） | 🔴 | 最终权威，学会按章节查 |
| [MCU on Eclipse](https://mcuoneclipse.com/) | 🟡 | 调试器、工具链、实战问题 |

## 验收项目

1. **数据采集终端**：ADC 采两路模拟量 + I2C 读传感器 + 串口 DMA 上传，用定时器触发采样
2. **电机控制**：PWM 驱动 + 编码器测速 + PID 闭环，串口上位机调参
3. **离线日志**：Flash 分区存日志，掉电不丢，支持按时间读取

三个都做完，阶段 1 结束。

## 常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 外设完全无反应 | 时钟没使能 | 查 `RCC->APBxENR`，CubeMX 里也要确认 |
| 串口波特率不对 | APB 频率算错 | `SystemCoreClockUpdate()` 后核对时钟树 |
| 定时器 PWM 频率差一倍 | 忘了 APB1 定时器时钟 ×2 | 按 72MHz 而不是 36MHz 计算 |
| 串口 TX 没波形 | 配成普通推挽而不是复用推挽 | 改 GPIO 模式 |
| IDLE 中断清不掉 | 只读了 SR 没读 DR | 先读 SR 再读 DR |
| DMA 只收一次 | 没重装计数器 | 关 DMA → 设计数 → 开 DMA |
| 中断进不去 | NVIC 没使能 / 优先级分组错 | 检查 `NVIC_EnableIRQ` 和分组 |
| 中断套中断导致死机 | 抢占优先级配错 | 关键中断设为高抢占优先级，避免长耗时 |
| ADC 读数跳 | 采样时间短 / 通道没校准 | 加长采样时间，上电做一次校准 |

## 调试与验证工具

外设“配出来了”不等于“时序对了”。这一章至少把三类工具串起来：

| 工具 | 什么时候用 | 先看什么 |
| --- | --- | --- |
| GDB + OpenOCD 或 J-Link | 下载失败、断点不进、寄存器值不对 | PC/LR、外设寄存器、内存、调用栈 |
| 逻辑分析仪 | UART 乱码、I2C 无 ACK、SPI 错位、PWM 周期异常 | 引脚时序、片选、边沿和 ACK 位 |
| 示波器 | 电源跌落、信号过冲、PWM 波形不干净 | 电压幅值、纹波、上升沿和振铃 |

排查顺序遵循“电源 → 时钟 → 复位 → 下载 → 外设 → 代码”，完整案例见 [故障排查专题](./troubleshooting)。

## 在电赛里怎么用

这一页的外设都是控制类赛题的底层。真想动手做一台能跑的车或摆，直接照着模块库接线和调参更快：

- 电机调速与编码器测速：[电机与底盘](../contest/modules-code/motor)
- 舵机角度映射与云台：[舵机与云台](../contest/modules-code/servo)
- IMU 读数与零漂校准：[IMU 姿态](../contest/modules-code/imu)
- ADC 与低压保护：[电源与 ADC](../contest/modules-code/power)
