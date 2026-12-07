---
title: 4. 循迹
description: "红外与灰度循迹、偏差归一化、循迹 PID、弯道降速和丢线恢复。"
type: module
tags: [循迹, 灰度, 电磁]
---
# 4. 循迹

## 可运行代码

### 4.1 红外/灰度：加权求偏差

```c
/* 8 路灰度，1 = 黑线。权重左右对称，中间为 0 */
#define LINE_N 8
static const float W[LINE_N] = {-7, -5, -3, -1, 1, 3, 5, 7};

typedef struct {
    float error;       /* -7 ~ +7，负为偏左 */
    bool  lost;        /* 全白：丢线 */
    bool  cross;       /* 全黑：横线 / 路口 */
} line_t;

line_t line_scan(const uint8_t s[LINE_N])
{
    line_t r = {0};
    float sum = 0;
    int   cnt = 0, black = 0;

    for (int i = 0; i < LINE_N; i++) {
        if (s[i]) { sum += W[i]; cnt++; black++; }
    }

    if (black == 0)            r.lost  = true;
    else if (black == LINE_N)  r.cross = true;
    else                       r.error = sum / (float)cnt;

    return r;
}
```

### 4.2 电磁循迹：差比和

```c
/* 两个水平电感，左右对称安装；ADC 已做多次平均 */
float emag_error(uint16_t left, uint16_t right)
{
    float l = (float)left;
    float r = (float)right;

    /* 差比和：分子看偏向，分母做归一化 */
    float den = l + r;
    if (den < 50.0f) return 0.0f;     /* 太弱，视为无线 */

    return (l - r) / den;             /* -1 ~ +1 */
}
```

### 4.3 循迹控制

```c
typedef struct {
    float kp, kd;
    float last_err;
    int16_t base_speed;    /* 千分比 */
    int16_t last_dir;      /* 丢线时的记忆方向 */
} line_ctrl_t;

int16_t line_control(line_ctrl_t *c, line_t info, float dt)
{
    if (info.lost) {
        /* 不归零！沿最后一次偏离方向慢速找线 */
        return (int16_t)(c->last_dir * -250);
    }
    if (info.cross) {
        return 0;    /* 交给上层状态机决定直行还是转弯 */
    }

    float d = (info.error - c->last_err) / dt;
    c->last_err = info.error;

    float w = c->kp * info.error + c->kd * d;
    if (w >  300.0f) w =  300.0f;
    if (w < -300.0f) w = -300.0f;

    c->last_dir = (info.error > 0) ? 1 : -1;
    return (int16_t)w;    /* 直接作为差速角速度 */
}
```

## 逐行解释

- 权重左右对称、中间为 0，**偏差天然带符号**，正负直接对应左右
- `sum / cnt` 而不是 `sum`：线压着几路，偏差就被几路平均，**换赛道宽度不用改参数**
- 全黑判定为路口，单元测试里可以喂 `0xFF` 验证
- 电磁用差比和而不是简单相减，**电感高度、电源波动的影响被分母抵消**
- 丢线时返回固定转向而不是 0：车知道线在左边，就继续向左找
- `last_dir` 用最后一次有效偏差，不要用 `last_err`（可能已经归零）
- PD 的 D 项抑制“画龙”，但**采样周期必须稳定**，否则 D 项噪声极大

## 参数怎么调

1. `base_speed`：先 300 跑顺，再逐步加到过弯不丢线为止
2. `kp`：从 40 起，能跟住直线即可；弯道跟不上就加，出现左右摆就减
3. `kd`：`kp` 定住后从 0 加到摆动消失，通常 `kd ≈ kp * 0.1~0.3`
4. 丢线转向量 250：太大冲出去，太小找不回来，实测 150~300
5. 电磁的 `den` 门限 50：用示波器/串口看实际值后调整，不同赛道差别很大

## 最小验证方法

1. 把车压在线的左/中/右三个位置，偏差符号正确、绝对值递增
2. 用白纸遮住传感器，1 个周期内进入丢线处理
3. 全黑横线前驶过，路口标志只触发一次
4. 直道 2m，左右摆幅 < 10mm
5. 连续跑 3 圈，不丢线、不停车

## 常见错误与排查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 直道左右画龙 | `kd` 过大或采样抖动 | 降低 `kd`，固定采样周期 |
| 弯道直接冲出去 | 速度太快 / 前瞻不足 | 降速，或把传感器前移 |
| 十字路口误判丢线 | 全黑被当成丢线 | 分开判定 `lost` 与 `cross` |
| 黑线识别忽有忽无 | 环境光干扰 / 高度不对 | 加遮光罩，传感器离地 5~10mm |
| 电磁车在赛道边缘抖 | 差比和分母过小 | 提高门限，或加低通 |
| 一圈下来偏移累积 | 只用 P 没有 D | 加 D，或做偏置自学习 |
| 丢线后原地打转 | 丢线输出 0 | 改记忆方向慢速找线 |
| 电池电压下降后参数全变 | 速度开环 | 上编码器速度闭环 |

::: tip 先跑“慢而准”
循迹的分几乎都在**不丢线、不停车、路线正确**上。跑到 400 但每个弯都擦边，不如 250 稳定跑完。**先调准，再提速**。
:::

## 在真题里怎么用

模块页只保证「代码能跑、参数能调」。真实题目里还要处理标定、机械误差和多模块耦合，看这几页补上那部分：

- [2016](../cases/2016) — 七路灰度的加权偏差与丢线恢复，模块页的原型
- [2021](../cases/2021) — 走廊长距离循迹与路口计数
- [2024](../cases/2024) — 视觉循迹替代灰度阵列，偏差逻辑不变
- [2025](../cases/2025) — 巡迹段与瞄准段的切换时机
