---
title: 3. IMU 姿态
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
