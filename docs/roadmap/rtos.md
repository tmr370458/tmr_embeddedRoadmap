---
title: RTOS
description: "从“裸机 while(1)”到“多任务”，是嵌入式工程师的一次质变。会调 API 不算会 RTOS，要理解调度器怎么选任务、临界区为什么不能乱用。"
type: knowledge
stage: 2
tags: [RTOS, 调度, 同步]
platform: STM32 Cortex-M / FreeRTOS
software: FreeRTOS 11.x、arm-none-eabi-gcc 12+
refs: FreeRTOS 官方文档、《Mastering the FreeRTOS Kernel》
verified: 2026-12
status: 理论说明
limits: 示例以 FreeRTOS 为主，栈大小与优先级需按实际任务测量
---
# RTOS

## 要解决的问题

从“裸机 while(1)”到“多任务”，是嵌入式工程师的一次质变。会调 API 不算会 RTOS，要理解调度器怎么选任务、临界区为什么不能乱用。

## 前置知识

[STM32 外设](./stm32) + [通信协议](./protocols)。

## 必须掌握

- 任务状态机与调度策略（抢占式、时间片）
- 优先级反转，以及互斥量的优先级继承
- 信号量、互斥量、事件组、消息队列的适用场景
- 临界区、关中断、原子操作的区别
- 栈溢出检测与栈大小估算
- 中断与任务的交互（FromISR 系列 API）
- 内存管理方案（heap_1 到 heap_5）

## 核心知识

### 调度器怎么选任务

FreeRTOS 默认是**固定优先级抢占式调度**：

1. 永远运行就绪态里优先级最高的任务
2. 同优先级任务按时间片轮转（需开 `configUSE_TIME_SLICING`）
3. 高优先级任务一旦就绪，**立即抢占**当前任务

这意味着：**高优先级任务不能死循环**，否则低优先级任务永远得不到执行。

```c
/* 错误:高优先级任务里死等,低优先级任务饿死 */
void high_task(void *arg)
{
    for (;;) {
        while (!data_ready) { }   /* 应该用 vTaskDelay 或信号量阻塞 */
    }
}

/* 正确:阻塞等待,把 CPU 让出去 */
void high_task(void *arg)
{
    for (;;) {
        if (xSemaphoreTake(data_sem, portMAX_DELAY) == pdTRUE) {
            process_data();
        }
    }
}
```

**阻塞式等待是 RTOS 的核心思想**，不是“延迟”，而是“主动让出 CPU 直到条件满足”。

### 优先级反转

经典场景：

| 时刻 | 高优先级 H | 中优先级 M | 低优先级 L |
| --- | --- | --- | --- |
| T1 | 阻塞等锁 | 就绪 | 持锁运行 |
| T2 | 阻塞 | 运行（抢占L） | 被抢占 |
| T3 | 阻塞 | 一直运行 | 一直等 |

H 在等 L 的锁，但 M 抢占了 L，**H 被 M 间接拖住**。优先级高的反而最晚完成。

解决方案：**互斥量带优先级继承**。

```c
SemaphoreHandle_t mutex = xSemaphoreCreateMutex();

/* L 持锁时,内核临时把 L 的优先级提升到 H 的优先级 */
xSemaphoreTake(mutex, portMAX_DELAY);
/* 临界区 */
xSemaphoreGive(mutex);
```

注意：**只有互斥量有优先级继承，二值信号量没有**。保护共享资源要用互斥量，不要用信号量。

### 四种同步原语的选用

| 原语 | 用途 | 是否可重入 | 优先级继承 |
| --- | --- | --- | --- |
| 二值信号量 | 任务与中断同步、事件通知 | 否 | 无 |
| 计数信号量 | 资源计数、事件累积 | 否 | 无 |
| 互斥量 | 保护共享资源 | 是 | 有 |
| 事件组 | 多条件等待 | — | 无 |

判断口诀：

- **通知一件事** → 二值信号量
- **保护一个资源** → 互斥量
- **等好几个条件都满足** → 事件组
- **传递数据** → 队列

### 中断里只能用 FromISR 版本

```c
void EXTI_IRQHandler(void)
{
    BaseType_t woken = pdFALSE;

    xSemaphoreGiveFromISR(irq_sem, &woken);
    portYIELD_FROM_ISR(woken);   /* 缺这一句,高优先级任务不会立即切换 */
}
```

`portYIELD_FROM_ISR` 不能省。省了之后任务还是会被调度，但要等到下一个 SysTick,响应延迟最多 1 个 tick——对实时性要求高的场景就是 bug。

### 栈大小估算

栈溢出是 RTOS 最难查的问题之一，表现为随机死机或数据错乱。

```c
/* 开栈溢出检测 */
#define configCHECK_FOR_STACK_OVERFLOW  2

void vApplicationStackOverflowHook(TaskHandle_t task, char *name)
{
    /* 在这里断点,能看到是哪个任务溢出 */
    for (;;) { }
}
```

