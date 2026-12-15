---
title: 可靠性设计
description: "设备要在无人值守的现场跑几年，靠的不是写得对，而是错的时候能自愈：看门狗、掉电保护、异常恢复、通信重试与故障注入测试。"
type: knowledge
stage: 2
level: 3
tags: [可靠性, 看门狗, 掉电保护, 故障恢复]
---
# 可靠性设计

## 要解决的问题

实验室里能跑，现场跑三个月就出问题。原因几乎总是同一类：**没人考虑过“出错的时候怎么办”**。

这一页把可靠性拆成五件事：看门狗、掉电保护、异常恢复、通信重试、故障注入测试。每一件都能单独落地。

## 前置知识

- HardFault 与 CFSR（[调试与排错](./debug)）
- Flash 写入与掉电窗口（[存储与文件系统](./storage)）
- RTOS 的优先级与任务（[RTOS](./rtos)）

## 必须掌握

- 独立看门狗（IWDG）与窗口看门狗（WWDG）的区别
- 喂狗的正确位置：为什么不能在中断里喂
- 掉电检测：BOR、PVD、比较器
- 复位原因判断与分类处理
- 黑匣子：崩溃现场怎么存、怎么读
- 通信重试：超时、退避、幂等
- 故障注入：怎么主动制造错误来验证

## 一、看门狗

看门狗是一个独立运行的计数器，超时没被喂就复位芯片。它的价值在于**能救活“程序跑飞但硬件正常”的情况**。

| 类型 | 时钟源 | 特点 | 适用 |
| --- | --- | --- | --- |
| IWDG 独立看门狗 | 内部 LSI，独立于主时钟 | 主时钟挂了也能复位 | 几乎所有产品 |
| WWDG 窗口看门狗 | APB 时钟 | 喂太早也复位，能发现“跑太快” | 时序敏感的场景 |

### 喂狗的位置比喂狗的频率更重要

错误写法：

```c
/* ✗ 在定时器中断里喂狗 */
void TIM3_IRQHandler(void)
{
    HAL_IWDG_Refresh(&hiwdg);
}
```

定时器中断优先级通常很高，主循环卡死了它照样在跑，**看门狗完全失效**。

正确做法是把“所有关键任务都活着”作为喂狗条件：

```c
/* 每个任务跑完一轮就置一个位，全部置位才喂狗 */
#define TASK_SENSOR  (1u << 0)
#define TASK_COMM    (1u << 1)
#define TASK_CTRL    (1u << 2)
#define TASK_ALL     (TASK_SENSOR | TASK_COMM | TASK_CTRL)

static volatile uint32_t alive_mask;

void task_done(uint32_t bit)
{
    /* 多任务并发置位：|= 是读-改-写，必须原子 */
    __atomic_fetch_or(&alive_mask, bit, __ATOMIC_RELAXED);
}

void watchdog_task(void)
{
    uint32_t mask = __atomic_load_n(&alive_mask, __ATOMIC_ACQUIRE);
    if (mask == TASK_ALL) {
        HAL_IWDG_Refresh(&hiwdg);
        __atomic_store_n(&alive_mask, 0, __ATOMIC_RELEASE);
    } else {
        /* 有任务卡住了，主动记录后等复位 */
        log_error("task stall, mask=0x%08lx", (unsigned long)mask);
    }
}
```

这样任何一个任务卡住，看门狗都会在超时后复位，而不是被别的任务“代喂”掉。`volatile` 在这里只保证每次读都落到内存，置位的原子性靠 `__atomic_fetch_or`；没有 GCC 原子内建时，用关中断临界区包住 `|=`。

## 二、掉电保护

掉电不是瞬间发生的，电源电压会有一个下降过程。抓住这几十毫秒，就能把关键数据存下去。

**三级防线**：

| 级别 | 手段 | 响应速度 | 能做什么 |
| --- | --- | --- | --- |
| 硬件 | 大电容储能 | 立即 | 撑住几十毫秒，给软件争取时间 |
| 芯片 | PVD 可编程电压检测 | µs 级中断 | 触发“准备掉电”流程 |
| 软件 | 紧急保存 + 标志位 | ms 级 | 存关键数据、写掉电标志 |

```c
/* PVD 中断：电压低于阈值时立刻保存 */
void PVD_IRQHandler(void)
{
    if (__HAL_PWR_GET_FLAG(PWR_FLAG_PVDO)) {
        /* 不要做任何耗时的事，只存最关键的几个变量 */
        flash_write_emergency(&g_critical_state, sizeof(g_critical_state));
        __HAL_PWR_CLEAR_FLAG(PWR_FLAG_PVDO);
    }
}
```

**PVD 阈值的选法**：设在“稳压器还能正常工作”的最低电压之上，留 0.2V 余量。设太低，中断来时已经来不及写了。

## 三、复位原因要分类处理

上电复位和看门狗复位，处理方式完全不同：

```c
typedef enum {
    RST_POWER_ON,
    RST_WATCHDOG,
    RST_SOFTWARE,
    RST_BROWNOUT,
    RST_PIN,
} reset_cause_t;

reset_cause_t get_reset_cause(void)
{
    if (__HAL_RCC_GET_FLAG(RCC_FLAG_PORRST))   return RST_POWER_ON;
    if (__HAL_RCC_GET_FLAG(RCC_FLAG_IWDGRST))  return RST_WATCHDOG;
    if (__HAL_RCC_GET_FLAG(RCC_FLAG_SFTRST))   return RST_SOFTWARE;
    if (__HAL_RCC_GET_FLAG(RCC_FLAG_BORRST))   return RST_BROWNOUT;
    return RST_PIN;
}

void app_boot(void)
{
    reset_cause_t why = get_reset_cause();
    __HAL_RCC_CLEAR_RESET_FLAGS();

    switch (why) {
    case RST_WATCHDOG:
        /* 看门狗复位：进安全模式，不自动恢复运行 */
        enter_safe_mode();
        break;
    case RST_BROWNOUT:
        /* 掉电复位：先检查存储完整性 */
        verify_storage();
        break;
    default:
        break;
    }
}
```

