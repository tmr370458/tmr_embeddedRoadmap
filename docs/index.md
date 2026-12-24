---
layout: home

hero:
  name: 嵌入式全栈路线图
  text: 从一块开发板，到能独立设计系统
  tagline: 两条主线并行：嵌入式主线走通原理，电赛控制类走通动手，共用一套底座
  actions:
    - theme: brand
      text: 学主线
      link: /roadmap/
    - theme: alt
      text: 打电赛
      link: /contest/
    - theme: alt
      text: 资源库
      link: /resources/
    - theme: alt
      text: AI Infra
      link: /ai-infra/

features:
  - title: 双专题，同一套底座
    details: 主线讲原理，电赛讲落地。C 语言、电路、外设、调试这些底座只写一遍，两条线各自引用，不用学两套。
  - title: 主线直达底层
    details: 从点灯到启动流程、Bootloader、RTOS 调度和 Linux 驱动，每一步都讲到寄存器与内核，不停在“会用库”这一层。
  - title: 电赛只做控制类
    details: 2001–2025 历年真题、可用的开源案例拆解、15 个模块代码和必会清单，按“让机器按预期运动”组织。
  - title: 一条路径，不是一堆链接
    details: 每个阶段都有前置依赖、验收标准和人力预算，避免“收藏了几百个链接，一个都没看完”。
---

## 学习主线 · 从地基到系统

<div class="entry-grid">
  <a class="entry-card" href="roadmap/c-language">
    <span class="entry-num">01</span>
    <span class="entry-title">C 语言</span>
    <span class="entry-desc">指针、内存布局、位运算，地基中的地基</span>
  </a>
  <a class="entry-card" href="roadmap/c-detail">
    <span class="entry-num">02</span>
    <span class="entry-title">C 语言细节</span>
    <span class="entry-desc">50 个坑：对齐、UB、编译链接、手撕实现</span>
  </a>
  <a class="entry-card" href="roadmap/stm32">
    <span class="entry-num">03</span>
    <span class="entry-title">STM32 外设</span>
    <span class="entry-desc">GPIO / 中断 / DMA / 定时器 / ADC，逐层建立</span>
  </a>
  <a class="entry-card" href="roadmap/rtos">
    <span class="entry-num">04</span>
    <span class="entry-title">RTOS</span>
    <span class="entry-desc">任务、调度、同步，从裸机到多任务</span>
  </a>
  <a class="entry-card" href="roadmap/rtos-deep">
    <span class="entry-num">05</span>
    <span class="entry-title">RTOS 深入</span>
    <span class="entry-desc">O(1) 调度、上下文切换、优先级继承</span>
  </a>
  <a class="entry-card" href="roadmap/linux-driver">
    <span class="entry-num">06</span>
    <span class="entry-title">Linux 驱动</span>
    <span class="entry-desc">字符设备、设备树、platform、中断并发</span>
  </a>
</div>

## 电赛控制类 · 七个栏目

<div class="entry-grid">
  <a class="entry-card" href="contest/control/">
    <span class="entry-num">01</span>
    <span class="entry-title">知识地图</span>
    <span class="entry-desc">感知 / 决策 / 执行 / 调试</span>
  </a>
  <a class="entry-card" href="contest/problems">
    <span class="entry-num">02</span>
    <span class="entry-title">真题库</span>
    <span class="entry-desc">2001–2025 控制类题目，重点年份逐题精讲</span>
  </a>
  <a class="entry-card" href="contest/cases/">
    <span class="entry-num">03</span>
    <span class="entry-title">案例库</span>
    <span class="entry-desc">方案、代码、机械、标定、踩坑</span>
  </a>
  <a class="entry-card" href="contest/modules-code/">
    <span class="entry-num">04</span>
    <span class="entry-title">代码模块库</span>
    <span class="entry-desc">15 个代码模块 + 排错与调参方法</span>
  </a>
  <a class="entry-card" href="contest/prepare">
    <span class="entry-num">05</span>
    <span class="entry-title">学习路径</span>
    <span class="entry-desc">六阶段 + 量化验收标准</span>
  </a>
  <a class="entry-card" href="contest/selection">
    <span class="entry-num">06</span>
    <span class="entry-title">器件与工具</span>
    <span class="entry-desc">选型对比 + 囤货清单</span>
  </a>
  <a class="entry-card" href="contest/drills/">
    <span class="entry-num">07</span>
    <span class="entry-title">训练题库</span>
    <span class="entry-desc">定速 / 定点 / 定角 / 定轨迹</span>
  </a>
