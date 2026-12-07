---
title: 2. 舵机与云台
description: "舵机脉宽与角度映射、双轴云台控制、限位保护与缓动，避免顶死和回差抖动。"
type: module
tags: [舵机, 云台]
---
# 2. 舵机与云台

## 可运行代码

### 2.1 单舵机角度映射

```c
/* 50Hz PWM：1 个周期 20ms，计数时钟 1MHz 时 ARR = 20000 - 1 */
typedef struct {
    TIM_HandleTypeDef *htim;
    uint32_t ch;
    uint16_t period_us;     /* 20000 */
    uint16_t min_us;        /* 实测 0° 对应脉宽，如 500 */
    uint16_t max_us;        /* 实测 180° 对应脉宽，如 2450 */
    float    min_deg, max_deg;   /* 机械可用范围，不是 0~180 */
} servo_t;

void servo_init(servo_t *s)
{
    HAL_TIM_PWM_Start(s->htim, s->ch);
}

/* 角度写死到机械范围内，超出的部分直接钳位 */
void servo_set_deg(servo_t *s, float deg)
{
    if (deg < s->min_deg) deg = s->min_deg;
    if (deg > s->max_deg) deg = s->max_deg;

    float ratio = (deg - 0.0f) / 180.0f;
    uint32_t us = (uint32_t)(s->min_us + (s->max_us - s->min_us) * ratio);
    __HAL_TIM_SET_COMPARE(s->htim, s->ch, us);
}
```

### 2.2 双轴云台 + 缓动

```c
typedef struct {
    servo_t pan, tilt;
    float   pan_deg, tilt_deg;      /* 当前实际角度 */
    float   max_speed_dps;          /* 度/秒，防甩头 */
} gimbal_t;

void gimbal_move_to(gimbal_t *g, float pan, float tilt, float dt)
{
    float step = g->max_speed_dps * dt;

    /* 每次只走一小步，避免目标跳变时舵机猛甩、电流冲击 */
    if (pan  > g->pan_deg  + step) pan  = g->pan_deg  + step;
    if (pan  < g->pan_deg  - step) pan  = g->pan_deg  - step;
    if (tilt > g->tilt_deg + step) tilt = g->tilt_deg + step;
    if (tilt < g->tilt_deg - step) tilt = g->tilt_deg - step;

    g->pan_deg  = pan;
    g->tilt_deg = tilt;
    servo_set_deg(&g->pan,  pan);
    servo_set_deg(&g->tilt, tilt);
}

void gimbal_center(gimbal_t *g)
{
    g->pan_deg  = (g->pan.min_deg  + g->pan.max_deg)  * 0.5f;
    g->tilt_deg = (g->tilt.min_deg + g->tilt.max_deg) * 0.5f;
    servo_set_deg(&g->pan,  g->pan_deg);
    servo_set_deg(&g->tilt, g->tilt_deg);
}
```

## 逐行解释

- `min_us` / `max_us` 是**实测值**。同一型号不同批次能差 100us，照抄 500/2500 会出现“某个角度顶死”
- `min_deg` / `max_deg` 是**机械允许范围**，通常比 0~180 窄，例如 15~165
- 用 `ratio` 按 0~180 归一化，再用实测脉宽线性插值，换舵机只改四个参数
- `gimbal_move_to` 的限速是**按时间积分**的，周期变化时速度仍然一致
- `gimbal_center` 上电先回中，方便你确认装配方向，也避免开机就顶到限位

## 参数怎么调

1. 先给固定 1500us，看舵机是否在中位；不在就微调，把它当 90°
2. 从 1500us 每次减 20us，直到舵机开始顶死或发出异响，回退 40us 记为 `min_us`
3. 同法向上找到 `max_us`，两侧各留 2°~3° 余量写进 `min_deg/max_deg`
4. `max_speed_dps`：追踪类取 120~240；需要快速响应的瞄准取 300~400。太大等于没限速
5. 云台两轴解耦：先单独调 pan，确认 tilt 不动；再调 tilt

## 最小验证方法

1. 上电回中，指针指向中位标记，误差 < 2°
2. 30° → 150° → 30° 各 3 次，回差 < 2°
3. 全行程扫描 10 秒，无异响、无卡顿
4. 静止 1 分钟，舵机外壳不烫（< 45℃）
5. 断电后云台保持不下垂

## 常见错误与排查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 舵机完全不动 | 频率不是 50Hz / 脉宽超范围 | 量 PWM 周期，确认 20ms |
| 舵机抖动、发热 | 供电不足或没共地 | 舵机独立 5V 供电，主控与电源共地 |
| 角度越大越偏 | 用了理论 500~2500 而非实测 | 重新标定 `min_us/max_us` |
| 上电瞬间猛甩 | 初始 CCR 为 0 | 初始化时先写中位脉宽再启动 PWM |
| 云台运行中丢步/打齿 | 限速太大或机械干涉 | 降 `max_speed_dps`，检查行程 |
| 两轴互相影响 | 重心偏，pan 带动 tilt 下垂 | 配重，或 tilt 加前馈补偿 |
| MCU 偶发复位 | 舵机电流倒灌 | 单独电源 + 大电容，必要时加隔离 |

::: warning 别用主控 5V 带舵机
SG90 堵转电流能到 700mA，MG996R 超过 2A。从开发板 5V 取电，轻则 ADC 乱跳，重则 MCU 复位。**电赛现场因为这一条丢分的队伍非常多**。
:::

## 在真题里怎么用

模块页只保证「代码能跑、参数能调」。真实题目里还要处理标定、机械误差和多模块耦合，看这几页补上那部分：

- [2017](../cases/2017) — 两轴平板调平的机械回差
- [2023](../cases/2023) — 二维云台的角度映射
- [2025](../cases/2025) — 高速跟随下的加速度限制
