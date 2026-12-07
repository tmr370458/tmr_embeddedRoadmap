---
title: 5. 视觉对接
description: "视觉板负责“看见”，主控负责“控制”。这一页只讲两边怎么可靠地传一个坐标，算法细节看 视觉案例。"
type: module
tags: [视觉, 串口]
---
# 5. 视觉对接

视觉板负责“看见”，主控负责“控制”。这一页只讲**两边怎么可靠地传一个坐标**，算法细节看 [视觉案例](../cases/2023)。

## 可运行代码

### 5.1 OpenMV 端：找色块并回传

```python
import sensor, image, time
from machine import UART

sensor.reset()
sensor.set_pixformat(sensor.RGB565)
sensor.set_framesize(sensor.QVGA)      # 320x240
sensor.skip_frames(time=2000)
sensor.set_auto_gain(False)            # 锁定后阈值才稳定
sensor.set_auto_whitebal(False)

uart = UART(3, 115200)

# LAB 阈值：先跑阈值编辑器拿到，光照变了要重调
RED = (40, 100, 30, 90, 0, 60)

def checksum(data):
    c = 0
    for b in data:
        c ^= b
    return c

while True:
    blobs = img.find_blobs([RED], pixels_threshold=80,
                           area_threshold=80, merge=True)
    if blobs:
        b = max(blobs, key=lambda x: x.pixels())
        payload = bytes([0x01,
                         b.cx() >> 8, b.cx() & 0xFF,
                         b.cy() >> 8, b.cy() & 0xFF,
                         b.w()  >> 8, b.w()  & 0xFF,
                         b.h()  >> 8, b.h()  & 0xFF])
    else:
        payload = bytes([0x00]) + b'\x00' * 8

    frame = b'\xAA\x55' + bytes([len(payload)]) + payload
    frame += bytes([checksum(payload)])
    uart.write(frame)
```

### 5.2 主控端：逐字节状态机收帧

```c
#define H1 0xAA
#define H2 0x55
#define MAX_PAYLOAD 32

typedef enum { S_H1, S_H2, S_LEN, S_DATA, S_SUM } rx_state_t;

typedef struct {
    rx_state_t state;
    uint8_t len, idx;
    uint8_t buf[MAX_PAYLOAD];
    /* 解析结果 */
    uint8_t  type;
    int16_t  cx, cy, w, h;
    uint32_t tick;
} vision_rx_t;

static uint8_t xor_sum(const uint8_t *p, uint8_t n)
{
    uint8_t c = 0;
    while (n--) c ^= *p++;
    return c;
}

void vision_feed(vision_rx_t *v, uint8_t byte)
{
    switch (v->state) {
    case S_H1:  if (byte == H1) v->state = S_H2; break;
    case S_H2:  v->state = (byte == H2) ? S_LEN : S_H1; break;
    case S_LEN:
        v->len = byte;
        v->idx = 0;
        v->state = (byte > 0 && byte <= MAX_PAYLOAD) ? S_DATA : S_H1;
        break;
    case S_DATA:
        v->buf[v->idx++] = byte;
        if (v->idx >= v->len) v->state = S_SUM;
        break;
    case S_SUM:
        if (xor_sum(v->buf, v->len) == byte && v->len == 9) {
            v->type = v->buf[0];
            v->cx = (int16_t)(v->buf[1] << 8 | v->buf[2]);
            v->cy = (int16_t)(v->buf[3] << 8 | v->buf[4]);
            v->w  = (int16_t)(v->buf[5] << 8 | v->buf[6]);
            v->h  = (int16_t)(v->buf[7] << 8 | v->buf[8]);
            v->tick = HAL_GetTick();
        }
        v->state = S_H1;
        break;
    }
}

/* 视觉掉线后必须让上层知道，否则云台会一直追旧坐标 */
bool vision_valid(const vision_rx_t *v)
{
    return v->type != 0 && (HAL_GetTick() - v->tick) < 100;
}
```

### 5.3 像素 → 毫米

```c
/* 平面上两点标定：屏幕两个像素点对应实际两个 mm 点 */
typedef struct {
    float mm_per_px_x, mm_per_px_y;
    float origin_x_px, origin_y_px;   /* 视野中心对应的像素 */
} cam_cal_t;

void px_to_mm(const cam_cal_t *c, int16_t px, int16_t py,
              float *mx, float *my)
{
    *mx = (px - c->origin_x_px) * c->mm_per_px_x;
    *my = (py - c->origin_y_px) * c->mm_per_px_y;
}
```

## 逐行解释

- 关掉自动增益和自动白平衡：**阈值是在固定曝光下调出来的**，自动调节会让颜色漂
- `pixels_threshold` 过滤小噪点，`merge=True` 把同一个目标的碎块合并成一个
- 取 `max(..., key=pixels)`：画面里有多块红色时，取最大的一块，最稳
- 帧格式 `AA 55 LEN PAYLOAD XOR`：双帧头抗噪声，长度限制防越界，校验防脏数据
- 状态机逐字节处理：**一帧可能被拆成多次中断**，也可能夹着噪声
- 校验通过后才更新 `tick`，脏帧不会刷新超时
- `vision_valid` 里 `type == 0` 表示“没看见目标”，与“掉线”区分开
- 像素转毫米是**线性近似**，只在小视场、正对平面时成立

## 参数怎么调

1. LAB 阈值：用 OpenMV IDE 的阈值编辑器，在**比赛现场灯光**下调，不要用宿舍的灯
2. `pixels_threshold`：从 50 起，目标远时加大到 80~150
3. 波特率：115200 够用；要传图像/多点数据时升到 460800
4. `origin_x_px`：让目标放在视野正中心，读出的 `cx/cy` 就是原点
5. `mm_per_px`：视野里放两把尺子，移动已知距离，用像素差反推

## 最小验证方法

1. 目标横向移动，`cx` 单调变化，无跳变
2. 连续 300 帧，丢帧（`type=0`）< 5%
3. 拔掉串口线，主控在 100ms 内判定视觉失效
4. 在画面 9 个点放目标，识别率 9/9
5. 串口信道加噪（人为插字节），不产生错误坐标

## 常见错误与排查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 白天能用晚上失效 | 阈值随光照变化 | 现场重调，或加补光灯 + 固定曝光 |
| 串口数据乱跳 | 没校验 / 帧头误判 | 加 XOR 或 CRC16 |
| 主控一直收到旧坐标 | 掉线没检测 | 用 `vision_valid` 超时 |
| 距离越远误差越大 | 线性标定不成立 | 按距离分档标定，或用单应矩阵 |
| 目标在边缘被截断 | 色块面积变小 | 放宽面积门限，或降低分辨率 |
| 帧率低导致云台滞后 | QVGA 全图扫描 | 缩小 ROI 到画面中部 |
| 多目标时来回跳 | 没做目标关联 | 用上一帧位置做最近邻匹配 |
| 摄像头和主控共地后图像有噪 | 电源噪声 | 摄像头单独 LDO 供电 |

::: warning 视觉的“看不见”也要回传
目标丢失时**必须发一帧 `type=0`**，否则主控只能等到超时。100ms 的盲追足以让云台甩出去。
:::

## 在真题里怎么用

模块页只保证「代码能跑、参数能调」。真实题目里还要处理标定、机械误差和多模块耦合，看这几页补上那部分：

- [2017](../cases/2017) — 像素到毫米的四点标定
- [2019](../cases/2019) — 线提取与靶心定位共用坐标回传
- [2021](../cases/2021) — 病房号识别的 ROI 裁剪
- [2024](../cases/2024) — 路口与标识牌分类
