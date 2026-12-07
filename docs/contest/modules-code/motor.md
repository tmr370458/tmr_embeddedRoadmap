---
title: 1. 电机与底盘
description: "PWM 调速、编码器测速、速度与位置闭环、差速转向，附死区与轮胎直径标定。"
type: module
tags: [电机, 编码器, 差速]
---
# 1. 电机与底盘

<svg class="fig" viewBox="0 0 720 200" role="img" aria-label="电机控制链路">
  <defs>
    <marker id="motor-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0 L10 5 L0 10 z" fill="currentColor"/>
    </marker>
  </defs>
  <text x="0" y="14" font-size="13" class="muted">从“想让它走多快”到“轮子真的转多快”，中间隔着一整条链路</text>
  <rect x="16" y="46" width="112" height="58" rx="10" class="box"/>
  <text x="72" y="70" font-size="13" text-anchor="middle">速度指令</text>
  <text x="72" y="88" font-size="11" class="muted" text-anchor="middle">-1000 ~ +1000</text>
  <path d="M128 75 H130" class="wire"/>
  <circle cx="145" cy="75" r="13" class="box"/>
  <text x="140" y="81" font-size="13">−</text>
  <text x="145" y="52" font-size="10" class="muted" text-anchor="middle">误差</text>
  <path d="M158 75 H162" class="wire" marker-end="url(#motor-arrow)"/>
  <rect x="162" y="46" width="112" height="58" rx="10" class="box"/>
  <text x="218" y="70" font-size="13" text-anchor="middle">PID</text>
  <text x="218" y="88" font-size="11" class="muted" text-anchor="middle">输出占空比</text>
  <path d="M274 75 H306" class="wire" marker-end="url(#motor-arrow)"/>
  <rect x="308" y="46" width="112" height="58" rx="10" class="box"/>
  <text x="364" y="70" font-size="13" text-anchor="middle">驱动芯片</text>
  <text x="364" y="88" font-size="11" class="muted" text-anchor="middle">TB6612 / H 桥</text>
  <path d="M420 75 H452" class="wire" marker-end="url(#motor-arrow)"/>
  <rect x="454" y="46" width="112" height="58" rx="10" class="box"/>
  <text x="510" y="70" font-size="13" text-anchor="middle">直流电机</text>
  <text x="510" y="88" font-size="11" class="muted" text-anchor="middle">减速箱 30:1</text>
  <path d="M566 75 H598" class="wire" marker-end="url(#motor-arrow)"/>
  <rect x="600" y="46" width="104" height="58" rx="10" class="box"/>
  <text x="652" y="70" font-size="13" text-anchor="middle">编码器</text>
  <text x="652" y="88" font-size="11" class="muted" text-anchor="middle">AB 相 4 倍频</text>
  <path d="M652 104 V156 H145 V88" class="loop" marker-end="url(#motor-arrow)"/>
  <text x="432" y="174" font-size="11" class="muted" text-anchor="middle">测速反馈（10ms 一次）</text>
</svg>

<p class="fig-caption">图 1 · 任何一段没标定好，速度环都调不稳</p>

## 可运行代码

### 1.1 驱动层

```c
/* TB6612：PWMA/PWMB 调速，AIN1/AIN2、BIN1/BIN2 定方向，STBY 拉高使能 */
typedef struct {
    TIM_HandleTypeDef *htim;
    uint32_t ch;             /* PWM 通道 */
    GPIO_TypeDef *port;      /* 方向脚所在端口 */
    uint16_t in1, in2;       /* 方向脚 */
    uint16_t pwm_period;     /* ARR + 1 */
    int16_t  dead_zone;      /* 起转最小占空比，千分比 */
} motor_t;

void motor_init(motor_t *m)
{
    HAL_GPIO_WritePin(m->port, m->in1, GPIO_PIN_RESET);
    HAL_GPIO_WritePin(m->port, m->in2, GPIO_PIN_RESET);
    HAL_TIM_PWM_Start(m->htim, m->ch);
}

/* cmd: -1000 ~ +1000，负值反转 */
void motor_set(motor_t *m, int16_t cmd)
{
    int16_t mag = cmd;

    if (cmd > 0) {
        HAL_GPIO_WritePin(m->port, m->in1, GPIO_PIN_SET);
        HAL_GPIO_WritePin(m->port, m->in2, GPIO_PIN_RESET);
    } else if (cmd < 0) {
        HAL_GPIO_WritePin(m->port, m->in1, GPIO_PIN_RESET);
        HAL_GPIO_WritePin(m->port, m->in2, GPIO_PIN_SET);
        mag = -cmd;
    } else {
        HAL_GPIO_WritePin(m->port, m->in1, GPIO_PIN_RESET);
        HAL_GPIO_WritePin(m->port, m->in2, GPIO_PIN_RESET);
    }

    /* 死区补偿：太小的占空比电机不转，但差值仍需保留 */
    if (mag > 0 && mag < m->dead_zone) mag = m->dead_zone;
    if (mag > 1000) mag = 1000;

    __HAL_TIM_SET_COMPARE(m->htim, m->ch,
                          (uint32_t)mag * m->pwm_period / 1000u);
}

/* 差速：v 为线速度(千分比)，w 为角速度(千分比) */
void chassis_drive(motor_t *l, motor_t *r, int16_t v, int16_t w)
{
    motor_set(l, v - w);
    motor_set(r, v + w);
}
```

