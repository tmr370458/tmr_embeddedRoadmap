---
title: 决策层
description: "决策层做三件事：把误差变成控制量（PID）、把流程变成状态（状态机）、把目标变成路径（规划）。"
type: knowledge
tags: [决策, PID, 状态机]
---
# 决策层

决策层做三件事：**把误差变成控制量（PID）**、**把流程变成状态（状态机）**、**把目标变成路径（规划）**。

## 离散 PID

```c
typedef struct {
    float kp, ki, kd;
    float integral;
    float prev_meas;
    float out_max, int_max;
} pid_t;

float pid_calc(pid_t *p, float target, float meas, float dt)
{
    float err = target - meas;

    p->integral += err * dt;
    if (p->integral >  p->int_max) p->integral =  p->int_max;
    if (p->integral < -p->int_max) p->integral = -p->int_max;

    /* 微分用测量值，避免目标突变时产生冲击 */
    float d = (meas - p->prev_meas) / dt;
    p->prev_meas = meas;

    float out = p->kp * err + p->ki * p->integral - p->kd * d;
    if (out >  p->out_max) out =  p->out_max;
    if (out < -p->out_max) out = -p->out_max;
    return out;
}
```text

三个工程细节：

- **积分限幅**：防止饱和后长时间回不来
- **微分用测量值**：`d(meas)/dt` 而不是 `d(err)/dt`
- **`dt` 必须真实**：用定时器算，估计值会让 `ki/kd` 全错

## 串级 PID：为什么必须两层

```text
目标速度 ──► 速度环 ──► 目标倾角 ──► 直立环 ──► PWM
              ▲                        ▲
           编码器                     IMU
```text

外环慢、管稳态；内环快、管抗扰。**两个环的时间尺度至少差 3 倍**，否则会互相打架。

调参顺序固定：

1. 内环单独稳定（车能站住 / 速度能跟住）
2. 加外环，先 P 后 I
3. 最后加转向环或位置环

反过来调必然发散。

## 参数整定

**临界比例度法**（最快）：

1. 只开 P，加到等幅振荡，记 `Ku` 和周期 `Tu`
2. 查表：

| 控制器 | Kp | Ti | Td |
| --- | --- | --- | --- |
| P | 0.5·Ku | — | — |
| PI | 0.45·Ku | 0.83·Tu | — |
| PID | 0.6·Ku | 0.5·Tu | 0.125·Tu |

**手动法**（现场更常用）：

1. P 加到轻微超调
2. I 从 0 加，消稳态误差
3. D 最后加，压超调、抑振荡

## 状态机

电赛流程是离散的：等启动 → 循迹 → 路口 → 转向 → 执行 → 返回。用 `if` 堆会越改越乱。

```c
typedef enum {
    S_IDLE, S_RUN, S_CROSS, S_TURN, S_ACTION, S_BACK, S_DONE, S_ERROR
} state_t;

typedef struct { state_t state; uint32_t enter_ms; } fsm_t;

static void fsm_enter(fsm_t *f, state_t s)
{
    f->state = s;
    f->enter_ms = HAL_GetTick();
}

void fsm_step(fsm_t *f, const event_t *ev)
{
    uint32_t elapsed = HAL_GetTick() - f->enter_ms;

    switch (f->state) {
    case S_IDLE:
        if (ev->start) fsm_enter(f, S_RUN);
        break;
    case S_RUN:
        if (ev->cross) fsm_enter(f, S_CROSS);
        if (ev->lost)  fsm_enter(f, S_ERROR);
        break;
    case S_CROSS:
        if (elapsed > 300) fsm_enter(f, S_TURN);     /* 超时也走 */
        break;
    case S_TURN:
        if (ev->turn_done || elapsed > 2000) fsm_enter(f, S_RUN);
        break;
    case S_ERROR:
        if (ev->recovered) fsm_enter(f, S_RUN);
        break;
    default:
        break;
    }
}
```text

**每个状态都要有超时退出**。没有超时的状态机，传感器一卡就永远停在那里。

状态要可观测：OLED 显示状态名，或 LED 用不同闪烁频率。现场一眼看出卡在哪。

## 坐标换算

三类换算，全部要写注释和单位：

| 换算 | 公式 | 易错点 |
| --- | --- | --- |
| 像素 → 毫米 | `mm = (px - cx0) * mm_per_px` | 距离变化后系数失效 |
| 编码器 → 距离 | `mm = count * πD / (PPR*4*gear)` | 轮胎磨损、打滑 |
| 目标 → 云台角 | 查表 + 插值 | 符号、镜头畸变 |

## 路径规划

控制类不需要复杂规划，够用的只有三种：

```c
/* 1. 直线：保持航向，走到目标距离 */
/* 2. 圆弧：左右轮速差 v*(1 ± B/(2R)) */
/* 3. 航点：到点切换下一个目标，带减速距离 */
```text

到位判据用「距离 + 角度」双条件，**不要只看距离**，否则车会斜着停在点上。

## 任务调度

```c
if (now - last >= period) { last = now; task(); }
```text

无符号减法处理溢出；每个任务执行时间必须远小于周期；**禁止在任务里 `HAL_Delay`**。

## 决策层自检

- [ ] 能画出目标值、测量值、输出值三者的数据流
- [ ] 能说出每个环的采样频率和限幅
- [ ] 状态机的每个状态都有超时
- [ ] 所有坐标换算都有单位和标定方法
- [ ] 断掉任一传感器，系统进入安全状态而不是乱跑
