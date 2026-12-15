---
title: 无线协议栈课
description: "8 讲从射频常识走到可量产：链路预算、BLE 广播与 GATT、低功耗连接参数、LoRa 与 LoRaWAN、Wi-Fi 与 MQTT、天线布局与认证，每讲给可测量的验收标准。"
type: guide
stage: 3
level: 3
tags: [课程, 无线, BLE, LoRa, MQTT]
---
# 无线协议栈课

## 课程说明

无线是嵌入式里最容易被低估的方向：代码跑通不等于链路可用，链路可用不等于能过认证。这门课 8 讲，建议 6–8 周，每讲 4–6 小时。

课程分三条线：BLE 做近距离配网与穿戴，LoRa 做远距离低功耗，Wi-Fi 做高带宽接入。三条线共用前面的射频基础和后面的天线、认证，所以第 1 讲和第 8 讲不要跳。

**主线资料**：

- [Nordic Developer Academy](https://academy.nordicsemi.com/)，BLE 讲得最系统，从广播到低功耗都有实验
- [Zephyr Bluetooth 文档](https://docs.zephyrproject.org/latest/connectivity/bluetooth/index.html)，看协议栈分层与主机配置
- [LoRa Alliance 规范](https://lora-alliance.org/resource_hub/lorawan-specification-v1-0-4/)，LoRaWAN 入网与帧格式的权威来源
- [MQTT 官方文档](https://mqtt.org/)，看 QoS 与保留消息
- 站内 [网络与协议](./../roadmap/network)

**硬件**：一块 nRF52 或 ESP32 开发板，一块 LoRa 模块（SX1276 或 SX1262），两根对应频段的天线。没有天线不要发射，会烧功放。

## 课前准备

- 会用串口打印，会看逻辑分析仪
- 知道 dBm、dB、dBi 的区别
- 有一台能抓包的手机或嗅探器
- 了解 UDP 与 TCP 的基本区别

## 第 1 讲 · 射频基础与链路预算

**目标**：能算出一条链路的理论距离，并解释实测为什么差很多。

**资料**

- [Nordic Academy：无线基础](https://academy.nordicsemi.com/courses/bluetooth-low-energy-fundamentals/)
- 站内 [信号处理与标定](./../roadmap/signal)，看噪声与信噪比

**关键问题**

- dBm、dB、dBi 分别是什么，为什么功率相加等于 dB 相加？
- 自由空间损耗公式里，距离翻倍损耗增加多少？
- 接收灵敏度、发射功率、天线增益、余量，怎么组成链路预算？
- 2.4GHz 和 433MHz 的绕射、穿透、天线尺寸差多少？
- 为什么标称 1km 的模块，室内只能跑 30m？

**动手**：用两块板做 RSSI 随距离变化的曲线，分别在空旷和室内测，和自由空间公式对比。再把人挡在中间，记录衰减。

**验收**：能画出两条 RSSI-距离曲线，并算出本链路在室内的可靠距离和余量。

## 第 2 讲 · BLE 协议栈与广播

**目标**：能说清 BLE 从广播到连接的分层，并能自己设计广播包。

**资料**

- [Zephyr：Bluetooth 架构](https://docs.zephyrproject.org/latest/connectivity/bluetooth/architecture.html)
- [Nordic Academy：BLE 基础](https://academy.nordicsemi.com/courses/bluetooth-low-energy-fundamentals/)

**关键问题**

- Controller、Host、Application 三层各自负责什么，HCI 在哪？
- 广播信道为什么是 37、38、39，跳频怎么避开 Wi-Fi？
- 广播间隔、广播类型、可连接与不可连接，分别适合什么场景？
- 扫描请求和扫描响应，能多带多少字节？
- 连接建立后，主从角色和连接事件怎么工作？

**动手**：用 nRF Connect 抓自己的广播包，解析出设备名、UUID、厂商数据。再把广播间隔从 100ms 改到 1s，观察手机发现速度和功耗变化。

**验收**：能用手机看到自定义广播内容，并能解释包里每一个字节的含义。

## 第 3 讲 · GATT 服务与配网

**目标**：设计一套可扩展的 GATT 服务，并完成手机到设备的配置下发。

**资料**

- [Zephyr：GATT](https://docs.zephyrproject.org/latest/connectivity/bluetooth/api/gatt.html)
- [Nordic Academy：GATT 与连接](https://academy.nordicsemi.com/courses/bluetooth-low-energy-fundamentals/)

**关键问题**

- Service、Characteristic、Descriptor 的层级关系是什么？
- Read、Write、Write Without Response、Notify、Indicate 分别什么时候用？
- MTU 协商能到多少，为什么默认只有 23 字节？
- 配网时传 SSID 和密码，用明文还是加密，绑定怎么做的？
- 多个服务怎么分配 UUID，16 位和 128 位怎么选？

**动手**：实现一个自定义服务：一个可写特征收配置，一个通知特征回状态。用手机 App 完成「写 SSID → 写密码 → 收到成功通知」的完整流程。

**验收**：配网流程成功率 100%，断线重连后配置不丢，且能解释每个特征的权限设置。

## 第 4 讲 · BLE 低功耗

**目标**：把平均电流降到微安级，并用实测数据证明。

**资料**

- [Nordic Academy：低功耗设计](https://academy.nordicsemi.com/courses/bluetooth-low-energy-fundamentals/)
- 站内 [低功耗设计](./../roadmap/low-power)

**关键问题**

- 连接间隔、从机延迟、监督超时，三者怎么共同决定功耗？
- 广播间隔和可发现性怎么折中？
- 芯片的睡眠模式有哪几级，RAM 保持和 GPIO 唤醒各耗多少？
- 为什么「发一包就睡」比「保持连接」省电，代价是什么？
- 用万用表测平均电流为什么不准，该怎么测？

**动手**：用电源分析仪或高精度电流表，测广播、连接、休眠三种状态的平均电流。把连接间隔从 100ms 调到 1s，记录功耗和延迟的变化。

**验收**：待机平均电流小于 20uA，且能给出「功耗—延迟」的取舍表。

## 第 5 讲 · LoRa 物理层

**目标**：能根据距离、速率、功耗选出一组合适的 LoRa 参数。

**资料**

- [Semtech LoRa 技术页](https://www.semtech.com/lora)
- [LoRa Alliance：LoRaWAN 规范](https://lora-alliance.org/resource_hub/lorawan-specification-v1-0-4/)

**关键问题**

- 扩频因子 SF 每加一，速率和灵敏度各变多少？
- 带宽、编码率、前导码，分别影响什么？
- 空中时间怎么算，为什么 SF12 发一包要两秒？
- 433MHz、868MHz、915MHz 各自在哪些地区合法？
- 占空比限制是什么，超了会有什么后果？

**动手**：用 SX1276 在 470MHz 发固定长度包，逐个改 SF 和 BW，用示波器或模块寄存器算出空中时间，和公式对比。再测不同 SF 下的接收灵敏度。

**验收**：空中时间计算与实测误差小于 10%，能给出三组「距离优先、速率优先、功耗优先」的参数。

## 第 6 讲 · LoRaWAN 入网与 Class

**目标**：把节点接入一个 LoRaWAN 网络，并说清三种 Class 的取舍。

**资料**

- [LoRaWAN 规范](https://lora-alliance.org/resource_hub/lorawan-specification-v1-0-4/)
- [The Things Network 文档](https://www.thethingsnetwork.org/docs/)

**关键问题**

- OTAA 和 ABP 入网的区别，为什么量产必须用 OTAA？
- DevEUI、JoinEUI、AppKey 各自是什么，谁能公开？
- Class A、B、C 的接收窗口怎么开，功耗差多少？
- ADR 是干什么的，什么时候该关掉？
- 下行帧丢失时，节点怎么恢复？

**动手**：用一块 LoRaWAN 节点接入 TTN，完成 OTAA 入网，上行一条温湿度数据，下行一条配置。再把 Class A 改成 Class C，测功耗变化。

**验收**：入网成功并能看到上下行日志，能解释 JoinAccept 里的每一个字段。

## 第 7 讲 · Wi-Fi 与 MQTT

**目标**：让设备稳定接入云端，断网能缓存，恢复能补传。

**资料**

- [ESP-IDF Wi-Fi 文档](https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-reference/network/esp_wifi.html)
- [MQTT 官方文档](https://mqtt.org/)
- 站内 [网络与协议](./../roadmap/network)，看 TCP 与 MQTT 的边界

**关键问题**

- Wi-Fi 扫描、连接、重连的状态机该怎么写？
- MQTT 的 QoS 0、1、2 分别保证什么，为什么 QoS 2 很少用？
- 保留消息、遗嘱消息、清洁会话，各自解决什么问题？
- 断网时数据存哪，补传时怎么去重？
- TLS 证书怎么存，设备数量大时怎么管理？

**动手**：用 ESP32 连 Wi-Fi 和 MQTT，每秒上报一条数据；拔掉路由器 5 分钟再恢复，要求数据不丢、不重复、顺序正确。

**验收**：断网 5 分钟后的补传完整，服务端无重复数据，重连时间小于 10 秒。

## 第 8 讲 · 天线、布局与认证

**目标**：把射频部分布对，并知道产品上市前要过哪些测试。

**资料**

- [Semtech：天线与布局指南](https://www.semtech.com/lora)
- 站内 [常用器件与典型电路](./../roadmap/components)

**关键问题**

- 天线净空区为什么不能铺铜、不能走线，要留多大？
- 50 欧姆阻抗怎么控制，微带线和共面波导怎么选？
- 巴伦和匹配网络的作用是什么，没有网分怎么调？
- 晶振、DC-DC、USB 接口分别怎么干扰射频？
- CE、FCC、SRRC 各自测什么，预测试要准备什么？

**动手**：把天线放到三种位置：远离板边、贴板边、下方铺铜，分别测 RSSI 和丢包率。再用近场探头找板上的辐射热点。

**验收**：能给出天线净空和匹配的检查清单，并拿出三种布局的实测对比。

## 学完之后

八讲做完，你应该能独立完成一个无线节点的选型、链路预算、协议接入和射频布局，也能在「连不上、距离短、功耗高」时按层定位。这套能力对应智能家居、穿戴、表计、资产追踪、工业传感等岗位。

想继续深入，可以补：BLE Mesh、Thread 与 Matter、LoRaWAN 服务器搭建、射频认证整改。站内目前还没有这四块。