### 1.2 编码器测速

```c
/* 定时器编码器模式（TI1+TI2 四倍频），周期 10ms 读取增量 */
#define ENC_PPR        11      /* 编码器线数，查手册 */
#define GEAR_RATIO     30.0f   /* 减速比 */
#define SPEED_DT_MS    10

static int32_t enc_last;

float encoder_speed_rpm(TIM_HandleTypeDef *henc)
{
    int32_t now = (int32_t)__HAL_TIM_GET_COUNTER(henc);
    int32_t delta = now - enc_last;      /* int32 相减，自动处理回绕 */
    enc_last = now;

    float pulses_per_rev = (float)ENC_PPR * 4.0f * GEAR_RATIO;
    /* 每 10ms 的脉冲数 → 每分钟转数 */
    return (float)delta / pulses_per_rev * (60000.0f / SPEED_DT_MS);
}
```

### 1.3 速度闭环

```c
typedef struct {
    float kp, ki;
    float integral;
    float out_limit;      /* 1000 */
} spd_pid_t;

int16_t speed_loop(spd_pid_t *p, float target_rpm, float meas_rpm, float dt)
{
    float err = target_rpm - meas_rpm;

    p->integral += err * dt;
    if (p->integral >  3000.0f) p->integral =  3000.0f;
    if (p->integral < -3000.0f) p->integral = -3000.0f;

    float out = p->kp * err + p->ki * p->integral;
    if (out >  p->out_limit) out =  p->out_limit;
    if (out < -p->out_limit) out = -p->out_limit;
    return (int16_t)out;
}
```

## 逐行解释

- `mag` 先取绝对值再走方向判断，避免出现“负的 PWM”这种不存在的概念
- 停止时把两个方向脚都拉低，TB6612 进入短路制动，比悬空滑行稳定
- 死区补偿放在方向判断之后，反转时同样需要补偿，否则小角度修正不动
- `pwm_period` 用 `ARR + 1`，否则 100% 占空比差一个计数
- 编码器用 `int32_t` 相减，16 位计数器溢出时结果依然正确，不需要手动清零
- `pulses_per_rev` 必须同时乘 4（四倍频）和减速比，只乘其中一个是常见错误
- 速度环只用 PI：微分项在测速噪声下放大抖动，阻尼交给外环或机械结构

## 参数怎么调

1. `dead_zone`：从 0 开始每 10 递增，直到轮子缓慢转动，取该值 + 20，左右轮分别测
2. `ENC_PPR`：查编码器型号；不确定就让轮子转 10 圈，读计数反推
3. 速度环 `kp`：先给 0.5，阶跃给 100rpm。超调大就减，爬升慢就加
4. 速度环 `ki`：`kp` 定住后从小到大加，直到稳态误差消失。积分上限取输出限幅的 2~3 倍
5. 采样周期取 10ms。低于 5ms 低速量化误差爆炸，高于 20ms 响应太慢

调试顺序固定：开环方向 → 开环占空比-转速线性度 → 编码器符号 → 速度环 P → 速度环 I。

## 最小验证方法

1. 悬空以 300 占空比正转 0.5s、反转 0.5s，方向与代码一致
2. 落地堵转 2s，电流不超驱动额定，主控不复位
3. 固定占空比读 10 次转速，极差 < 5%
4. 速度环给 0→300rpm 阶跃，上升时间 < 0.3s、超调 < 10%
5. 走直线 2m，横向偏差 < 20mm

## 常见错误与排查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 轮子不转，但 PWM 有输出 | STBY 没拉高 | 检查使能脚 |
| 一轮正转一轮反转 | 电机线序不同 | 交换该电机两根线，或代码取反 |
| 直行跑偏 | 两轮死区/阻力不同 | 分别标定死区，再加小差速补偿 |
| 编码器计数不变 | 没开编码器模式 / 缺上拉 | 查 CubeMX 配置与硬件上拉 |
| 计数方向与轮子相反 | A/B 相序 | 交换 A/B 相，或在读数前乘 -1 |
| 速度环高频抖动 | 测速噪声被放大 | 测速加一阶低通，或降 `kp` |
| 低速时输出饱和 | M 法低速分辨率不足 | 改 20~50ms 采样，或换 T 法 |
| 停车后还在滑 | 只关 PWM 没制动 | 停止时两方向脚都拉低 |

## 原理补充

定时器 PWM 模式、编码器接口模式、DMA 搬运这些外设细节，在 [STM32 外设](../../roadmap/stm32) 里讲；控制周期的选取见 [运动规划](./motion)。

## 在真题里怎么用

模块页只保证「代码能跑、参数能调」。真实题目里还要处理标定、机械误差和多模块耦合，看这几页补上那部分：

- [2016](../cases/2016) — 差速转向与左右轮补偿
- [2020](../cases/2020) — 坡道上的扭矩与电流限幅
- [2022](../cases/2022) — 泊车时的低速死区补偿
- [2025](../cases/2025) — 行进中射击要求速度极稳
