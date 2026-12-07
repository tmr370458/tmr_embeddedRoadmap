---
title: 3. IMU 姿态
description: "MPU6050 原始数据读取、零漂校准、互补滤波与姿态解算，含振动与温漂处理。"
type: module
tags: [IMU, 姿态, 滤波]
---
# 3. IMU 姿态

## 可运行代码

### 3.1 原始数据读取

```c
/* MPU6050：加速度 0x3B 起 6 字节，陀螺 0x43 起 6 字节，温度可跳过 */
#define MPU_ADDR      (0x68 << 1)
#define ACC_LSB_PER_G 16384.0f    /* ±2g 量程 */
#define GYRO_LSB_PER_DPS 131.0f   /* ±250dps 量程 */

typedef struct {
    float ax, ay, az;      /* 单位 g */
    float gx, gy, gz;      /* 单位 °/s */
} imu_raw_t;

bool imu_read_raw(I2C_HandleTypeDef *hi2c, imu_raw_t *out)
{
    uint8_t buf[14];

    if (HAL_I2C_Mem_Read(hi2c, MPU_ADDR, 0x3B, I2C_MEMADD_SIZE_8BIT,
                         buf, 14, 10) != HAL_OK)
        return false;

    int16_t ax = (int16_t)(buf[0]  << 8 | buf[1]);
    int16_t ay = (int16_t)(buf[2]  << 8 | buf[3]);
    int16_t az = (int16_t)(buf[4]  << 8 | buf[5]);
    int16_t gx = (int16_t)(buf[8]  << 8 | buf[9]);
    int16_t gy = (int16_t)(buf[10] << 8 | buf[11]);
    int16_t gz = (int16_t)(buf[12] << 8 | buf[13]);

    out->ax = ax / ACC_LSB_PER_G;
    out->ay = ay / ACC_LSB_PER_G;
    out->az = az / ACC_LSB_PER_G;
    out->gx = gx / GYRO_LSB_PER_DPS;
    out->gy = gy / GYRO_LSB_PER_DPS;
    out->gz = gz / GYRO_LSB_PER_DPS;
    return true;
}
```

### 3.2 零偏校准

```c
static float gyro_bias[3];

/* 上电后必须静止调用一次，采集 500 次取平均 */
void imu_calibrate(I2C_HandleTypeDef *hi2c)
{
    imu_raw_t s;
    float sum[3] = {0};
    int   n = 0;

    for (int i = 0; i < 600; i++) {
        if (imu_read_raw(hi2c, &s)) {
            sum[0] += s.gx;
            sum[1] += s.gy;
            sum[2] += s.gz;
            n++;
        }
        HAL_Delay(2);
    }
    if (n == 0) return;

    gyro_bias[0] = sum[0] / n;
    gyro_bias[1] = sum[1] / n;
    gyro_bias[2] = sum[2] / n;
}
```

### 3.3 互补滤波

```c
typedef struct {
    float pitch, roll;     /* 度 */
    float alpha;           /* 0.96 ~ 0.99 */
} imu_t;

static float acc_pitch(const imu_raw_t *r)
{
    return atan2f(-r->ax, sqrtf(r->ay * r->ay + r->az * r->az))
           * 57.29578f;
}

static float acc_roll(const imu_raw_t *r)
{
    return atan2f(r->ay, r->az) * 57.29578f;
}

void imu_update(imu_t *imu, const imu_raw_t *r, float dt)
{
    float gp = r->gy - gyro_bias[1];
    float gr = r->gx - gyro_bias[0];

    imu->pitch = imu->alpha * (imu->pitch + gp * dt)
               + (1.0f - imu->alpha) * acc_pitch(r);
    imu->roll  = imu->alpha * (imu->roll  + gr * dt)
               + (1.0f - imu->alpha) * acc_roll(r);
}
```

## 逐行解释