**为什么看门狗复位要进安全模式**：如果复位后直接恢复运行，很可能在同一处再次卡死，形成复位循环。进安全模式（只保持通信、不驱动执行器）能让维护人员看到问题。

## 四、黑匣子

崩溃现场不存下来，等于每次都要重新复现。黑匣子要存三样东西：

1. **复位原因**
2. **崩溃时的 PC / LR / CFSR**
3. **最近一段关键事件日志**

结构设计成一个固定大小的环，写在独立的 Flash 扇区：

```c
typedef struct {
    uint16_t magic;
    uint8_t  cause;
    uint8_t  reserved;
    uint32_t pc;
    uint32_t lr;
    uint32_t cfsr;
    uint32_t hfsr;
    uint32_t tick;
    uint16_t crc;
} blackbox_t;
```

读取时按 `magic + crc` 过滤，跳过写坏的槽。这个思路和 [存储与文件系统](./storage) 里的参数双备份是同一套。

## 五、通信重试

现场通信必须假设「会丢、会重、会乱序」。三条原则：

| 原则 | 做法 | 不做的后果 |
| --- | --- | --- |
| 有超时 | 每个请求设明确超时 | 一次丢包卡死整个流程 |
| 有退避 | 失败后等待再重试，间隔递增 | 网络抖动时疯狂重发 |
| 幂等 | 重复执行结果相同 | 重试导致重复扣款 / 重复动作 |

幂等的实现方式是给每个请求带**唯一序号**，接收方记住最近处理过的序号，重复的直接丢弃并回“已处理”。

## 六、故障注入

可靠性不能靠“看起来没问题”来证明，要主动制造错误。这几项是必测的：

| 注入方式 | 验证什么 |
| --- | --- |
| 随机时刻断电 100 次 | 存储是否掉电安全 |
| 拔掉通信线 30 秒 | 是否能自动恢复 |
| 让某个任务死循环 | 看门狗是否能救活 |
| 把 Flash 某个扇区写坏 | 是否能降级使用备份 |
| 把电池电压慢慢拉低 | PVD 是否在正确时机触发 |
| 高频中断把 CPU 占满 | 低优先级任务是否饿死 |

**在代码里留一个测试钩子**，通过串口命令触发这些故障，比每次拆机接线可靠得多：

```c
/* 调试命令：fault inject <type> */
void cmd_fault_inject(int type)
{
    switch (type) {
    case 1: for (;;) { }                 /* 任务卡死 */
    case 2: NVIC_SystemReset();          /* 软复位 */
    case 3: flash_erase_sector(PARAM_A); /* 破坏备份 */
    default: break;
    }
}
```

## 七、最小验证

| 步骤 | 做法 | 合格线 |
| --- | --- | --- |
| 1 | 让主循环卡死 | 看门狗在设定时间内复位 |
| 2 | 让某个任务卡死 | 其它任务正常，看门狗仍能复位 |
| 3 | 反复断电 100 次 | 每次都能启动，数据不丢 |
| 4 | 制造一次 HardFault | 黑匣子能读出 PC 与 CFSR |
| 5 | 断开通信 30 秒 | 恢复后自动重连，不重复执行 |
| 6 | 连续运行 72 小时 | 内存不涨，复位次数为 0 |

第 2 步最能暴露看门狗设计的问题：如果任务卡死但看门狗没复位，说明喂狗位置错了。

## 八、常见错误与排查

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 看门狗从不复位 | 在中断里喂狗 | 改成多任务联合喂狗 |
| 复位后反复重启 | 看门狗复位后直接恢复运行 | 进安全模式 |
| 掉电后参数丢失 | PVD 阈值太低 / 没存 | 提高阈值，加储能电容 |
| 黑匣子读出来是乱码 | 结构体对齐 / 没 CRC | 固定大小 + CRC 校验 |
| 通信重试导致重复动作 | 请求不幂等 | 加序号去重 |
| 长时间运行内存耗尽 | 每次出错都分配不释放 | 错误路径也要释放资源 |
| 复位原因永远显示上电 | 没清复位标志 | 读完后清 `RCC` 标志 |
| 现场偶发死机无法复现 | 没黑匣子 | 先加黑匣子，再谈修复 |

## 九、验收

- [ ] 能说清 IWDG 与 WWDG 的区别，并给出各自的使用场景
- [ ] 能写出多任务联合喂狗的实现，并解释为什么不能在中断里喂
- [ ] 能设计一套掉电保护，说明硬件、芯片、软件三层各做什么
- [ ] 能根据复位原因做分类处理，并解释为什么看门狗复位要进安全模式
- [ ] 能实现带序号去重的幂等通信
- [ ] 能用故障注入验证至少 4 项可靠性设计

## 关联章节

- [调试与排错](./debug)：HardFault 现场怎么抓
- [存储与文件系统](./storage)：掉电安全的数据结构
- [Bootloader 与 OTA](./bootloader)：升级失败怎么回滚
- [低功耗设计](./low-power)：休眠与唤醒中的可靠性问题
- [网络与物联网接入](./network)：断网重连与超时
