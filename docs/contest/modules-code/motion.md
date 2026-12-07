---
title: 8. 运动规划
description: "状态机驱动的直线、圆弧、航点切换与任务调度，含减速距离和到位阈值整定。"
type: module
tags: [状态机, 路径规划]
---
# 8. 运动规划

## 可运行代码

### 8.1 非阻塞任务调度

```c
typedef struct {
    uint32_t period_ms;
    uint32_t last_ms;
    void   (*fn)(void);
} task_t;

static task_t g_tasks[] = {
    {  5, 0, task_control },     /* 200Hz：PID、姿态 */
    { 10, 0, task_encoder },     /* 100Hz：测速 */
    { 20, 0, task_output },      /* 50Hz：电机、舵机 */
    {100, 0, task_ui },          /* 10Hz：OLED、上报 */
};

void scheduler_run(void)
{
    uint32_t now = HAL_GetTick();

    for (int i = 0; i < (int)(sizeof(g_tasks) / sizeof(g_tasks[0])); i++) {
        /* 无符号减法，tick 溢出也正确 */
        if (now - g_tasks[i].last_ms >= g_tasks[i].period_ms) {
            g_tasks[i].last_ms = now;
            g_tasks[i].fn();
        }
    }
}
```

### 8.2 状态机骨架

```c
typedef enum {
    ST_IDLE, ST_GO_STRAIGHT, ST_TURN, ST_ARRIVE, ST_ERROR
} state_t;

typedef struct {
    state_t  state;
    uint32_t enter_ms;
    float    target_mm;
    uint8_t  waypoint;
} mission_t;

static void enter_state(mission_t *m, state_t s)
{
    m->state = s;
    m->enter_ms = HAL_GetTick();
}

void mission_step(mission_t *m)
{
    uint32_t elapsed = HAL_GetTick() - m->enter_ms;
    float    dist    = chassis_distance_mm();

    switch (m->state) {
    case ST_IDLE:
        if (mission_start_requested()) enter_state(m, ST_GO_STRAIGHT);
        break;

    case ST_GO_STRAIGHT:
        line_follow(CRUISE_SPEED);
        if (dist >= m->target_mm - DECEL_MM) {
            enter_state(m, ST_TURN);
        }
        break;

    case ST_TURN:
        turn_by_angle(90.0f);
        if (turn_done() || elapsed > 3000) {
            m->waypoint++;
            enter_state(m, ST_GO_STRAIGHT);
        }
        break;

    case ST_ARRIVE:
        motor_stop_hold();
        break;

    case ST_ERROR:
        motor_stop_hold();
        if (error_recovered()) enter_state(m, ST_IDLE);
        break;
    }
}
```

### 8.3 直线与圆弧

```c
/* 两轮差速的运动学：v 线速度，w 角速度（rad/s） */
void move_straight(float v_mmps)
{
    int16_t cmd = mmps_to_cmd(v_mmps);
    chassis_drive(&g_ml, &g_mr, cmd, 0);
}

void move_arc(float v_mmps, float radius_mm)
{
    const float WHEEL_BASE_MM = 150.0f;

    /* w = v / R */
    float v_l = v_mmps * (1.0f - WHEEL_BASE_MM / (2.0f * radius_mm));
    float v_r = v_mmps * (1.0f + WHEEL_BASE_MM / (2.0f * radius_mm));

    chassis_drive(&g_ml, &g_mr,
                  mmps_to_cmd(v_l), mmps_to_cmd(v_r));
}
```

## 逐行解释

- 任务表把周期和函数绑在一起，改周期只改表，不动逻辑
- `now - last >= period` 用无符号减法，`HAL_GetTick()` 溢出也不出错
- 一个任务超时会在同一轮被追上，但不会补跑多次，避免雪崩
- 状态机每个状态只做“该做的事 + 判断转移”，不要在状态里写长循环
- `enter_ms` 在每个状态入口刷新，每个状态都能算自己待了多久
- 转移条件里带超时（`elapsed > 3000`），是防卡死在转弯的兜底
- 圆弧用两轮线速度差实现，不用打角，对差速底盘最通用
- `WHEEL_BASE_MM` 必须实测（左右轮中心距），写错会导致圆弧半径不准

## 参数怎么调

1. `DECEL_MM`：提前减速距离，按“当前速度 × 0.5 秒”估，实测再调
2. 到位阈值：位置误差 5~10mm 即可，太小会反复微调
3. 状态超时：直线段按“距离 / 最低速度 × 2”设
4. 转弯角度：用 IMU 或编码器闭环，不要用延时开环转弯
5. 圆弧半径：先在纸上量，跑一圈后用卷尺量实际半径反推轮距

## 最小验证方法

1. 走 1000×600mm 矩形，回起点误差 < 40mm
2. 每个状态人为卡住，超时都能退出
3. 连续 3 次完整流程，成功率 ≥ 2/3
4. 记录状态切换日志，时间戳连续无跳变
5. 电池电压下降 10%，轨迹偏差不明显变大

## 常见错误与排查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 程序卡在某一步不动 | 状态无超时、条件永不满足 | 每个状态加超时 |
| 到位后反复前后蹭 | 到位阈值太小 | 放宽阈值 + 加死区 |
| 转弯角度总是差一点 | 开环延时转弯 | 改用 IMU/编码器闭环 |
| 圆弧半径偏大 | 轮距参数错 | 实测轮距，重新标定 |
| 多任务互相打断 | 任务里用了阻塞延时 | 全部改状态机 + 非阻塞 |
| 速度变化时丢线 | 没有速度前馈 | 转向量随速度缩放 |
| 走完一圈位置累积误差 | 纯里程推算 | 每个路口做绝对校正 |
| 电池电压低时路线变形 | 开环 PWM | 加速度闭环 |

::: tip 先画时序，再写代码
写状态机之前，先在纸上画“状态 → 事件 → 下一状态”的表。电赛现场改需求时，有这张表就能 10 分钟改完；没有表，改一处崩三处。
:::

## 在真题里怎么用

模块页只保证「代码能跑、参数能调」。真实题目里还要处理标定、机械误差和多模块耦合，看这几页补上那部分：

- [2017](../cases/2017) — 直线 / 折线 / 圆的航点切换
- [2021](../cases/2021) — 取药、送药、返程的状态编排
- [2024](../cases/2024) — 多圈任务的圈数计数
