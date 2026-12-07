---
title: 电子设计竞赛 · 控制类
description: "电赛控制类专题：知识地图、真题库、案例库、代码模块库、训练题库与备赛路线，只做控制类。"
type: index
---
# 电子设计竞赛 · 控制类

这个专题只做**控制类**。电源、信号、仪器仪表不在这里。

## 七个栏目

<div class="entry-grid">
  <a class="entry-card" href="./control/">
    <span class="entry-num">01</span>
    <span class="entry-title">控制类知识地图</span>
    <span class="entry-desc">感知 / 决策 / 执行 / 调试四层，每层单独成页</span>
  </a>
  <a class="entry-card" href="./problems">
    <span class="entry-num">02</span>
    <span class="entry-title">真题库</span>
    <span class="entry-desc">2001–2025 控制类题目 + 18 道精讲</span>
  </a>
  <a class="entry-card" href="./cases/">
    <span class="entry-num">03</span>
    <span class="entry-title">优秀案例库</span>
    <span class="entry-desc">按年份拆解方案、核心代码、机械与标定、踩坑</span>
  </a>
  <a class="entry-card" href="./modules-code/">
    <span class="entry-num">04</span>
    <span class="entry-title">代码模块库</span>
    <span class="entry-desc">15 组可运行代码：逐行解释 → 调参 → 排错</span>
  </a>
  <a class="entry-card" href="./prepare">
    <span class="entry-num">05</span>
    <span class="entry-title">学习路径</span>
    <span class="entry-desc">六阶段备赛时间线，每阶段有量化验收标准</span>
  </a>
  <a class="entry-card" href="./selection">
    <span class="entry-num">06</span>
    <span class="entry-title">器件与工具</span>
    <span class="entry-desc">主控 / 驱动 / 摄像头 / IMU / 测距选型对比</span>
  </a>
  <a class="entry-card" href="./drills/">
    <span class="entry-num">07</span>
    <span class="entry-title">训练题库</span>
    <span class="entry-desc">定速 / 定点 / 定角 / 定轨迹 + 4 小时迷你赛</span>
  </a>
</div>

另见 [必会清单](./must-know)：按能力域自查，赛前逐项打勾。

## 为什么只做控制类

控制类是电赛里**最容易用一套能力覆盖多年题目**的方向：

- 核心能力高度复用：传感器 → 控制算法 → 执行器 → 视觉反馈
- 开源资料最多，复试现成本最低
- 和单片机岗位的技能栈重合度最高（PID、电机、编码器、串口、RTOS）

一套“循迹 + 闭环 + 云台 + 视觉”的能力，能覆盖 2003 年的智能车和 2023 年的目标追踪。

## 这个专题有什么

| 页面 | 内容 |
| --- | --- |
| [知识地图](./control/) | 感知 / 决策 / 执行 / 调试四层，每层单独成页 |
| [历年真题](./problems) | 2001–2025 控制类题目汇总，标注年份、题号、核心考点、难度 |
| [开源案例](./cases/) | 每年代表性开源仓库 + 方案拆解 + 核心算法注释 |
| [代码模块库](./modules-code/) | 15 组可运行模块：代码 → 逐行解释 → 调参 → 排错 |
| [训练题库](./drills/) | 定速 / 定点 / 定角 / 定轨迹 + 4 小时迷你赛 |
| [必会清单](./must-know) | 按能力域划分的自查表，赛前逐项打勾 |
| [备赛路线](./prepare) | 控制类专属的时间线与训练方法 |
| [器件选型](./selection) | 主控/驱动/摄像头/IMU/测距对比与踩坑 |
| [模块清单](./modules) | 需要提前囤的硬件 |

## 题型演进

```mermaid
flowchart LR
    A["2001–2007<br/>小车循迹<br/>跷跷板平衡"] --> B["2009–2015<br/>倒立摆/风力摆<br/>姿态闭环"]
    B --> C["2017–2019<br/>滚球/巡线<br/>视觉介入"]
    C --> D["2021–2025<br/>送药小车/目标追踪<br/>行进瞄准/多机协同"]
```text

一句话概括：**从“让车沿着线走”进化到“让光点追着目标打”**。硬件从单电机变成多电机 + 云台 + 摄像头，但底层永远是“误差 → 控制量 → 执行器”。

## 赛制要点

- 全国赛（国赛）：奇数年，通常 8 月初，四天三夜
- 省赛 / TI 杯：偶数年，各省时间不同，题号不统一
- 现场封闭制作，赛前公布题目，最后集中测评
- **基本要求占比最大**，先保基本分，再谈发挥

## 怎么用

1. 先看 [知识地图](./control/),知道控制类只有四层
2. 按 [备赛路线](./prepare) 的六阶段排时间，每阶段过验收线
3. 把 [代码模块库](./modules-code/) 全部跑通，整理成自己的库
4. 用 [训练题库](./drills/) 每天练一个闭环
5. 挑 3 个 [开源案例](./cases/) 逐行读懂核心部分，再看 [历年真题](./problems)
6. 用 [必会清单](./must-know) 自查，补空白项

## 第一次来

- 名词看不懂：先翻 [术语表](./glossary)
- 有具体疑问：[常见问题](./faq) 里按“入门 / 选题 / 调试 / 器材”分了组
- 想按标签找内容：[标签索引](./tags) 支持点标签筛选

## 一个前提

控制类的前提是**阶段 1、2 的单片机能力已经具备**：GPIO、定时器、PWM、ADC、串口、中断、DMA。没到这一步，先回 [路线图](../roadmap/)。
