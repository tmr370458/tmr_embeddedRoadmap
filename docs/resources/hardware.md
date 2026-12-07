---
title: 硬件与工具
description: "开发板、调试器、示波器与逻辑分析仪的选型建议，以及不同预算下的最小配置。"
type: reference
tags: [资源, 索引]
---

# 硬件与工具

## 开发板

| 板子 | 阶段 | 说明 |
| --- | --- | --- |
| STC89C52 开发板 | 0–1 | 51 入门，几十元 |
| STM32F103C8T6 最小系统板 | 1 | 资料最多，成本最低 |
| STM32F407 / H743 开发板 | 1–2 | RTOS、USB、GUI |
| ESP32 开发板 | 1–2 | Wi-Fi / BLE |
| Linux 开发板（树莓派 / 全志） | 3 | 驱动与系统 |

## 仪器

| 工具 | 必要性 | 说明 |
| --- | --- | --- |
| 万用表 | 必需 | 查供电、通断、电平 |
| 逻辑分析仪 | 强烈建议 | 几十元即可，看协议波形效率极高 |
| 示波器 | 电赛必需 | 电源、信号类题目 |
| 可调电源 | 建议 | 限流保护，排查短路 |
| 热风枪 / 烙铁 | 建议 | 换芯片、飞线 |

## 软件

| 工具 | 用途 |
| --- | --- |
| Keil MDK | 51 / STM32，生态成熟 |
| STM32CubeIDE / CubeMX | 免费，跨平台，配置时钟树直观 |
| VS Code + Cortex-Debug | 现代开发流，配 OpenOCD |
| PlatformIO | 跨平台项目管理 |
| VOFA+ | 串口数据可视化，调 PID 神器 |
| Saleae Logic / PulseView | 逻辑分析仪软件 |
| SystemView | RTOS 调度可视化 |
| [KiCad](https://www.kicad.org/) | 开源 PCB 设计，不依赖授权 |
| [立创 EDA](https://lceda.cn/) | 免费在线画图，原理图到打板一条龙 |
| [Wokwi](https://wokwi.com/) | 浏览器仿真 Arduino / ESP32，没板子先验逻辑 |

## 采购与选型入口

| 站点 | 用途 |
| --- | --- |
| [立创商城](https://www.szlcsc.com/) | 查库存、价格与封装，比货用 |
| [立创开源硬件平台](https://oshwhub.com/) | 开源原理图与 PCB，电赛模块可直接抄 |
| [微雪电子 Wiki](https://www.waveshare.net/wiki/) | 模块接线与例程，买前先看文档 |
| [CNX Software](https://www.cnx-software.com/) | 开发板与 SoC 新闻，选型参考 |

## 采购建议

- 第一块板子选**资料最多**的，不要选最新的
- 逻辑分析仪不用买贵的，先买几十元的，够用再升级
- 电赛用的模块（电机驱动、电源模块、运放）提前囤，赛期买不到
