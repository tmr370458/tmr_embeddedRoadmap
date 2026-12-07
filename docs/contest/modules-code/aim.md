---
title: 6. 瞄准与追踪
description: "二维云台的像素偏差到角度映射、开环标定表与闭环修正，含激光落点校准。"
type: module
tags: [云台, PID, 视觉]
---
# 6. 瞄准与追踪

## 可运行代码

### 6.1 带死区的二维 PID

```c
typedef struct {
    float kp, ki, kd;
    float integral, prev_meas;
    float int_limit, out_limit;
    float deadband;          /* 像素，目标进入此范围不再修正 */
} aim_pid_t;

float aim_calc(aim_pid_t *p, float target, float meas, float dt)
{
    float err = target - meas;
    if (fabsf(err) < p->deadband) {
        p->integral *= 0.95f;   /* 死区内缓慢释放积分，防抖 */
        return 0.0f;
    }

    p->integral += err * dt;
    if (p->integral >  p->int_limit) p->integral =  p->int_limit;
    if (p->integral < -p->int_limit) p->integral = -p->int_limit;

    /* 微分用测量值，目标切换时不会产生尖峰 */
    float d = (meas - p->prev_meas) / dt;
    p->prev_meas = meas;

    float out = p->kp * err + p->ki * p->integral - p->kd * d;
    if (out >  p->out_limit) out =  p->out_limit;
    if (out < -p->out_limit) out = -p->out_limit;
    return out;
}
```

### 6.2 增量式输出到舵机

```c
static aim_pid_t pid_pan, pid_tilt;
static float g_pan_deg, g_tilt_deg;

void aim_track(int16_t tgt_x, int16_t tgt_y,
               int16_t spot_x, int16_t spot_y, float dt)
{
    /* 增量：每周期在当前角度上叠加修正量 */
    float dpan  = aim_calc(&pid_pan,  tgt_x, spot_x, dt);
    float dtilt = aim_calc(&pid_tilt, tgt_y, spot_y, dt);

    g_pan_deg  = clampf(g_pan_deg  + dpan,  PAN_MIN,  PAN_MAX);
    g_tilt_deg = clampf(g_tilt_deg + dtilt, TILT_MIN, TILT_MAX);
    gimbal_move_to(&g_gimbal, g_pan_deg, g_tilt_deg, dt);
}
```

### 6.3 开环标定表（先拿基本分）

```c
/* 5x5 网格：像素坐标 → 舵机角度，双线性插值 */
typedef struct { int16_t pan, tilt; } ang_t;
static ang_t table[5][5];

ang_t aim_lookup(float px, float py, float W, float H)
{
    float gx = px / W * 4.0f;
    float gy = py / H * 4.0f;

    int x0 = (int)gx, y0 = (int)gy;
    if (x0 > 3) x0 = 3;
    if (y0 > 3) y0 = 3;

    float fx = gx - x0, fy = gy - y0;
    ang_t a = table[y0][x0],     b = table[y0][x0 + 1];
    ang_t c = table[y0 + 1][x0], d = table[y0 + 1][x0 + 1];

    ang_t o;
    o.pan  = (int16_t)((a.pan  * (1 - fx) + b.pan  * fx) * (1 - fy)
                     + (c.pan  * (1 - fx) + d.pan  * fx) * fy);
    o.tilt = (int16_t)((a.tilt * (1 - fx) + b.tilt * fx) * (1 - fy)
                     + (c.tilt * (1 - fx) + d.tilt * fx) * fy);
    return o;
}
```

### 6.4 双红点关联

```c
/* 画面里有两束红光，用上一帧位置判断哪个是自己的 */
int aim_pick_mine(const point_t *pts, int n, point_t prev_mine)
{
    int best = 0;
    float best_d = 1e9f;

    for (int i = 0; i < n; i++) {
        float dx = pts[i].x - prev_mine.x;
        float dy = pts[i].y - prev_mine.y;
        float d  = dx * dx + dy * dy;
        if (d < best_d) { best_d = d; best = i; }
    }
    return best;
}
```

## 逐行解释

- 死区是**抖动的主要解药**：光点本来就有 1~2 像素跳动，不设死区 PID 会一直来回修正
- 死区内让积分缓慢衰减，而不是清零，避免目标移动时响应迟滞
- 微分项对测量值求导：目标坐标突变时不会产生“微分冲击”
- 输出限幅按**每周期最大角度增量**给，例如 1.5°，对应 150°/s
- `gimbal_move_to` 里还有一层限速，两层限幅保一道保险
- 标定表按像素网格插值，比线性映射能吸收镜头畸变和安装倾斜
- 关联法用平方距离省一次开方，**n 只有 2 时开销可忽略**

## 参数怎么调

1. 先做 6.3 的标定表。**只做开环就能拿到基本分**，别一上来就闭环
2. 符号验证：手动把目标向右移，看 pan 是否向右转。反了就是正反馈，一定要先改
3. `kp`：从 0.5 起（单位：度/像素），能跟上慢速目标即可
4. `deadband`：从 2 像素起，肉眼看到抖动就加，加到不抖为止
5. `out_limit`：1.0~2.0 度/周期；太小追不上，太大超调
6. `ki`：只在有恒定偏差（比如安装偏角）时加，通常 0.05 以下

## 最小验证方法

1. 静态 5×5 打点，中心区误差 < 5 像素、边缘 < 10 像素
2. 目标以 10cm/s 横移，云台跟得上且不振荡
3. 车原地转 90°，光斑不甩出靶面
4. 遮挡摄像头 200ms，云台停住而不是继续追
5. 连续 10 个点，平均稳定时间 < 0.5s

## 常见错误与排查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 云台直接甩到限位 | 符号反了，正反馈 | 交换增量符号，先开环验证 |
| 静止时高频抖 | 死区太小 / 无滤波 | 加死区，坐标做 3 点平均 |
| 追不上快速目标 | 输出限幅小 / 帧率低 | 提高限幅，缩 ROI 提帧率 |
| 目标停下后慢慢漂 | 积分饱和 | 减小 `int_limit` |
| 目标交叉后跟丢 | 关联法失效 | 加形状/亮度特征，或预测下一帧位置 |
| 光点被目标淹没 | 两个红点重叠 | 降低自身亮度，或改用不同波长滤光片 |
| 重启后角度乱 | 没回中 / 没记录零点 | 上电 `gimbal_center()` 并清零积分 |
| 追到边缘后不回来 | 角度限幅后积分仍在累加 | 限幅时冻结积分（抗饱和） |

::: tip 先开环，再闭环
2019 电磁炮、2023 追踪的共同点：**开环标定做得好，基本分就稳了**。闭环保的是“发挥分”，不要拿基本分去赌 PID。
:::

## 在真题里怎么用

模块页只保证「代码能跑、参数能调」。真实题目里还要处理标定、机械误差和多模块耦合，看这几页补上那部分：

- [2019](../cases/2019) — 电磁炮的开环标定 + 闭环修正
- [2023](../cases/2023) — 激光落点闭环
- [2025](../cases/2025) — 行进中打靶与画圆
