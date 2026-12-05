---
title: 术语表
description: "控制类常用术语表：按第一次听到会懵的顺序排，每条一句话解释，附对应页面链接。"
type: reference
tags: [术语]
---
# 术语表

按“第一次听到会懵”的顺序排。每条给一句话解释，不写教科书定义。

| 术语 | 英文 | 一句话解释 | 常见于 |
| --- | --- | --- | --- |
| 闭环 | Closed Loop | 用传感器测结果，再反过来修正输出 | 所有控制题 |
| 开环 | Open Loop | 只给指令不看结果，比如固定 PWM | 标定、降级方案 |
| 串级 | Cascade | 两个环套在一起，外环的输出是内环的目标 | 平衡车、云台 |
| 死区 | Deadband | 误差很小时不动作，防止来回抖 | 舵机、循迹 |
| 饱和 | Saturation | 输出已经到上限，再算也加不上去 | 电机、PID |
| 积分饱和 | Integral Windup | 输出饱和了积分还在累加，退出时长时间回不来 | 位置环 |
| 超调 | Overshoot | 冲过目标再回来 | 所有阶跃响应 |
| 稳态误差 | Steady-state Error | 稳定后和目标之间还剩的差 | 速度环 |
| 前馈 | Feedforward | 提前按已知扰动加一个量，不等误差出现 | 坡道、云台 |
| 标定 | Calibration | 建立“传感器读数 ↔ 物理量”的对应关系 | 视觉、IMU |
| 回差 | Backlash | 正走和反走回来，位置不一样 | 舵机、齿轮 |
| 零偏 | Bias | 静止时陀螺仪不为 0 的固定偏移 | IMU |
| 互补滤波 | Complementary Filter | 陀螺短期准、加速度计长期准，按比例混合 | 姿态解算 |
| 卡尔曼滤波 | Kalman Filter | 用模型预测和测量加权估计状态 | 高精度融合 |
| 四倍频 | 4x Encoding | AB 相编码器每个周期数 4 个边沿 | 测速 |
| M 法 / T 法 | - | 固定时间数脉冲 / 固定脉冲测时间 | 编码器测速 |
| 差速 | Differential Drive | 左右轮速度不同实现转向 | 两轮车 |
| 运动学 | Kinematics | 轮速和车体速度/角速度的换算 | 路径规划 |
| 插补 | Interpolation | 把一段轨迹拆成很多小目标点 | 画圆、直线 |
| 状态机 | FSM | 把流程拆成状态和转移条件 | 全流程题 |
| 看门狗 | Watchdog | 程序跑飞时自动复位 | 可靠性 |
| 中断 | Interrupt | 外设事件打断主程序去处理 | 编码器、串口 |
| DMA | Direct Memory Access | 外设直接搬数据到内存，不占 CPU | 串口、ADC |
| PWM | Pulse Width Modulation | 用占空比调电压/功率 | 电机、舵机 |
| ADC | Analog-to-Digital | 把电压变成数字 | 电池、传感器 |
| I2C / SPI / UART | - | 三种常见板间通信总线 | 传感器、屏幕 |
| CRC | Cyclic Redundancy Check | 校验数据有没有传错 | 串口帧 |
| 帧头 | Frame Header | 一帧数据的起始标志，用于对齐 | 通信协议 |
| 重同步 | Resync | 坏帧后重新找到下一帧起点 | 串口接收 |
| 上位机 | Host / GUI | 电脑上收数据、画波形、改参数的软件 | 调参 |
| VOFA+ | - | 常用串口波形软件，支持 JustFloat | 调试 |
| RTOS | Real-Time OS | 按优先级调度任务的实时系统 | 岗位、复杂题 |
| Bootloader | - | 上电先运行的小程序，负责升级/跳转 | 岗位 |
| 裸机 | Bare Metal | 不用操作系统，主循环 + 中断 | 电赛主流 |
| 基本要求 | Basic Requirements | 评分表里占大头、必须全做的部分 | 所有题 |
| 发挥部分 | Extended Requirements | 拉开差距的进阶指标 | 所有题 |
| 测评 | Judging | 现场按评分表逐项测试 | 赛制 |
| 国赛 / 省赛 | National / Provincial | 奇数年全国赛，偶数年省赛/TI 杯 | 赛制 |

## 怎么用

- 读到不懂的词，先在这里查一句话解释
- 想看代码，去 [代码模块库](./modules-code/)
- 想看它在题里怎么用，去 [案例库](./cases/)
- 想要完整知识结构，去 [知识地图](./control/)
