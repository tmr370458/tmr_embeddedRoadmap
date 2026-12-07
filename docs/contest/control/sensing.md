---
title: 感知层
description: "每个传感器只回答三个问题：量程够不够、噪声多大、符号对不对。"
type: knowledge
tags: [感知, 传感器]
---
# 感知层

每个传感器只回答三个问题：**量程够不够、噪声多大、符号对不对**。

<svg class="fig" viewBox="0 0 720 300" role="img" aria-label="控制类常见传感器分类">
  <text x="0" y="14" font-size="13" class="muted">按“输出什么物理量”分类，比按型号背更有用</text>
  <rect x="20" y="40" width="150" height="102" rx="10" class="box"/>
  <text x="95" y="68" font-size="15" text-anchor="middle">测距 / 定位</text>
  <text x="95" y="92" font-size="12" class="muted" text-anchor="middle">超声波 · 激光</text>
  <text x="95" y="110" font-size="12" class="muted" text-anchor="middle">OpenMV 色块中心</text>
  <text x="95" y="128" font-size="11" class="muted" text-anchor="middle">距离 / 像素坐标</text>
  <rect x="190" y="40" width="150" height="102" rx="10" class="box"/>
  <text x="265" y="68" font-size="15" text-anchor="middle">速度 / 位移</text>
  <text x="265" y="92" font-size="12" class="muted" text-anchor="middle">霍尔 / 光电编码器</text>
  <text x="265" y="110" font-size="12" class="muted" text-anchor="middle">M 法 / T 法 / M-T 法</text>
  <text x="265" y="128" font-size="11" class="muted" text-anchor="middle">脉冲计数</text>
  <rect x="360" y="40" width="150" height="102" rx="10" class="box"/>
  <text x="435" y="68" font-size="15" text-anchor="middle">姿态 / 角速度</text>
  <text x="435" y="92" font-size="12" class="muted" text-anchor="middle">MPU6050 · ICM20602</text>
  <text x="435" y="110" font-size="12" class="muted" text-anchor="middle">互补滤波 / 卡尔曼</text>
  <text x="435" y="128" font-size="11" class="muted" text-anchor="middle">pitch / roll / yaw</text>
  <rect x="530" y="40" width="170" height="102" rx="10" class="box"/>
  <text x="615" y="68" font-size="15" text-anchor="middle">位置 / 通断</text>
  <text x="615" y="92" font-size="12" class="muted" text-anchor="middle">红外对管 · 电磁线圈</text>
  <text x="615" y="110" font-size="12" class="muted" text-anchor="middle">限位开关 · 按键</text>
  <text x="615" y="128" font-size="11" class="muted" text-anchor="middle">偏差 / 0-1 电平</text>
  <text x="95" y="182" font-size="13" text-anchor="middle" class="accent">连续量</text>
  <text x="435" y="182" font-size="13" text-anchor="middle" class="accent">有噪声，必须滤波</text>
  <rect x="120" y="214" width="480" height="48" rx="10" class="box"/>
  <text x="360" y="234" font-size="13" text-anchor="middle">统一成“误差 = 目标 − 测量”再进控制器</text>
  <text x="360" y="251" font-size="11" class="muted" text-anchor="middle">单位、符号、零点必须先标定，否则 PID 一定调不好</text>
</svg>

<p class="fig-caption">图 1 · 传感器不是越多越好，关键是把每个量都变成可比较的误差</p>

## 摄像头（OpenMV / K230 / 树莓派）

**是什么**：把画面变成坐标。控制类真正需要的不是图像，而是“目标中心在哪、多大、偏了多少”。

| 平台 | 适合 | 不适合 |
| --- | --- | --- |
| OpenMV | 色块、矩形、圆、AprilTag，开发最快 | 复杂神经网络 |
| K230 | 需要分类/检测模型 | 上手成本高 |
| 树莓派 | 多目标、复杂逻辑、和主控同一套代码 | 功耗、启动时间 |

**用在哪些题**：2017 滚球（球心）、2019 巡线（线/路口）、2021 送药（数字/病房）、2023 追踪（靶框 + 光点）。

**最小验证代码**（OpenMV）：

```python
import sensor, image

sensor.reset()
sensor.set_pixformat(sensor.RGB565)
sensor.set_framesize(sensor.QVGA)
sensor.skip_frames(time=1500)
sensor.set_auto_gain(False)
sensor.set_auto_whitebal(False)

while True:
    img = sensor.snapshot()
    blobs = img.find_blobs([(30, 100, 15, 90, 0, 70)], pixels_threshold=100)
    if blobs:
        b = max(blobs, key=lambda x: x.pixels())
        print(b.cx(), b.cy(), b.w(), b.h())
```text

**验收**：目标移动时，串口输出的坐标单调跟随，不跳变、不丢帧超过 100ms。

固定阈值在赛场灯光下很容易失效，二值化优先用大津法自动求阈值：

