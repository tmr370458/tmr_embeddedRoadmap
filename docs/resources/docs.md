---
title: 文档与手册
description: "芯片参考手册、数据手册与应用笔记怎么读，按章节定位信息而不是从头翻到尾。"
type: reference
tags: [资源, 索引]
---

# 文档与手册

## 为什么必须读手册

教程会过时、会省略、会写错。**Reference Manual 不会。** 学会按章节查手册，是嵌入式工程师最核心的元技能。

## 芯片手册

| 文档 | 用途 |
| --- | --- |
| Datasheet | 引脚定义、电气特性、封装、极限参数 |
| Reference Manual（RM） | 外设寄存器与工作模式，最常查 |
| Programming Manual（PM） | 内核指令集与异常模型 |
| Errata Sheet | 芯片缺陷，遇到“不可能的问题”先查它 |

## 常用链接

| 资源 | 说明 |
| --- | --- |
| [ST 官网 STM32 文档](https://www.st.com/en/microcontrollers-microprocessors/stm32-32-bit-arm-cortex-mcus.html) | RM / DS / AN 全在这 |
| [TI 中文技术文档](https://www.ti.com.cn/) | 电源、运放、MCU，中文资料多 |
| [NXP 文档](https://www.nxp.com/) | i.MXRT、LPC 系列 |
| [ARM Cortex-M 文档](https://developer.arm.com/documentation/) | 内核架构、异常模型 |
| [沁恒 WCH](https://www.wch.cn/) | CH32 / CH340 / USB 芯片，中文手册齐全 |
| [兆易创新 GD32](https://www.gd32mcu.com/) | 国产 Cortex-M 替代，固件库与 STM32 相似 |
| [乐鑫 Espressif（中文）](https://www.espressif.com.cn/) | ESP32 datasheet 与 ESP-IDF 文档 |
| [微雪电子 Wiki](https://www.waveshare.net/wiki/) | 模块与开发板的接线和例程 |
| [Total Phase 协议教程](https://www.totalphase.com/support/articles/) | I2C / SPI / CAN 时序图清晰 |

## 读手册的方法

1. **先看目录结构**，建立“这个外设大概有哪些寄存器”的印象
2. **读功能描述**，理解工作模式，不要一上来就啃寄存器表
3. **对照例程看寄存器**，把代码里的操作和手册对应起来
4. **遇到问题回查 Errata**，很多“玄学问题”手册里写了

## 协议规范

| 规范 | 说明 |
| --- | --- |
| I2C-bus specification（NXP） | 短，必读 |
| CAN 2.0B / ISO 11898 | 车载方向必读 |
| USB 2.0 spec | 只看枚举和描述符章节即可 |
| Modbus Application Protocol | 工业方向常用 |
