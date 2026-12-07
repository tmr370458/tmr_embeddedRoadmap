---
title: 15. 电源与 ADC
description: "电源与 ADC：电压检测、低压保护、电流保护与上电时序，防止最后十分钟复位翻车。"
type: module
tags: [电源, ADC, 保护]
---
# 15. 电源与 ADC

控制类最后 10 分钟翻车，一半是电源。**电压监测不是加分项，是保命项**。

## 电池电压检测

```text
Vbat ──┬── R1 (100k) ──┬── ADC
       │               │
      GND             R2 (10k)
                       │
                      GND
```

分压比 `k = (R1 + R2) / R2 = 11`，7.4V 电池 → 0.67V，落在 ADC 量程内。

```c
#define DIV_RATIO   11.0f
#define VREF        3.3f
#define ADC_FULL    4095.0f

float battery_voltage(uint16_t raw)
{
    return (float)raw * VREF / ADC_FULL * DIV_RATIO;
}
```

**两个必须做的校准**

1. 用万用表量实际电池电压 `Vreal`，同时读 ADC 原始值
2. `gain = Vreal / (raw * VREF / ADC_FULL * DIV_RATIO)`，把 `DIV_RATIO` 改成 `DIV_RATIO * gain`

电阻 1% 精度下误差约 2%，**校准后能到 0.5%**，足够做低压判断。

## 多点平均 + 低通

```c
/* 8 次采样求平均，再做一阶低通，抑制电机 PWM 干扰 */
float read_vbat(void)
{
    static float y;
    uint32_t sum = 0;

    for (int i = 0; i < 8; i++) sum += adc_read_ch(ADC_CH_VBAT);

    float v = battery_voltage((uint16_t)(sum / 8));
    y += 0.05f * (v - y);       /* alpha=0.05，约 20 拍稳定 */
    return y;
}
```

**采样时机**：避开 PWM 导通瞬间。在 PWM 关断中点触发 ADC，或至少在电机停的时候校准一次。

## 低电量状态机

```c
typedef enum { BAT_OK, BAT_LOW, BAT_CRIT } bat_state_t;

static bat_state_t bat_step(float v)
{
    static bat_state_t st = BAT_OK;

    /* 带 0.3V 回差，防止在阈值附近反复跳 */
    switch (st) {
    case BAT_OK:
        if (v < 6.9f) st = BAT_LOW;
        break;
    case BAT_LOW:
        if (v > 7.2f) st = BAT_OK;
        else if (v < 6.5f) st = BAT_CRIT;
        break;
    case BAT_CRIT:
        if (v > 6.7f) st = BAT_LOW;
        break;
    }
    return st;
}

void power_task(void)
{
    float v = read_vbat();
    switch (bat_step(v)) {
    case BAT_OK:   break;
    case BAT_LOW:  speed_limit(0.7f); led_slow_blink(); break;
    case BAT_CRIT: speed_limit(0.4f); warn_beep();      break;
    }
}
```

**阈值怎么定**：2S 锂电满电 8.4V，标称 7.4V，负载下低于 6.8V 基本跑不完一轮。**用你比赛时最大的负载测**，不要空载测。

## 电流检测

| 方案 | 精度 | 成本 | 适合 |
| --- | --- | --- | --- |
| 采样电阻 + 差分放大 | 中 | 低 | 堵转/过流保护 |
| INA219 / INA226 | 高 | 中 | 需要功率统计 |
| 霍尔电流传感器 | 中 | 高 | 大电流隔离 |

```c
/* 5mΩ 采样电阻，增益 50，ADC 12 位 */
float current_a(uint16_t raw)
{
    float v = (float)raw * 3.3f / 4095.0f;
    return v / 50.0f / 0.005f;
}

/* 过流保护：连续 50ms 超过阈值就切断 */
if (current_a(raw) > 8.0f && ++over_cnt > 50) {
    motor_stop();
    state = ST_FAULT;
}
```

**电机堵转时电流能到额定的 5~10 倍**，保护阈值按“最大正常电流 × 2”设。

## 上电与时序

```text
电池 → 保险 → 总开关 → 降压(5V) → 主控 3.3V
                      └→ 舵机 5V（独立）
                      └→ 功率级（MOS 使能）
```

- **主控先上电，功率级后使能**：避免上电瞬间电机乱转
- 舵机、电机、主控**分开供电**，单点共地
- 每个电源入口加 TVS 和大电容（100~470uF）
- 总开关用带锁按键，**别用拨动开关**（震动会断）

```c
/* 上电 200ms 后再使能功率级 */
void power_on_sequence(void)
{
    HAL_Delay(200);
    HAL_GPIO_WritePin(PWR_EN_PORT, PWR_EN_PIN, GPIO_PIN_SET);
}
```

## 最小验证方法

1. **静态**：万用表与 ADC 读数对比，误差 < 0.1V
2. **加载**：电机堵转 3 秒，电压跌落应 < 0.8V；主控不复位
3. **低压**：可调电源缓慢降到 6.5V，观察是否报警、降速
4. **掉电**：运行中拔电池，重启后状态干净（不带着上次的积分/状态机）
5. **纹波**：示波器看 3.3V 轨，纹波 < 100mV
6. **温升**：连续跑 10 分钟，降压模块温度 < 60℃

## 常见错误与排查

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| ADC 读数乱跳 | PWM 干扰 / 无滤波 | 同步采样 + 8 次平均 + 低通 |
| 电压读数偏低 10% | 分压电阻误差 / 未校准 | 万用表反推 gain |
| 电机一转就复位 | 电池内阻大 / 线细 | 换高倍率电池，加粗线 |
| 舵机一动屏幕闪 | 5V 被拉低 | 舵机独立供电 |
| 低压报警太早 | 用空载阈值 | 按负载重新标定 |
| 上电电机乱转 | 功率级与主控同时上电 | 加使能延时 |
| 充电时读数不准 | 充电器电压叠加 | 充电时不做低压判断 |
| 关机再开参数丢失 | 没有保存/CRC 失败 | 检查 Flash 写入 |

## 在真题里怎么用

模块页只保证「代码能跑、参数能调」。真实题目里还要处理标定、机械误差和多模块耦合，看这几页补上那部分：

- [2018](../cases/2018) — 无线充电的能量管理与上电时序
- [2020](../cases/2020) — 爬坡电流骤增后的低压保护
- [2022](../cases/2022) — 无线充电的对准判据
