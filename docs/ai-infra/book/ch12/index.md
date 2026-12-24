---
title: "第 12 章 端边云协同"
description: "一张图片交给云端精修，模型运行0.3 秒，用户却等待12.8 秒。将模型加速十倍，只能节省0.27 秒；把输"
type: index
stage: 3
level: 3
tags: [AI Infra, 知识库, 深入理解 AI Infra, 第12章]
chapter: 12
---

# 第 12 章 端边云协同

> 本章共 7 节，覆盖原书第 12 章正文、图示和练习。

<div class="book-chapter-label">本章目录</div>

<div class="book-section-grid"><a class="entry-card" href="./s01"><span class="entry-num">01</span><span class="entry-title">12.1 从模型运行时间到完整交互时间</span></a><a class="entry-card" href="./s02"><span class="entry-num">02</span><span class="entry-title">12.2 跨设备分工</span></a><a class="entry-card" href="./s03"><span class="entry-num">03</span><span class="entry-title">12.3 广域网传输中的额外开销与等待</span></a><a class="entry-card" href="./s04"><span class="entry-num">04</span><span class="entry-title">12.4 无线变化下的交互与恢复</span></a><a class="entry-card" href="./s05"><span class="entry-num">05</span><span class="entry-title">12.5 从端边云分工到完整部署</span></a><a class="entry-card" href="./s06"><span class="entry-num">06</span><span class="entry-title">练习</span></a><a class="entry-card" href="./s07"><span class="entry-num">07</span><span class="entry-title">本章小结</span></a></div>

一张图片交给云端精修，模型运行0.3 秒，用户却等待12.8 秒。将模型加速十倍，只能节省0.27 秒；把输入文件压缩到原来的一半，却能节省近6 秒。决定模型放在哪里时，需要比较整个任务的完成时间。远端设备可以加快模型计算，但调用远端服务也会增加传输和等待时间。只有远端节省的计算时间多于新增的传输与等待时间，集中到云端部署才划算；模型推理变快以后，许多交互任务已不满足这一条件。

第8—11 章介绍了模型服务、资源调度和任务运行环境。本章讨论如何把这些服务和环境部署到不同设备上。<strong>端侧</strong>采集输入并与用户交互；<strong>边缘</strong>是在附近提供计算的工作站或服务节点；<strong>云端</strong>提供远程资源池。终端可以在本地执行，也可以调用附近工作站或云端服务，还可以把模型的不同阶段分配给不同设备。

本章先用图片精修建立时间模型，再用语音解释流水线中的先后依赖，最后为根据截图判断下一步、再调用工具执行操作的截图Agent 选择部署方案。图片精修需要计算完整成片何时返回，语音需要分析音频能否连续播放，Agent 则要累计每轮通信与执行的开销。三类任务共用一套分析方法：先计算处理和传输各需多久，再确定哪些步骤必须等待，最后加入连接建立、排队和故障恢复等实际开销。