```c
uint8_t otsu_threshold(const uint8_t *gray, int n)
{
    uint32_t hist[256] = {0};
    for (int i = 0; i < n; i++) hist[gray[i]]++;

    float total = (float)n, sum = 0;
    for (int i = 0; i < 256; i++) sum += (float)i * hist[i];

    float sum_b = 0, w_b = 0, max_var = 0;
    uint8_t best = 128;

    for (int t = 0; t < 256; t++) {
        w_b += (float)hist[t];
        if (w_b == 0) continue;

        float w_f = total - w_b;
        if (w_f == 0) break;

        sum_b += (float)t * hist[t];
        float m_b = sum_b / w_b;
        float m_f = (sum - sum_b) / w_f;
        float var = w_b * w_f * (m_b - m_f) * (m_b - m_f);

        if (var > max_var) { max_var = var; best = (uint8_t)t; }
    }
    return best;
}
```text

**注意**：Otsu 假设画面里前景背景各占一定比例。纯白背景（没有目标）时阈值会乱跳，**必须同时判断目标面积**。

## 编码器

**是什么**：把转动变成脉冲。控制类要的是**速度**和**里程**。

| 方法 | 原理 | 适用 |
| --- | --- | --- |
| M 法 | 固定时间数脉冲 | 高速 |
| T 法 | 固定脉冲测时间 | 低速 |
| M/T 法 | 两者结合 | 全速域 |

**用在哪些题**：所有车类（定速、定距、停车）、平衡车（速度环）、云台（可选）。

**最小验证代码**：

```c
/* 定时器编码器模式，10ms 读一次增量 */
int32_t delta = (int32_t)__HAL_TIM_GET_COUNTER(htim) - last;
last = (int32_t)__HAL_TIM_GET_COUNTER(htim);

float rpm = (float)delta / (PPR * 4.0f * GEAR)
          * (60000.0f / 10.0f);
```text

**验收**：手转轮子，正转读数为正、反转读数为负；固定占空比下 10 次读数波动小于 5%。

**坑**：只乘四倍频不乘减速比，或者反过来；低速时 10ms 只有 1~2 个脉冲，量化误差能到 50%。

## IMU（MPU6050 / ICM20602 / BMI088）

**是什么**：加速度计测比力，陀螺仪测角速度。单独用都不行：加速度计短期抖、长期准；陀螺短期准、长期漂。

**用在哪些题**：2013 倒立摆、2015 风力摆、平衡车、云台增稳、坡道测倾角。

**最小验证代码**：

```c
/* 互补滤波：alpha 越大越信陀螺 */
angle = 0.98f * (angle + gyro_dps * dt)
      + 0.02f * acc_angle;
```text

**验收**：静止 60 秒，角度漂移小于 1°；快速转动后回到原位，角度回零误差小于 2°。

**坑**：不做零偏校准；量程和换算系数不匹配；把 IMU 用热熔胶粘在会共振的支架上。

## 超声波 / 激光测距

**是什么**：测距离。超声波便宜但有盲区和多径，激光准但怕反光和大太阳。

**用在哪些题**：避障、定距停车、跟随（2022 C）、液位/高度。

```c
/* 超声波：发 10us 脉冲，测回波高电平宽度 */
uint32_t us = pulse_width_us();
float mm = us * 0.343f / 2.0f;   /* 声速 343m/s，往返除以 2 */
```text

**验收**：对固定挡板连续测 20 次，标准差小于 5mm（激光）或 20mm（超声波）。

## 红外 / 电磁循迹

**是什么**：红外看黑白对比，电磁看导线周围磁场。红外便宜、怕环境光；电磁抗光、需要赛道通电。

| 方式 | 输出 | 典型用法 |
| --- | --- | --- |
| 数字红外 | 0/1 | 加权求偏差 |
| 模拟灰度 | 0~4095 | 归一化后求偏差，更平滑 |
| 电磁（双电感） | 两路 ADC | 差比和 |

**用在哪些题**：2016 循迹、2019 巡线、2021 送药、2024 自动行驶。

**验收**：车压在线上任意位置，偏差符号正确、大小随偏移单调增加。

## 按键与限位

**是什么**：最便宜的安全装置。限位开关能在机械撞死之前切断输出。

**用在哪些题**：所有带云台/丝杆/伸缩机构的题。

```c
/* 限位优先于一切控制输出 */
if (limit_hit()) {
    motor_stop();
    state = ST_FAULT;
}
```text

**验收**：手动触发限位，输出在一个控制周期内归零。

## 传感器共性检查表

接任何一个新传感器，先过这五条：

- [ ] 供电电压和电平匹配（3.3V / 5V）
- [ ] 和主控共地
- [ ] 读数单位明确，换算系数写在代码注释里
- [ ] 静止时读数稳定，噪声有量化指标
- [ ] 物理方向与代码符号一致（用手转/推验证）
