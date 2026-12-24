---
title: 路线图总览
description: "四阶段嵌入式路线图：先看知识依赖与学习产出，再按核心必修、方向选修和进阶专题选择路径。"
type: index
tags: [路线图, 学习路径, 知识依赖]
---
# 路线图总览

先做一次 [能力自测](../start/assessment)，拿到自己的起点，再按下面的依赖关系选课。不要因为页面多就从头线性读到底，也不要在前置知识没补齐时硬啃进阶专题。

## 知识依赖图

实线表示必须先掌握，虚线表示可以并行或按方向选学。工程实践贯穿全程，不等到最后再补。

```mermaid
flowchart TD
    subgraph S0["阶段 0 · 地基（核心必修）"]
        C[C 语言：指针 / 内存 / 位运算]
        H[电路与数字电路：电平 / 原理图]
        CS[计算机组成：中断 / 存储 / 总线]
    end

    subgraph S1["阶段 1 · 单片机（核心必修）"]
        M51[51 入门：建立寄存器直觉]
        MCU[STM32 外设：GPIO / 定时器 / ADC / 通信]
        PRJ[综合项目：采集 / 控制 / 日志]
    end

    subgraph S2["阶段 2 · 通信与系统（核心必修）"]
        PRO[协议：UART / I2C / SPI]
        CAN[CAN 总线]
        RTOS[RTOS：任务 / 调度 / 同步]
        LOW[底层：启动 / 链接脚本 / Bootloader]
        REL[可靠性 / 低功耗 / 存储]
    end

    subgraph S3A["阶段 3A · Linux 应用（方向必修）"]
        SYS[Linux 系统编程：进程 / 线程 / IPC / epoll]
        NET[网络与物联网接入]
    end

    subgraph S3B["阶段 3B · 嵌入式 Linux 工程（方向选修）"]
        TC[交叉编译与工具链]
        EL[嵌入式 Linux：设备树 / 根文件系统]
        DRV[Linux 驱动]
        OTA[Bootloader 与 OTA]
    end

    subgraph S3C["阶段 3C · 内核深入（进阶选修）"]
        KMEM[内存管理]
        KNET[网络协议栈]
        KSYNC[内核同步与并发]
        KSEC[安全与可信启动]
    end

    subgraph S3D["阶段 3D · 工程实践（贯穿）"]
        ENG[工程化 / CMake / CI]
        PERF[性能分析]
        TROUBLE[故障排查专题]
        HIL[项目验收与 HIL]
    end

    C --> M51 --> MCU --> PRJ
    H --> MCU
    CS --> MCU
    MCU --> PRO
    MCU --> RTOS
    PRO --> CAN
    PRO --> NET
    MCU --> LOW
    LOW --> OTA
    RTOS --> LOW
    MCU --> REL
    C --> SYS
    SYS --> NET
    SYS --> DRV
    TC --> EL --> DRV
    DRV --> OTA
    DRV --> KMEM
    DRV --> KSYNC
    NET --> KNET
    KMEM --> KSEC
    MCU -.并行.-> TROUBLE
    SYS -.并行.-> TROUBLE
    ENG -.贯穿.-> HIL
    PERF -.贯穿.-> TROUBLE
```

读图要点：

- **先修关系**：C 语言、电路与计算机组成是单片机的前置；Linux 系统编程是网络、驱动和性能分析的前置。
- **可以并行**：RTOS 与通信协议可以交替学；工程化工具从第一个项目就开始用；Linux 应用开发可以和 MCU 项目并行推进。
- **方向分叉**：阶段 3A 是 Linux 方向的共同基础；3B 按岗位需要选，3C 只在你已经能写驱动、想深入内核时再选。

## 必修、选修与贯穿实践

| 属性 | 包含内容 | 学习要求 |
| --- | --- | --- |
| **核心必修** | C 语言、电路与数电、51/STM32 外设、协议、RTOS、底层机制、可靠性 | 绝大多数嵌入式岗位都需要，必须配项目验收 |
| **方向选修** | Linux 应用开发、交叉编译、设备树、Linux 驱动、Bootloader 与 OTA | 走 Linux/MCU+Linux 路线必学；纯 MCU 岗可先学应用层与 OTA |
| **进阶专题** | 内核内存管理、网络协议栈、并发与内存模型、内核同步、存储、安全 | 不作为入门门槛，先有驱动和项目经验再学 |
| **工程实践（贯穿）** | Git、CMake、单元测试、CI、GDB、逻辑分析仪、性能分析、故障排查 | 从阶段 1 开始逐步融入每个项目，不单独攒到最后 |

**不要让初学者误以为必须学完整个 Linux 内核。** 内核专题是用来解释现象和突破瓶颈的，不是入门前置条件。

## 学习产出：学完能做什么

知识点是输入，工程能力才是输出。每进入一个模块前，先看它最终要让你具备什么能力：