估算方法：

- 先给大一点（如 1024 字），跑完所有分支
- 用 `uxTaskGetStackHighWaterMark()` 查历史最低水位
- 按水位 × 1.5 留余量

```c
UBaseType_t remain = uxTaskGetStackHighWaterMark(NULL);
/* remain 是"曾经剩余的最小字数",接近 0 就危险 */
```

**注意单位是字(word)不是字节**，32 位平台上乘 4 才是字节数。

### heap_1 到 heap_5

| 方案 | 特点 | 适用 |
| --- | --- | --- |
| heap_1 | 只分配不释放 | 任务创建后不再删，最安全 |
| heap_2 | 可释放，不合并 | 已不推荐 |
| heap_3 | 包装 malloc/free | 需要线程安全时 |
| heap_4 | 可释放，相邻块合并 | **最常用** |
| heap_5 | 跨多个不连续内存区 | 外扩 RAM 时 |

产品代码优先 heap_1（确定性最好），确实需要动态创建销毁才用 heap_4。**运行时频繁 malloc/free 在嵌入式里是反模式**，会导致碎片和不确定性。

## 学习材料

| 材料 | 类型 | 说明 |
| --- | --- | --- |
| 《FreeRTOS 实时内核使用指南》 | 📕 | 官方中文，最系统 |
| [FreeRTOS 官方文档](https://www.freertos.org/Documentation/RTOS_book.html) | 🟢 | 免费 PDF |
| [RT-Thread 文档中心](https://www.rt-thread.org/document/site/) | 🟢 | 国产 RTOS，中文文档质量高 |
| [野火 FreeRTOS 教程](https://doc.embedfire.com/) | 🎬 | 配视频，适合跟做 |
| FreeRTOS 源码 `tasks.c` | 🔴 | 读一遍调度器，胜过十篇博客 |

## 验收项目

1. 三个任务通过队列传递数据，用事件组做同步，跑一周不崩
2. 故意制造优先级反转，用示波器或日志证明，再用互斥量解决
3. 移植 FreeRTOS 到一个新芯片（或换 heap 方案），能跑起来
4. 用 SystemView 或类似工具抓一次调度时序图

## 常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 低优先级任务永不执行 | 高优先级任务死循环 | 用阻塞等待（信号量/队列/延时） |
| 偶发死机 | 栈溢出 | 开 `configCHECK_FOR_STACK_OVERFLOW`，看 HighWaterMark |
| 数据偶发错乱 | 共享变量没保护 | 用互斥量或临界区 |
| 中断里调用非 FromISR API | 触发断言或崩溃 | 全部换 `xxxFromISR` |
| 从 ISR 唤醒任务不立即切换 | 少了 `portYIELD_FROM_ISR` | 补上并检查返回值 |
| 优先级反转导致响应变慢 | 用二值信号量保护资源 | 改用互斥量（带优先级继承） |
| 运行一段时间变慢 | 频繁 malloc/free 产生碎片 | 用 heap_1 或静态分配 |
| 临界区里做长操作 | 关中断太久丢中断 | 临界区只保护最小代码段 |
| 任务创建失败 | heap 不够 | 加大 `configTOTAL_HEAP_SIZE` 或改静态创建 |

## 调试与验证工具

RTOS 问题很少靠读代码直接看出来，要把“任务的时间线”和“资源占用”测出来：

- 用 GPIO 翻转、RTOS trace 或逻辑分析仪标记任务就绪、阻塞和抢占点。
- 用 `uxTaskGetStackHighWaterMark()` 测栈余量，用队列长度和丢包计数判断处理是否跟不上。
- 用 GDB + OpenOCD 或 J-Link 查看当前任务控制块、栈帧和 PendSV 现场；不要只在主循环里打断点。
- 用示波器检查周期性任务的执行窗口和电源纹波，排除硬件导致的抖动。

任务一直不执行、偶发死机或优先级反转的定位过程，见 [故障排查专题](./troubleshooting) 与 [RTOS 深入](./rtos-deep)。

## 往下深入

这一页讲的是“怎么用”。调度器为什么是 O(1)、上下文切换到底保存了什么、优先级继承怎么实现、栈该给多大，见 [RTOS 深入](./rtos-deep)。

想按周系统学一遍，用 [RTOS 系统课](../courses/rtos)：12 讲，每讲有官方章节定位、动手任务和验收标准。

## 在电赛里怎么用

四天赛程里上 RTOS 有风险，但“任务划分 + 非阻塞状态机”的思路一定要有。控制类题目的多任务落地看：

- 状态机与任务调度：[运动规划](../contest/modules-code/motion)
- 控制周期被打印拖慢怎么办：[PID 专题](../contest/modules-code/pid)
