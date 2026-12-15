---
title: 综合项目
description: "外设单独跑通，不等于能做项目。真实项目里 80% 的时间花在把模块拼起来、让它们在同一个时基下不互相打架。这一页给三个递进项目，做完才算跨过阶段 1。"
type: knowledge
tags: [项目, 集成, 验收]
---

# 综合项目

## 要解决的问题

外设单独跑通，不等于能做项目。真实项目里 80% 的时间花在**把模块拼起来、让它们在同一个时基下不互相打架**。这一页给三个递进项目，做完才算跨过阶段 1。

## 前置知识

[STM32 外设](./stm32) 完成，能独立配 GPIO / 定时器 / 串口 / ADC / I2C。

## 三个项目

| 项目 | 覆盖能力 | 建议用时 |
| --- | --- | --- |
| 1. 数据采集终端 | 定时器触发 ADC、DMA、I2C、串口协议 | 1~2 周 |
| 2. 电机闭环控制 | PWM、编码器、PID、上位机调参 | 2~3 周 |
| 3. 离线日志系统 | Flash 分区、掉电保护、CRC、版本管理 | 2 周 |

**顺序不能换**：1 建立“时基”概念，2 建立“闭环”概念，3 建立“数据可靠性”概念。

## 项目 1：数据采集终端

### 需求

- 定时器每 1ms 触发一次 ADC，采 4 路模拟量
- 每 100ms 通过 I2C 读一次温度传感器
- 通过串口以二进制帧上报，100Hz
- 串口能接收命令，动态修改采样率

### 架构

```text
TIM3 (1ms) ──► ADC 触发 ──► DMA 循环缓冲 ──► 处理任务
                                              │
I2C 温度 ──► 每 100ms 轮询 ───────────────────┤
                                              ▼
                                    串口帧发送 (DMA)
                                              ▲
串口命令接收 ◄── 空闲中断 + DMA ──────────────┘
```

### 关键代码

```c
/* 1ms 时基只置标志，不做业务 */
volatile uint32_t g_tick;
void TIM3_IRQHandler(void)
{
    if (TIM_GetITStatus(TIM3, TIM_IT_Update) != RESET) {
        TIM_ClearITPendingBit(TIM3, TIM_IT_Update);
        g_tick++;
    }
}

/* ADC + DMA 循环采样，CPU 完全不参与搬运 */
void adc_dma_init(void)
{
    /* 4 通道扫描，DMA 循环模式，缓冲区 4 的整数倍 */
    /* 注意：循环模式下 DMA 计数器自动重装，不要手动清 */
}

float adc_to_volt(uint16_t raw)
{
    return (float)raw * 3.3f / 4095.0f;
}

/* 主循环按分频跑不同任务 */
void app_loop(void)
{
    static uint32_t t_ctrl, t_temp, t_send;

    if (g_tick - t_ctrl >= 1)   { t_ctrl = g_tick;  task_sample(); }
    if (g_tick - t_temp >= 100) { t_temp = g_tick;  task_temp();   }
    if (g_tick - t_send >= 10)  { t_send = g_tick;  task_report(); }
}
```

### 验收

- 用上位机看 4 路波形，100Hz 无丢点
- 改采样率命令生效，不需要重启
- 拔掉温度传感器，程序不卡死（I2C 超时）
- 连续跑 30 分钟，`g_tick` 与真实时间误差 < 0.1%

**最常见的错**：在 1ms 中断里做 ADC 转换和串口发送，导致中断超时、主循环饿死。

## 项目 2：电机闭环控制

### 需求

- 双电机 PWM 驱动，死区补偿
- 编码器四倍频测速
- 速度环 200Hz、位置环 50Hz 串级
- 上位机可在线改 PID 参数并看波形
- 失速/堵转保护

### 分层

```text
app      任务调度、状态机
control  速度环 / 位置环
driver   电机、编码器、串口
bsp      时钟、GPIO、定时器
```

**分层不是为了好看，是为了“换硬件时只改 bsp”。**

```c
/* 速度环 5ms */
void task_speed(void)
{
    float rpm  = encoder_rpm(&enc_l);
    int16_t o  = speed_pid(&pid_spd, g_target_rpm, rpm, 0.005f);
    motor_set(&motor_l, o);
}

/* 保护：连续 200ms 输出饱和但速度不动 → 堵转 */
static uint16_t stall_cnt;
if (abs(o) >= 1000 && fabsf(rpm) < 20.0f) {
    if (++stall_cnt > 40) { motor_stop(); g_state = ST_FAULT; }
} else {
    stall_cnt = 0;
}
```

