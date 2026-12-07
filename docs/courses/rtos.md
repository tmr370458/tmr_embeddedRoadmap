---
title: RTOS 系统课
description: "12 讲把 FreeRTOS 从概念走到能用：任务与调度、队列与同步、优先级反转、内存与栈、中断与低功耗、移植与裁剪，每讲附官方章节定位和验收标准。"
type: guide
stage: 2
level: 3
tags: [课程, RTOS, FreeRTOS, 调度]
---
# RTOS 系统课

## 课程说明

这不是「FreeRTOS API 大全」，而是一门按周推进的课。12 讲，建议 6–8 周，每讲 3–5 小时，其中阅读占三分之一、动手占三分之二。

**主线教材**：FreeRTOS 官方文档。它有中文镜像，地址把 `freertos.org/` 后面加 `zh-cn-cmn-s/` 即可，章节路径完全一致。下面默认给英文原版，读中文就把前缀换掉。

**参考书**：[Mastering the FreeRTOS Real Time Kernel](https://www.freertos.org/Documentation/RTOS_book.html)，官方免费 PDF，适合当第二遍精读。

**对比用**：学完第 10 讲后，用 [RT-Thread 文档](https://www.rt-thread.org/document/site/)、[Zephyr 内核文档](https://docs.zephyrproject.org/latest/kernel/index.html)、[NuttX 文档](https://nuttx.apache.org/docs/latest/)、[ThreadX 文档](https://learn.microsoft.com/en-us/azure/rtos/threadx/) 横向看，理解「同样的概念，不同 RTOS 的实现取舍」。

## 课前准备

- 一块能跑 FreeRTOS 的板子（STM32F103 即可），或者 QEMU 里的 Cortex-M
- 一个串口输出通道，能打印任务状态
- 会看 map 文件，知道 RAM 和 Flash 各用了多少
- 工程能编译、能烧录、能复位，这三件事不通就别开始

## 第 1 讲 · 为什么需要 RTOS

**目标**：说清「前后台系统」在什么情况下不够用。

**资料**

- [RTOS fundamentals](https://freertos.org/Documentation/01-FreeRTOS-quick-start/01-Beginners-guide/01-RTOS-fundamentals)
- [Why FreeRTOS](https://www.freertos.org/Why-FreeRTOS/Why-FreeRTOS)

**关键问题**

- 前后台系统（一个大循环 + 中断）在什么场景下会丢事件？
- 「实时」的两种含义：硬实时和软实时，分别对应什么后果？
- 任务切换和函数调用的本质区别是什么？

**动手**：写一个前后台程序，主循环里做三件事：每 10ms 采一次 ADC、每 100ms 刷一次屏、收到串口命令立刻响应。人为让刷屏变慢，观察串口命令的响应延迟。

**验收**：能拿出一次「命令响应延迟超过 100ms」的实测数据，并解释延迟来自哪里。

## 第 2 讲 · 任务与任务状态

**目标**：能画出任务的状态迁移图，并说清每个状态什么时候进入、什么时候退出。

**资料**

- [Tasks overview](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/01-Tasks-and-co-routines/01-Tasks-overview)
- [Task states](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/01-Tasks-and-co-routines/02-Task-states)
- [Implementing a task](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/01-Tasks-and-co-routines/05-Implementing-a-task)

**关键问题**

- Running / Ready / Blocked / Suspended 四态之间，哪些转换由内核触发，哪些由用户代码触发？
- `vTaskDelay` 和 `vTaskDelayUntil` 的区别，周期性任务该用哪个？
- 任务函数为什么不能返回？返回了会发生什么？

**动手**：建两个任务，一个用 `vTaskDelay`，一个用 `vTaskDelayUntil`，都设 100ms 周期，打印每次实际间隔。人为在任务里加 30ms 耗时，看两者误差如何累积。

**验收**：能用量化数据说明 `vTaskDelayUntil` 不累积误差，而 `vTaskDelay` 会。

## 第 3 讲 · 调度与优先级

**目标**：理解抢占式调度，能解释「为什么低优先级任务一直不跑」。

**资料**

- [Task priorities](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/01-Tasks-and-co-routines/03-Task-priorities)
- [Task scheduling](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/01-Tasks-and-co-routines/04-Task-scheduling)
- [Idle task](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/01-Tasks-and-co-routines/15-Idle-task)

**关键问题**

- 同优先级任务怎么调度？时间片由什么决定？
- 空闲任务的作用是什么？为什么它不能被饿死？
- `configUSE_PREEMPTION` 打开和关闭，行为差在哪？

**动手**：建三个任务，优先级分别是 1、2、3，都在循环里打印。先让最高优先级任务不阻塞，观察另外两个是否完全没输出；再给它加 `vTaskDelay(1)`，观察输出比例变化。

**验收**：能画出一次完整调度的时序图，标出每次切换的原因。

## 第 4 讲 · 队列

**目标**：用队列替代全局变量做任务间通信。

**资料**

- [Queues](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/02-Queues-mutexes-and-semaphores/01-Queues)
- [Queue API](https://freertos.org/Documentation/02-Kernel/04-API-references/01-Task-creation/00-TaskHandle)

**关键问题**

- 队列存的是数据副本还是指针？各自的风险是什么？
- 队列满时阻塞、覆盖、丢弃，三种策略分别适合什么场景？
- 为什么「一个全局变量加一个标志位」在 RTOS 里是错的？

**动手**：把第 1 讲的前后台程序改成「采集任务 → 队列 → 显示任务」。队列长度设 4，把显示任务人为变慢，观察采集端是阻塞还是丢数据，两种策略各跑一次。

**验收**：能说明队列长度、生产速率、消费速率三者的关系，并给出一个不会丢数据的参数组合。

## 第 5 讲 · 信号量与互斥量

**目标**：分清二值信号量、计数信号量和互斥量，理解优先级反转。

**资料**

- [Binary semaphores](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/02-Queues-mutexes-and-semaphores/02-Binary-semaphores)
- [Counting semaphores](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/02-Queues-mutexes-and-semaphores/03-Counting-semaphores)
- [Mutexes](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/02-Queues-mutexes-and-semaphores/04-Mutexes)

**关键问题**

- 二值信号量和互斥量的区别，为什么互斥量能继承优先级而信号量不能？
- 优先级反转的三个任务各是什么角色？不处理会导致什么？
- 中断里为什么只能用 `FromISR` 版本？

**动手**：构造优先级反转：低优先级任务拿锁、高优先级任务等锁、中优先级任务空转。先关闭优先级继承观察高优先级被拖住多久，再打开对比。

**验收**：能拿出两次实验的阻塞时间数据，并说清优先级继承做了什么。

## 第 6 讲 · 任务通知与事件组

**目标**：知道什么时候用更轻量的原语，而不是一律上队列。

**资料**

- [Task notifications](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/03-Direct-to-task-notifications/01-Task-notifications)
- [Event groups](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/06-Event-groups)

**关键问题**

- 任务通知为什么比队列快？它的限制是什么（只能一对一？只能一个接收者？）
- 事件组适合「多个条件都满足才继续」的场景，它和多个信号量有什么区别？
- 通知值可以被覆盖，什么情况下这是致命的？

**动手**：把第 4 讲的队列通信改成任务通知，测同一场景下的内存占用和切换耗时。再写一个「三个条件都置位才执行」的事件组例子。

**验收**：能给出队列、信号量、通知三者的选型表，并说明各自不适用的场景。

## 第 7 讲 · 软件定时器

**目标**：用定时器服务任务处理周期性动作，而不是给每个动作开一个任务。

**资料**

- [Software timers](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/05-Software-timers/01-Software-timers)
- [Timer service daemon task](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/05-Software-timers/02-Timer-service-daemon-task)

**关键问题**

- 软件定时器的回调在哪个任务上下文里执行？回调里为什么不能阻塞？
- 单次定时器和自动重载定时器的区别？
- 定时器回调执行太久，会影响什么？

**动手**：用软件定时器实现「1 秒闪灯」和「5 秒上报」，各一个。在回调里加 20ms 延时，观察另一个定时器的抖动。

**验收**：能解释抖动来源，并给出「回调里只置标志、实际工作交给任务」的改法。

## 第 8 讲 · 内存与栈

**目标**：能算出每个任务需要多大栈，并能发现栈溢出。

**资料**

- [Memory management](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/09-Memory-management/01-Memory-management)
- [Stack usage and overflow checking](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/09-Memory-management/02-Stack-usage-and-stack-overflow-checking)
- [Static vs dynamic allocation](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/09-Memory-management/03-Static-vs-Dynamic-memory-allocation)

**关键问题**

- heap_1 到 heap_5 各适合什么场景？为什么产品里常用 heap_4 或静态分配？
- 栈溢出检测的两种方法（水位线、哨兵值）各自的局限？
- 为什么递归和大的局部数组是栈杀手？

**动手**：打开 `configCHECK_FOR_STACK_OVERFLOW`，写一个故意溢出的任务，观察 hook 是否触发。再用 `uxTaskGetStackHighWaterMark` 测一个真实任务的栈余量。

**验收**：能给出「栈大小 = 实测峰值 × 1.5」的依据，而不是拍一个 512。

## 第 9 讲 · 中断与临界区

**目标**：把中断和任务正确衔接，不丢事件、不破坏内核状态。

**资料**

- [Deferred interrupt handling](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/11-Deferred-interrupt-handling)
- [Blocking on multiple RTOS objects](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/10-Blocking-on-multiple-RTOS-objects)

**关键问题**

- 「中断里只做最少的事，其余交给任务」具体怎么分工？
- `portYIELD_FROM_ISR` 什么时候必须调用？
- 临界区（`taskENTER_CRITICAL`）能保护多长的代码？太长会怎样？

**动手**：串口空闲中断里只置标志并调用 `xSemaphoreGiveFromISR`，解析放到任务里做。用逻辑分析仪测中断到任务开始处理之间的延迟。

**验收**：能说出中断服务程序和任务各自的耗时上限，并给出实测值。

## 第 10 讲 · 低功耗与 tickless

**目标**：让 RTOS 在空闲时真正睡下去，而不是空转。

**资料**

- [Lower power support](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/07-Lower-power-support)
- [Run time statistics](https://freertos.org/Documentation/02-Kernel/02-Kernel-features/08-Run-time-statistics)

**关键问题**

- tickless 模式下，系统怎么知道该睡多久？
- 为什么进入低功耗前要处理所有外设？
- 运行时统计会带来多少额外开销？

**动手**：打开 tickless idle，测空闲时的平均电流；再关掉对比。同时打开运行时统计，看每个任务的 CPU 占比。

**验收**：能给出两种模式下的电流对比，并说明唤醒延迟是否满足你的实时要求。

## 第 11 讲 · 移植与裁剪

**目标**：把 FreeRTOS 从一个芯片移到另一个，并裁掉不需要的功能。

**资料**

- [FreeRTOS porting guide](https://freertos.org/Documentation/02-Kernel/03-Supported-devices/01-FreeRTOS-porting-guide)
- [RTOS implementation tutorial](https://freertos.org/Documentation/02-Kernel/05-RTOS-implementation-tutorial/01-RTOS-implementation)

**关键问题**

- 移植需要实现哪几个函数？`SysTick` 和 `PendSV` 各负责什么？
- `FreeRTOSConfig.h` 里哪些宏影响 RAM 和 Flash 占用最大？
- 为什么要关掉不用的 API（`INCLUDE_*` 系列）？

**动手**：从 STM32F103 移植到另一块 Cortex-M 板（或换一个系列），记录改了哪些文件、遇到哪些编译错误。再把 `INCLUDE_` 系列按需关掉，对比体积。

**验收**：能列出移植的最小文件清单，并给出裁剪前后的 Flash 占用对比。

## 第 12 讲 · 综合项目与横向对比

**目标**：把 12 讲的内容合成一个可交付的小系统，并理解不同 RTOS 的取舍。

**项目要求**：做一个「多任务数据采集终端」，必须包含：

- 采集任务（定时器触发，固定周期）
- 处理任务（队列接收，做滤波）
- 通信任务（串口协议，带重传）
- 看门狗与任务存活检测
- 运行时统计，能通过串口读出每个任务的 CPU 占用和栈余量

**对比阅读**：用 [RT-Thread](https://www.rt-thread.org/document/site/)、[Zephyr](https://docs.zephyrproject.org/latest/kernel/index.html)、[NuttX](https://nuttx.apache.org/docs/latest/) 的文档，分别查「任务创建」「队列」「互斥量」三个 API，做一张对照表。

**验收**

- [ ] 连续运行 72 小时不死机、不丢数据
- [ ] 拔掉通信线 30 秒后能自动恢复
- [ ] 能说出每个任务的周期、优先级、栈大小和选择理由
- [ ] 能画一张任务与中断的数据流图
- [ ] 能解释为什么这个项目里某个地方用了队列而不是通知

## 常见问题

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 高优先级任务一直跑，低优先级饿死 | 高优先级任务没有阻塞点 | 加 `vTaskDelay` 或改为事件驱动 |
| 系统偶发死机 | 栈溢出 | 打开溢出检测，测水位线 |
| 中断里调用普通 API | 用了非 `FromISR` 版本 | 全部换 `FromISR`，并加 `portYIELD_FROM_ISR` |
| 队列偶尔丢数据 | 队列太短或用了覆盖策略 | 加长队列，或用计数信号量做背压 |
| 优先级反转导致超时 | 用了二值信号量当锁 | 改用互斥量 |
| 低功耗模式下串口丢字节 | 睡眠时外设时钟被关 | 唤醒后重新初始化，或用 DMA |

## 关联章节

- [RTOS](./../roadmap/rtos)：概念速览与选型
- [RTOS 深入](./../roadmap/rtos-deep)：调度器实现、优先级继承、栈分析
- [低功耗设计](./../roadmap/low-power)：tickless 之外的低功耗手段
- [可靠性设计](./../roadmap/reliability)：看门狗与任务存活检测
