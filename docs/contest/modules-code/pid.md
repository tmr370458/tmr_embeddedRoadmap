---
title: 10. PID 专题
type: module
tags: [PID, 整定]
---
# 10. PID 专题

单独成篇，因为**控制类 80% 的分数最终都落在 PID 上**。这一页讲四件事：用哪种形式、怎么防饱和、怎么整定、怎么验证。

## 位置式与增量式

### 位置式

```c
typedef struct {
    float kp, ki, kd;
    float integral;
    float prev_meas;
    float out_max, int_max;
} pid_pos_t;

float pid_pos_calc(pid_pos_t *p, float target, float meas, float dt)
{
    float err = target - meas;

    p->integral += err * dt;
    if (p->integral >  p->int_max) p->integral =  p->int_max;
    if (p->integral < -p->int_max) p->integral = -p->int_max;

    float d = (meas - p->prev_meas) / dt;
    p->prev_meas = meas;

    float out = p->kp * err + p->ki * p->integral - p->kd * d;
    if (out >  p->out_max) out =  p->out_max;
    if (out < -p->out_max) out = -p->out_max;
    return out;
}
```

**适合**：速度环、位置环、舵机角度环，输出直接是 PWM/角度。

### 增量式

```c
typedef struct {
    float kp, ki, kd;
    float err1, err2;
} pid_inc_t;

/* 返回"本次应该增加多少"，调用方自己累加 */
float pid_inc_calc(pid_inc_t *p, float target, float meas)
{
    float err0 = target - meas;

    float delta = p->kp * (err0 - p->err1)
                + p->ki * err0
                + p->kd * (err0 - 2.0f * p->err1 + p->err2);

    p->err2 = p->err1;
    p->err1 = err0;
    return delta;
}

/* 使用：输出本身要限幅 */
g_angle += pid_inc_calc(&pid, target, meas);
g_angle = clampf(g_angle, MIN_ANGLE, MAX_ANGLE);
```

**适合**：舵机云台、步进位置、需要"无扰切换"的场合。**增量式天然没有积分饱和**，但输出累加器要限幅。

| 对比 | 位置式 | 增量式 |
| --- | --- | --- |
| 输出 | 绝对控制量 | 控制量增量 |
| 积分饱和 | 需要专门处理 | 不存在 |
| 切换/重启 | 可能突跳 | 平滑 |
| 稳态误差 | 靠 I 消除 | 靠 I 消除 |
| 常见用途 | 速度、电流 | 舵机、步进 |

## 三个必须做的工程处理

### 1. 微分先行（避免设定值冲击）

```c
/* 微分只对测量值求导，不对误差求导 */
float d = (meas - p->prev_meas) / dt;
```

目标阶跃时，`d(err)/dt` 会出现一个巨大的尖峰，直接把输出打到限幅。**微分先行**是标配。

### 2. 抗积分饱和

```c
/* 输出已经饱和，且误差还在往同方向推 → 停止积分 */
if (!(out >= out_max && err > 0) && !(out <= -out_max && err < 0)) {
    p->integral += err * dt;
}
```

更简单的做法是积分限幅（`int_max`），但**限幅挡不住"退出饱和要很久"**。条件积分 + 限幅一起用最稳。

### 3. 积分分离

```c
/* 误差很大时不积分，避免起步阶段积分爆掉 */
if (fabsf(err) < INT_SEPARATE_TH)
    p->integral += err * dt;
```

适合大范围位置控制（云台从一端扫到另一端）。阈值取"误差的 20%~30%"。

## 串级整定顺序

```text
1. 内环单独闭环：给阶跃，调到超调 < 10%
2. 固定内环参数，外环从 P 开始
3. 外环加 I，消稳态误差
4. 两环都稳定后，再考虑前馈
```

频率关系：

```text
内环频率 ≥ 5 × 外环频率
控制周期 ≥ 10 × 传感器延迟
```

不满足就先降外环频率，别硬调参数。

## 参数记录表

| 日期 | 环 | Kp | Ki | Kd | 阶跃响应 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| 7/12 | 速度 | 8 | 0.5 | 0 | 超调 12%，2 次收敛 | 可用 |
| 7/12 | 速度 | 12 | 0.5 | 0 | 持续振荡 | Kp 过大 |
| 7/13 | 位置 | 0.8 | 0.02 | 0.05 | 1000mm 停 1004mm | 达标 |

**没有记录的参数等于没调过。** 现场换电池、换场地后，你需要知道"上次能跑"的那组值。

## 最小验证方法

给一个阶跃目标，用上位机同时记录 `target / actual / output`：

| 指标 | 合格线 | 不合格说明 |
| --- | --- | --- |
| 上升时间 | < 0.3s（速度环） | 增益不足或采样太慢 |
| 超调 | < 10% | Kp 大或 Kd 不足 |
| 稳态误差 | < 1% | 缺 I 或 I 太小 |
| 恢复时间 | 扰动后 < 0.5s | 带宽不够 |
| 输出饱和 | 不长期贴限幅 | 限幅小或机械阻力大 |

**判定通过的标准**：连续 5 次阶跃，5 次都在上表范围内。一次不算。

## 常见错误与排查

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 一上电就满输出 | 符号反了 | 先开环验证方向 |
| 稳态误差消不掉 | 没加 I / 积分被限死 | 检查 `ki` 和 `int_max` |
| 超调后长时间回不来 | 积分饱和 | 条件积分 + 积分分离 |
| 高频抖动 | 微分放大噪声 | 微分先行 + 测量低通 |
| 目标一变就冲击 | 对误差微分 | 改成对测量值微分 |
| 串级后整体发散 | 内外环频率太近 | 外环降频或内环加速 |
| 换电池后参数失效 | 开环增益随电压变 | 加编码器闭环 |
| 每次调试结果不同 | 没有记录 / 采样不稳 | 固定周期 + 参数表 |

::: warning 先开环，再闭环
方向、死区、量程、符号，这四件事没验证就调 PID，等于在错误的坐标系里找最优解。
:::