</div>

## AI Infra · GPU 与推理系统

<div class="entry-grid">
  <a class="entry-card" href="ai-infra/gpu">
    <span class="entry-num">GPU</span>
    <span class="entry-title">GPU 架构与 CUDA</span>
    <span class="entry-desc">SM、warp、显存层级、kernel 与 Nsight 工具</span>
  </a>
  <a class="entry-card" href="ai-infra/operators">
    <span class="entry-num">OP</span>
    <span class="entry-title">算子开发与优化</span>
    <span class="entry-desc">GEMM、卷积、Softmax、Attention 与融合</span>
  </a>
  <a class="entry-card" href="ai-infra/training">
    <span class="entry-num">DIST</span>
    <span class="entry-title">分布式训练与通信</span>
    <span class="entry-desc">DP / TP / PP / FSDP、NCCL 与显存账本</span>
  </a>
  <a class="entry-card" href="ai-infra/inference">
    <span class="entry-num">SERVE</span>
    <span class="entry-title">推理引擎与服务</span>
    <span class="entry-desc">KV Cache、批处理、量化、延迟与吞吐</span>
  </a>
</div>

## 资源与索引

<div class="entry-grid">
  <a class="entry-card" href="resources/">
    <span class="entry-num">LIB</span>
    <span class="entry-title">资源库</span>
    <span class="entry-desc">教程、手册、视频与工具，按语言 / 类型 / 阶段 / 难度筛选</span>
  </a>
  <a class="entry-card" href="contest/tags">
    <span class="entry-num">TAG</span>
    <span class="entry-title">标签索引</span>
    <span class="entry-desc">按主题横向检索全站页面</span>
  </a>
  <a class="entry-card" href="contest/glossary">
    <span class="entry-num">TERM</span>
    <span class="entry-title">术语表</span>
    <span class="entry-desc">控制类常见名词与缩写的准确定义</span>
  </a>
  <a class="entry-card" href="sitemap">
    <span class="entry-num">ALL</span>
    <span class="entry-title">全站页面索引</span>
    <span class="entry-desc">按分区列出全部页面，附摘要与关键词过滤</span>
  </a>
  <a class="entry-card" href="courses/">
    <span class="entry-num">COURSE</span>
    <span class="entry-title">课程</span>
    <span class="entry-desc">8 门课、78 讲，从 STM32 到 Linux 的完整教学计划</span>
  </a>
</div>

## 最近更新

<script setup>
import { changelog } from './.vitepress/data/changelog.mts'

const latest = changelog.slice(0, 6)
</script>

<div class="update-list">
  <a v-for="item in latest" :key="item.date + item.title" class="update-item" :href="item.url">
    <span class="update-date">{{ item.date }}</span>
    <span class="update-body">
      <span class="update-title">{{ item.title }}</span>
      <span class="update-desc">{{ item.desc }}</span>
    </span>
    <span v-if="item.tag" class="update-tag">{{ item.tag }}</span>
  </a>
</div>

## 这套资料解决什么问题

网上嵌入式资料不缺，缺的是**顺序**和**停止条件**。常见困境：

- 教程看了一堆，每个都停在点灯和串口，不知道下一步是什么
- 学完 STM32 不知道离岗位还差多远
- 想做电赛，但不知道要准备哪些模块、什么时间点开始
- 英文资料质量高，但不知道哪些值得啃

这里按“能走通”来组织：

| 阶段 | 目标 | 验收标准 |
| --- | --- | --- |
| 0 地基 | 会写能编译的 C，看得懂原理图 | 手写一个不用库的延时和 GPIO 操作 |
| 1 单片机 | 掌握一颗 MCU 的外设体系 | 独立做出带中断、DMA、定时器的完整项目 |
| 2 系统 | 理解协议、调度和底层机制 | 能读启动文件，能移植一个 RTOS |
| 3 岗位 | 具备工程化与调试能力 | 能独立定位一个偶发死机问题 |

## 从哪里开始

1. 读 [怎么用](./start/how-to-use)，搞清这套资料的边界
2. 按 [环境准备](./start/setup) 把工具链装好，别在配置上卡三天
3. 进 [路线图](./roadmap/)，从你当前所在的阶段切入，不用从第一页读起
