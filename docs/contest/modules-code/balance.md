---
title: 7. 平衡控制
description: "倒立摆与平衡车的直立环、速度环、串级整定和起立流程，先定极性再调参。"
type: module
tags: [平衡, 串级PID]
---
# 7. 平衡控制

## 可运行代码

### 7.1 直立环（PD）

```c
typedef struct {
    float kp, kd;
    float out_limit;
} upright_t;

/* 角度环：输出电机 PWM。
   angle: 车身相对竖直的倾角，向前为正 */
int16_t upright_calc(upright_t *u, float angle, float gyro_dps)
{
    /* 用陀螺直接做微分，比角度差分干净得多 */
    float out = u->kp * angle + u->kd * gyro_dps;

    if (out >  u->out_limit) out =  u->out_limit;
    if (out < -u->out_limit) out = -u->out_limit;
    return (int16_t)out;
}
```

### 7.2 速度环 + 串级

```c
typedef struct {
    float kp, ki;
    float integral;
    float out_limit;      /* 输出的是"角度偏置"，不是 PWM */
} speed_t;

/* 速度环输出倾角补偿量：车慢了就往前倾，车快了就往后仰 */
float speed_calc(speed_t *s, float target_mmps, float meas_mmps, float dt)
{
    float err = target_mmps - meas_mmps;

    s->integral += err * dt;
    if (s->integral >  s->out_limit) s->integral =  s->out_limit;
    if (s->integral < -s->out_limit) s->integral = -s->out_limit;

    return s->kp * err + s->ki * s->integral;
}

void balance_step(float angle, float gyro_dps,
                  float speed_mmps, float target_mmps, float dt)
{
    /* 外环：速度误差 → 目标倾角偏移 */
    float angle_bias = speed_calc(&g_speed, target_mmps, speed_mmps, dt);

    /* 内环：目标倾角 - 实测倾角 → PWM */
    float out = upright_calc(&g_upright, angle - angle_bias, gyro_dps);

    motor_set(&g_motor_l, (int16_t)out);
    motor_set(&g_motor_r, (int16_t)out);
}
```

### 7.3 起立与保护

```c
typedef enum { BAL_IDLE, BAL_ARMING, BAL_RUN, BAL_FALL } bal_state_t;

void balance_task(float angle, float gyro, float speed, float dt)
{
    static bal_state_t st = BAL_IDLE;

    switch (st) {
    case BAL_IDLE:
        motor_set(&g_motor_l, 0);
        motor_set(&g_motor_r, 0);
        if (fabsf(angle) < 5.0f) st = BAL_ARMING;
        break;

    case BAL_ARMING:
        /* 扶正阶段清零积分，避免起立瞬间被旧积分带跑 */
        g_speed.integral = 0;
        g_pid_angle = angle;      /* 记录当前姿态作为"零点" */
        st = BAL_RUN;
        break;

    case BAL_RUN:
        if (fabsf(angle) > 45.0f) { st = BAL_FALL; break; }
        balance_step(angle, gyro, speed, 0.0f, dt);
        break;

    case BAL_FALL:
        motor_set(&g_motor_l, 0);
        motor_set(&g_motor_r, 0);
        if (fabsf(angle) < 8.0f) st = BAL_ARMING;
        break;
    }
}
```

## 逐行解释

- 直立环的 D 项直接吃陀螺读数，**陀螺本身就是角速度，不需要再差分**
- `kp * angle` 的符号决定“往哪边倒就往哪边走”，符号反了会瞬间加速倒地
- 速度环输出的是**角度偏置**而不是 PWM，这是串级的关键：速度环“骗”直立环往前倾
- 速度环积分限幅就是最大允许倾角，例如 8°；不限幅会在堵转时越积越大
- `BAL_ARMING` 清零积分并记录零点，是**扶起来那一下不窜车**的原因
- 倒下立即关输出，避免电机在地上空转烧驱动
- 状态机里用 `fabsf(angle) > 45` 判倒地，阈值按车身结构调

## 参数怎么调

1. **先定极性**：手扶车向前倾，轮子应向前加速；反了先改线或改符号
2. 直立 `kp`：从小往大加，直到车能“抖着站住”，此时 `kd = 0`
3. 直立 `kd`：加到抖动消失。`kd` 太大会高频啸叫，太小会低频晃
4. 机械中值：车能静止的角度往往不是 0°，把该角度记为 `angle_zero`，所有角度先减去它
5. 速度环 `kp`：给 0.5 左右，车应该缓慢回到起点而不是猛冲
6. 速度环 `ki`：消除稳态漂移，通常 `ki << kp`
7. 采样周期固定 5ms（200Hz），抖动时优先保证周期稳定

## 最小验证方法

1. 扶正后松手，静止站立 ≥ 5 秒
2. 轻推一下，2 秒内回到原位且不反向过冲
3. 给 20cm/s 速度指令，实际速度误差 < 10%
4. 电量从满电降到 7.0V，站立时间不明显变短
5. 倒地后自动切断输出，扶起能重新起立

## 常见错误与排查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 一上电就往一边冲 | 极性反 / 没减机械中值 | 手扶验证方向，标定零点 |
| 高频“嗡嗡”抖 | `kd` 太大或陀螺噪声 | 降 `kd`，陀螺加低通 |
| 低频左右晃 | `kp` 太小 | 加 `kp`，先不加 `ki` |
| 能站住但慢慢跑偏 | 速度环缺失 | 加速度环，先 P 后 I |
| 扶起来瞬间窜出去 | 积分残留 | ARMING 状态清零积分 |
| 电机发热但不走 | 输出饱和 + 堵转 | 降限幅，加堵转检测 |
| 电池电压下降后失稳 | 开环增益随电压变 | 用编码器做速度闭环 |
| 角度漂移导致越站越歪 | 没用加速度计修正 | 加互补滤波（见 IMU 页） |

::: warning 先做“能站 5 秒”
平衡题的评分从“静止站立时间”开始。**先让车在无扰动下站满 5 秒，再谈速度跟随和转向**。站不住的时候调速度环，只会把问题搅得更乱。
:::

## 在真题里怎么用

模块页只保证「代码能跑、参数能调」。真实题目里还要处理标定、机械误差和多模块耦合，看这几页补上那部分：

- [2015](../cases/2015) — 倒立摆与风力摆的环结构可以互借
