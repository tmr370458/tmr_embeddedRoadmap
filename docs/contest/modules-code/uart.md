---
title: 12. 通用串口帧协议
type: module
tags: [串口, 协议, CRC]
---
# 12. 通用串口帧协议

视觉、双车、上位机调参都会用到串口。**不要用 `printf` 传数据**：没法校验、没法分帧、丢一个字节后面全错。

这一页给一套可以直接两边复用的帧格式，Python 上位机见 [下一节](./host)。

## 帧格式

```text
┌──────┬──────┬─────┬─────┬──────┬─────────────┬───────────┐
│ 0xAA │ 0x55 │ LEN │ SEQ │ TYPE │   PAYLOAD   │ CRC16 (LE)│
└──────┴──────┴─────┴─────┴──────┴─────────────┴───────────┘
```

| 字段 | 长度 | 说明 |
| --- | --- | --- |
| 帧头 | 2 | `AA 55`，双字节抗噪声 |
| LEN | 1 | `SEQ + TYPE + PAYLOAD` 的字节数 |
| SEQ | 1 | 递增序号，用于统计丢包 |
| TYPE | 1 | 消息类型，如 0x01 遥测、0x02 参数 |
| PAYLOAD | 0~24 | 数据，小端 |
| CRC16 | 2 | 对 `LEN..PAYLOAD` 计算，低字节在前 |

**LEN 上限 26**，超过直接丢帧。固定上限能防“长度字段被干扰成 255”导致的越界。

## 发送端

```c
#define FRAME_MAX 32

static uint16_t crc16_ccitt(const uint8_t *p, uint8_t n)
{
    uint16_t crc = 0xFFFF;
    while (n--) {
        crc ^= (uint16_t)(*p++) << 8;
        for (int i = 0; i < 8; i++)
            crc = (crc & 0x8000) ? (uint16_t)((crc << 1) ^ 0x1021)
                                 : (uint16_t)(crc << 1);
    }
    return crc;
}

bool frame_send(uint8_t type, const uint8_t *payload, uint8_t len)
{
    static uint8_t seq;
    uint8_t buf[FRAME_MAX];
    uint8_t n = 0;

    if (len > 24) return false;

    buf[n++] = 0xAA;
    buf[n++] = 0x55;
    buf[n++] = (uint8_t)(len + 2);      /* SEQ + TYPE + payload */
    buf[n++] = seq++;
    buf[n++] = type;

    memcpy(&buf[n], payload, len);
    n += len;

    uint16_t crc = crc16_ccitt(&buf[2], (uint8_t)(n - 2));
    buf[n++] = (uint8_t)(crc & 0xFF);
    buf[n++] = (uint8_t)(crc >> 8);

    return uart_send_dma(buf, n);       /* 非阻塞 */
}
```

## 接收端（逐字节状态机）

```c
typedef enum { R_H1, R_H2, R_LEN, R_BODY, R_CRC0, R_CRC1 } rx_st_t;

typedef struct {
    rx_st_t  st;
    uint8_t  len, idx;
    uint8_t  buf[FRAME_MAX];
    uint8_t  crc_lo;
    uint32_t frames_ok, frames_err;
} frame_rx_t;

/* 串口中断里逐字节调用 */
void frame_feed(frame_rx_t *r, uint8_t b)
{
    switch (r->st) {
    case R_H1: r->st = (b == 0xAA) ? R_H2 : R_H1; break;
    case R_H2:
        r->st = (b == 0x55) ? R_LEN : (b == 0xAA ? R_H2 : R_H1);
        break;
    case R_LEN:
        if (b < 3 || b > FRAME_MAX - 4) { r->st = R_H1; break; }
        r->len = b;
        r->idx = 0;
        r->st  = R_BODY;
        break;
    case R_BODY:
        r->buf[r->idx++] = b;
        if (r->idx >= r->len) r->st = R_CRC0;
        break;
    case R_CRC0:
        r->crc_lo = b;
        r->st = R_CRC1;
        break;
    case R_CRC1: {
        uint16_t crc = (uint16_t)r->crc_lo | ((uint16_t)b << 8);
        if (crc == crc16_ccitt(r->buf, r->len)) {
            r->frames_ok++;
            on_frame(r->buf);          /* 交给业务层，长度 r->len */
        } else {
            r->frames_err++;
        }
        r->st = R_H1;
        break;
    }
    }
}
```

**关键**：校验失败也要回到 `R_H1`，让下一帧重新同步。**不要丢弃整个缓冲区**，否则连续两帧会一起丢。

## 丢包统计

```c
/* SEQ 连续，缺号就是丢包 */
static uint8_t last_seq;
uint16_t lost = (uint8_t)(r->buf[0] - last_seq - 1);
last_seq = r->buf[0];
```

丢包率是判断“线太长/波特率太高/中断太久”的直接依据，**调试时把它显示在 OLED 上**。

## 最小验证方法

1. **回环**：TX 接 RX，发 1000 帧随机数据，`frames_ok == 1000`、`frames_err == 0`
2. **抗噪**：在两帧之间插入随机字节，接收端应只丢噪，不丢正常帧
3. **截断**：只发半帧，接收端不触发 `on_frame`
4. **长包**：发 24 字节负载，CRC 正确、序号连续
5. **压测**：115200 下连续发 10 分钟，丢包率 < 0.1%

## 常见错误与排查

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 上位机乱码 | 波特率/时钟错 | 量实际波特率 |
| 偶尔整帧丢失 | 中断被长任务阻塞 | 收用 DMA + 环形缓冲 |
| 两帧粘在一起 | 接收端按“读一次”分帧 | 必须逐字节状态机 |
| CRC 全错 | 字节序或初值不一致 | 两端用同一份代码 |
| 长度字段异常 | 干扰导致 LEN 变大 | 限定上限，超限重同步 |
| 一帧错后面全错 | 校验失败没复位 | 失败回 `R_H1` |
| DMA 半包 | 空闲中断时机不对 | 用 IDLE + 剩余计数计算长度 |