<svg class="fig" viewBox="0 0 720 220" role="img" aria-label="互补滤波原理">
  <defs>
    <marker id="imu-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0 L10 5 L0 10 z" fill="currentColor"/>
    </marker>
  </defs>
  <text x="0" y="14" font-size="13" class="muted">两路信号各取长处：陀螺短期准，加速度计长期准</text>
  <rect x="20" y="46" width="150" height="52" rx="10" class="box"/>
  <text x="95" y="68" font-size="13" text-anchor="middle">陀螺仪</text>
  <text x="95" y="85" font-size="11" class="muted" text-anchor="middle">积分 → 短期准，会漂</text>
  <path d="M170 72 H232" class="wire" marker-end="url(#imu-arrow)"/>
  <rect x="234" y="46" width="120" height="52" rx="10" class="box"/>
  <text x="294" y="68" font-size="13" text-anchor="middle">α · 积分</text>
  <text x="294" y="85" font-size="11" class="muted" text-anchor="middle">常取 0.98</text>
  <path d="M354 72 H410" class="wire" marker-end="url(#imu-arrow)"/>
  <rect x="20" y="130" width="150" height="52" rx="10" class="box"/>
  <text x="95" y="152" font-size="13" text-anchor="middle">加速度计</text>
  <text x="95" y="169" font-size="11" class="muted" text-anchor="middle">解算 → 长期准，噪声大</text>
  <path d="M170 156 H232" class="wire" marker-end="url(#imu-arrow)"/>
  <rect x="234" y="130" width="120" height="52" rx="10" class="box"/>
  <text x="294" y="152" font-size="13" text-anchor="middle">(1−α) · 解算</text>
  <text x="294" y="169" font-size="11" class="muted" text-anchor="middle">拉回真实角度</text>
  <path d="M354 156 H410" class="wire" marker-end="url(#imu-arrow)"/>
  <circle cx="436" cy="112" r="20" class="box"/>
  <text x="436" y="118" font-size="16" text-anchor="middle">+</text>
  <path d="M456 112 H520" class="wire" marker-end="url(#imu-arrow)"/>
  <rect x="522" y="88" width="150" height="48" rx="10" class="box"/>
  <text x="597" y="108" font-size="13" text-anchor="middle">姿态角</text>
  <text x="597" y="125" font-size="11" class="muted" text-anchor="middle">pitch / roll / yaw</text>
  <path d="M597 136 V190 H436 V132" class="loop" marker-end="url(#imu-arrow)"/>
  <text x="516" y="205" font-size="11" class="muted" text-anchor="middle">下一周期继续用这个角度积分</text>
</svg>

<p class="fig-caption">图 1 · 漂移小但还是慢半拍时，先降 α；振动大就升 α</p>

- 一次读 14 字节，`0x3B` 连续地址，**比读两次 6 字节少一半 I2C 事务**
- 高低字节拼接必须先强转 `int16_t`，否则负数会变成大正数
- `ACC_LSB_PER_G` 与配置的**量程严格对应**：±4g 时是 8192，写错数值所有角度都差一倍
- 零偏校准必须**静止且水平**，校准时车在动，之后角度会持续漂
- 校准要检查 `n`，I2C 全失败时不要用 0 去除
- 互补滤波先用陀螺积分（短期准），再用加速度计拉回（长期准），`alpha` 是“信任陀螺的程度”
- `dt` 用定时器实测时间，不要用名义值 0.01

## 参数怎么调

1. `alpha`：静止观察 60 秒。角度缓慢漂 → 调小（更信加速度计）；振动时角度乱跳 → 调大（更信陀螺）。常用 0.98
2. 采样周期：1kHz 读原始数据，100~200Hz 做滤波，控制环用 100Hz
3. 加速度计量程：摆类用 ±2g；有冲击的平衡车用 ±4g 或 ±8g
4. 陀螺量程：风力摆 ±250dps 够；云台快速转动用 ±500dps
5. 若角度噪声仍大，在 `acc_pitch` 输出加一阶低通（系数 0.2~0.3）

## 最小验证方法

1. 静止 60 秒，pitch/roll 漂移 < 1°
2. 绕轴翻转 90° 再翻回，回零误差 < 2°
3. 快速晃动后静止 2 秒，角度收敛不振荡
4. 电机全速运行时，角度噪声峰峰值 < 2°
5. I2C 读 1000 次，失败次数为 0

## 常见错误与排查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 读数全是 0 或 0xFF | I2C 没通 / 地址错 | 用扫描程序确认 7 位地址 0x68 |
| 角度整体偏 90° | 轴定义与安装方向不符 | 换用另一组轴，或加安装偏移 |
| 静止也在缓慢漂 | 没做零偏校准 | 上电静止校准 500 次 |
| 一加速角度就跳 | 加速度计受线加速度干扰 | 提高 `alpha`，或加运动检测 |
| 车一动角度就抖 | 机械共振传导到 IMU | 减震棉 + 低通滤波 |
| 积分角度越跑越快 | `dt` 错误或陀螺量程不匹配 | 打印 `dt` 与原始值核对 |
| 上电后角度不为 0 | 初始姿态不是水平 | 记录初始值作为零点偏移 |
| I2C 偶发卡死 | 从机异常拉低 SDA | 加总线恢复：手动发 9 个时钟 |

::: tip DMP 还是自己算
DMP 输出四元数省事，但初始化时序挑剔、移植麻烦。**电赛四天三夜，互补滤波 30 行代码就能跑，优先选它**。需要偏航角（yaw）且没有磁力计时，任何方案都会漂，别在这上面死磕。
:::

## 在真题里怎么用

模块页只保证「代码能跑、参数能调」。真实题目里还要处理标定、机械误差和多模块耦合，看这几页补上那部分：

- [2015](../cases/2015) — 姿态角是四风机推力分配的唯一输入
- [2020](../cases/2020) — 用倾角算重力分量做前馈