### 验收

- 阶跃 0→300rpm：上升 < 0.3s，超调 < 10%
- 手压轮子后 0.5s 恢复
- 堵转 2 秒自动切断，不烧驱动
- 上位机改 Kp 立即生效
- 连续跑 10 分钟，电机温度 < 60℃

## 项目 3：离线日志系统

### 需求

- 把运行日志写入外部 Flash（W25Q64 或片内 Flash 分区）
- 掉电不丢、可循环覆盖最旧记录
- 每条记录带 CRC 和递增序号
- 上电后能按时间顺序读出

### 存储布局

```text
┌────────────┬────────────┬────────────┬────────────┐
│  Header    │  Sector 0  │  Sector 1  │  Sector N  │
│ magic/ver  │  记录块     │  记录块     │  记录块     │
└────────────┴────────────┴────────────┴────────────┘
```

```c
typedef struct __attribute__((packed)) {
    uint32_t seq;
    uint32_t ms;
    uint16_t id;
    int16_t  v1;
    int16_t  v2;
    uint16_t crc;      /* 覆盖前面的所有字段 */
} log_rec_t;

_Static_assert(sizeof(log_rec_t) == 16, "record layout changed");

bool log_append(const log_rec_t *rec)
{
    uint32_t addr = log_next_addr();

    /* 先擦后写；擦除前确认这个扇区的旧记录已经可丢弃 */
    if (is_sector_start(addr) && !log_sector_committed(addr)) {
        flash_erase_sector(addr);
    }
    return flash_write(addr, rec, sizeof(*rec));
}
```

这里的 `packed` 只保证「同一固件、同一编译器」写进去和读出来一致。记录头里要带版本号和长度，跨固件版本升级时按字段解码，不能把旧 Flash 内容直接强转成新结构体。

### 三个必须做对的点

1. **擦除粒度**：Flash 按扇区擦，写之前必须整扇区擦除
2. **掉电保护**：先写数据再写“有效标志”，避免半条记录被当成有效
3. **CRC**：读出时校验，坏记录跳过而不是整块丢弃

### 验收

- 写入 10 万条，读回顺序正确
- 写入过程中随机断电 20 次，上电后能读出完整记录
- 覆盖写时最旧记录被正确回收
- 读日志不阻塞控制任务

## 通用工程要求

| 项 | 要求 |
| --- | --- |
| 版本管理 | 每完成一个可运行版本打 tag |
| 构建 | 一条命令能编译，警告清零 |
| 分层 | app / control / driver / bsp 四层，不跨层调用 |
| 自测 | 每个模块有 `xxx_selftest()` |
| 日志 | 关键状态可观测，出错能定位 |

## 验收标准

- [ ] 三个项目都能独立运行，互不依赖
- [ ] 每个项目有 README，说明接线、烧录、测试方法
- [ ] 出现问题时，能用调试页的流程在 30 分钟内定位
- [ ] 代码能被别人接手：命名清晰、无魔法数字

## 常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 加了新任务后老任务变慢 | 主循环里出现阻塞调用 | 全部改成非阻塞状态机 |
| ADC 数据错位 | DMA 循环缓冲被处理函数改乱 | 用双缓冲或半传输中断 |
| 串口丢包 | 发送用阻塞 / 缓冲区太小 | DMA 发送 + 环形缓冲 |
| 电机抖动 | 控制周期被打印拖慢 | 打印降到 10Hz 或走 DMA |
| 日志写坏 | 掉电时正在擦除扇区 | 双区轮换 + 有效标志 |
| 温度读取偶发失败 | I2C 无超时 | 加超时和总线恢复 |
| 上电行为不确定 | 全局变量没初始化 | 依赖 `.bss` 清零，别靠“碰巧是 0” |
| 换板子就跑不起来 | 硬件相关代码散落各处 | 收敛到 bsp 层，只改一处 |

## 在电赛里怎么用

项目 2（电机闭环）和控制类赛题几乎是同一套东西。赛题会把三个项目压缩到几天里，但模块划分不变：

- 整车或整摆的模块拆分与接入顺序：[代码模块库](../contest/modules-code/)
- 从零到能比赛的排期：[备赛路线](../contest/prepare)
- 按题训练：[训练题库](../contest/drills/)