| 知识模块 | 学完应达到的工程能力 | 对应页面 |
| --- | --- | --- |
| C 语言 | 能写出可维护的嵌入式 C 代码，理解对象模型、内存布局和未定义行为 | [C 语言](./c-language) |
| 电路与数电 | 能读常见原理图，分析上下拉、电平、供电和基础接口 | [电路与数电](./circuit) |
| STM32 外设 | 能独立配置 GPIO、定时器、ADC、DMA 和常见通信接口 | [STM32 外设](./stm32) |
| 通信协议 | 能读懂时序并用逻辑分析仪定位 ACK、时钟、粘包与错位问题 | [通信协议](./protocols) |
| CAN 总线 | 能计算位定时、配置过滤器并分析错误帧和总线关闭 | [CAN 总线](./can) |
| DMA 与连续采集 | 能设计定时器触发、循环 DMA、环形缓冲区的数据采集流程 | [STM32 外设](./stm32) · [实践项目](./practice-projects) |
| RTOS | 能划分任务、安排优先级、使用队列/信号量/互斥量并检测栈溢出 | [RTOS](./rtos) |
| Bootloader 与 OTA | 能实现分区、跳转、校验、升级传输和可回滚的双区方案 | [Bootloader 与 OTA](./bootloader) |
| Linux 进程与线程 | 能编写多进程/多线程程序，处理信号、管道、共享内存和同步 | [Linux 系统编程](./system-programming) |
| epoll 与网络编程 | 能实现非阻塞 TCP 服务器，处理半关闭、慢客户端和断线重连 | [Linux 系统编程](./system-programming) |
| Linux 驱动 | 能编写、编译、调试字符设备驱动，处理设备树、阻塞和并发 | [Linux 驱动开发](./linux-driver) |
| 内存管理 | 能分析内存泄漏、越界、OOM 和碎片问题并选择分析工具 | [Linux 内存管理](./linux-memory) |
| 性能分析 | 能用 perf、ftrace、strace 定位 CPU、启动、延迟和内存问题 | [性能分析](./profiling) |
| 故障排查 | 能按证据链定位 MCU 与 Linux 的崩溃、卡死、丢包和性能异常 | [故障排查专题](./troubleshooting) |

## 阶段划分逻辑

不是按知识点分类，而是按**能力跃迁**划分。每跨一个阶段，你能做的事情的性质会变：

| 阶段 | 之前 | 之后 |
| --- | --- | --- |
| 0 → 1 | 会写语法正确的 C | 能让代码在硬件上产生可观测的行为 |
| 1 → 2 | 会用外设 | 知道外设为什么这么工作，能组织多任务和可靠系统 |
| 2 → 3 | 能做出功能 | 能做出可维护、可调试、可交付的产品 |

## 每个阶段

### 阶段 0 · 地基（核心必修）

[C 语言](./c-language)（指针、结构体、位运算、内存布局）+ [电路与数电](./circuit)（欧姆定律、上下拉、电平、原理图阅读）。这一阶段最容易被人跳过，然后在后面反复卡住。

**学完产出**：能独立写一个多文件 C 程序，解释变量在内存中的位置；能看懂一块最小系统板原理图并说出每个接口的作用。

### 阶段 1 · 单片机（核心必修）

[51 入门](./8051) 建立“寄存器操作硬件”的直觉，[STM32 外设](./stm32) 建立“外设体系 + 中断 + DMA”的完整认知。这是投入最大、回报最直接的一段。

学完外设后必须做 [综合项目](./project)：数据采集终端、电机闭环、离线日志。**能跑通项目，才算真的会用外设。**

**学完产出**：能不看现成工程，从零配置 GPIO、定时器、ADC 和串口；能用 GDB、示波器或逻辑分析仪定位一个外设故障。

### 阶段 2 · 通信与系统（核心必修）

[通信协议](./protocols)（UART / I2C / SPI / CAN）、[RTOS](./rtos)（任务、调度、同步）、[底层机制](./low-level)（启动流程、链接脚本、Bootloader、OTA）。这一段决定你是“会点灯”还是“能干活”。

CAN 和 Bootloader 各自单独成页：[CAN 总线](./can) · [Bootloader 与 OTA](./bootloader)。

配套的 [调试与排错](./debug) 与 [故障排查专题](./troubleshooting) 要同步学：HardFault 定位、GDB、map 文件、栈溢出，这些是现场救命的技能。

想往下钻调度器和同步机制，看 [RTOS 深入](./rtos-deep)。

产品化的四件事在这一段补齐：数据怎么存（[存储与文件系统](./storage)）、电池怎么省（[低功耗设计](./low-power)）、出错怎么自愈（[可靠性设计](./reliability)）、设备怎么联网（[网络与物联网接入](./network)）。这四块是“能跑”和“能交付”的分界线。

带传感器或执行器的项目还要补两页：[信号处理与标定](./signal) 解决“读数为什么跳、标定该做几点”，[控制算法进阶](./control) 解决“PID 调不动时换什么结构”。

**学完产出**：能设计一个多任务采集终端，遇到 HardFault、总线锁死或任务栈溢出时，能拿出寄存器、波形和日志证据定位根因。

### 阶段 3 · 工程与 Linux

[工程化能力](./engineering)（Git 工作流、CMake、单元测试、CI）、嵌入式 Linux（交叉编译、设备树、根文件系统）。

**这一阶段不是一条必须从头学到尾的直线。** 先完成 A（Linux 应用开发），再按目标选 B（嵌入式 Linux 工程）或 C（内核深入，选修），D（工程实践）贯穿全程。不要因为 C 的页面多，就以为每块都要线性学完。

#### A. Linux 应用开发（方向必修）

| 主题 | 页面 | 解决什么 |
| --- | --- | --- |
| 用户态 | [Linux 系统编程](./system-programming) | 进程线程、IPC、epoll、信号 |
| 联网 | [网络与物联网接入](./network) | socket、MQTT、断网缓存 |
| 文件与基本 I/O | [Linux 存储与 I/O](./linux-storage) | 先读前两节：`write`/`fsync` 的边界，块层与 tracepoint 留到 C |

**学完产出**：能独立实现多连接非阻塞 TCP 服务，并用 `strace`、`ss`、`tcpdump` 定位阻塞和连接泄漏。

#### B. 嵌入式 Linux 工程（方向选修）

| 主题 | 页面 | 解决什么 |
| --- | --- | --- |
| 构建 | [交叉编译与工具链](./toolchain) | 工具链、sysroot、Buildroot |
| 系统 | [嵌入式 Linux](./embedded-linux) | 设备树、根文件系统、内核构建 |
| 内核态 | [Linux 驱动开发](./linux-driver) | 字符设备、设备树、platform |
| 升级 | [Bootloader 与 OTA](./bootloader) | 分区、跳转、A/B 回滚 |
| 运行环境 | [初始化与启动优化](./systemd) | systemd、启动链路、开机提速 |

**学完产出**：能把一个应用交叉编译到开发板，能写并调试字符设备驱动，能说明设备树节点如何匹配到驱动。

#### C. Linux 内核深入（进阶选修）

| 主题 | 页面 | 解决什么 |
| --- | --- | --- |
| 内存 | [Linux 内存管理](./linux-memory) | 地址空间、缺页、Page Cache、OOM |
| 网络 | [Linux 网络协议栈](./linux-netstack) | skb、NAPI、GRO/GSO、队列 |
| 并发 | [并发与内存模型](./concurrency) | 原子、内存序、false sharing |
| 内核同步 | [Linux 内核同步](./kernel-sync) | 上下文、锁选择、RCU |
| 存储 | [Linux 存储与 I/O](./linux-storage) | VFS、writeback、块层、fsync |
| 安全 | [嵌入式 Linux 安全](./linux-security) | Secure Boot、dm-verity、密钥 |

**学完产出**：能解释一个驱动或网络性能问题在内核里的具体路径，并用 ftrace、perf 或内核日志给出证据，而不是靠猜。

#### D. 工程实践（贯穿全程）

| 主题 | 页面 | 解决什么 |
| --- | --- | --- |
| 工程化 | [工程化能力](./engineering) | Git、CMake、单测、CI |
| 架构 | [系统架构与可测试性](./architecture) | 分层、HAL、接口替身、状态机 |
| 流水线 | [CI/CD 与 HIL](./ci-testing) | 自动构建、QEMU、硬件在环 |
| 收尾 | [性能分析](./profiling) | perf、ftrace、strace、内存问题 |
| 工具 | [调试工具速查](./toolbox) | GDB、OpenOCD、J-Link、逻辑分析仪、示波器与 GPU 工具命令 |
| 排障 | [故障排查专题](./troubleshooting) | 工具矩阵与八类真实故障证据链 |
| 实战 | [实践项目](./practice-projects) | 统一项目模板与三套验收 |

## 电赛

不放在主线里，因为它考察的是**短时间内的方案设计与实现能力**，和系统学习的节奏不同。但共用阶段 1、2 的知识。入口在 [电赛专题](../contest/)。

## AI Infra 扩展线

如果已经完成 C 语言、Linux、并发和性能分析，可以继续学习独立的 [AI Infra 知识库](https://tmr370458.github.io/ai-infra-knowledge-base/)。

## 学完怎么自查

每一阶段末尾都有**验收项目**，但真正判断“学会了”的标准是这三条：

1. 能不看教程，从零把一个外设配起来
2. 出问题时能说清“为什么”，而不是“改了这个就好了”
3. 代码能给别人看，对方能读懂并接着改

三条都满足，再进入下一阶段。否则补基础比赶进度划算。
