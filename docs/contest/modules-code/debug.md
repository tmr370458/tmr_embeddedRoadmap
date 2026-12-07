---
title: 9. 通信与调试
description: "调参效率的差距，几乎全在这一页。先打通波形，再谈调 PID。"
type: module
tags: [调试, 串口, 波形]
---
# 9. 通信与调试

调参效率的差距，几乎全在这一页。**先打通波形，再谈调 PID**。

## 可运行代码

### 9.1 上行：VOFA+ JustFloat

```c
/* JustFloat：若干 float + 固定帧尾 0x00 0x00 0x80 0x7F */
static const uint8_t TAIL[4] = {0x00, 0x00, 0x80, 0x7F};

void telemetry_send(const float *ch, uint8_t n)
{
    uint8_t buf[4 * 8 + 4];
    if (n > 8) n = 8;

    memcpy(buf, ch, 4 * n);
    memcpy(buf + 4 * n, TAIL, 4);
    uart_send_dma(buf, (uint16_t)(4 * n + 4));   /* 不要用阻塞发送 */
}

/* 100Hz 上报：目标 / 实际 / 输出 */
void task_ui(void)
{
    float ch[3] = {g_target, g_actual, g_output};
    telemetry_send(ch, 3);
}
```

### 9.2 下行：调参命令

```c
/* 文本命令，现场改参数最快：
   "P 1.2\n"  "I 0.05\n"  "S\n"（保存到 Flash） */
void cmd_handle(char *line)
{
    char  key;
    float val;

    if (sscanf(line, "%c %f", &key, &val) == 2) {
        switch (key) {
        case 'P': g_speed.kp = val; break;
        case 'I': g_speed.ki = val; break;
        case 'D': g_speed.kd = val; break;
        default:  return;
        }
        printf("OK %c=%.3f\n", key, val);
    } else if (line[0] == 'S') {
        params_save();
        printf("SAVED\n");
    }
}

/* 环形缓冲收行，避免在中断里解析 */
static char  g_line[64];
static uint8_t g_len;

void uart_rx_isr(uint8_t byte)
{
    if (byte == '\n' || byte == '\r') {
        g_line[g_len] = '\0';
        cmd_post(g_line, g_len);      /* 投递到主循环 */
        g_len = 0;
    } else if (g_len < sizeof(g_line) - 1) {
        g_line[g_len++] = (char)byte;
    } else {
        g_len = 0;                    /* 超长直接丢弃 */
    }
}
```

### 9.3 日志：只记状态变化

```c
typedef struct {
    uint32_t ms;
    uint8_t  state;
    int16_t  value;
} log_item_t;

static log_item_t g_log[64];
static uint8_t    g_log_head, g_log_tail;

void log_event(uint8_t state, int16_t value)
{
    uint8_t next = (g_log_head + 1) % 64;
    if (next == g_log_tail) return;        /* 满了丢新，保旧 */

    g_log[g_log_head].ms    = HAL_GetTick();
    g_log[g_log_head].state = state;
    g_log[g_log_head].value = value;
    g_log_head = next;
}

/* 赛后用串口一次性导出，重现"什么时候进了哪个状态" */
void log_dump(void)
{
    while (g_log_tail != g_log_head) {
        log_item_t *it = &g_log[g_log_tail];
        printf("%lu,%u,%d\n", it->ms, it->state, it->value);
        g_log_tail = (g_log_tail + 1) % 64;
    }
}
```

## 逐行解释

- JustFloat 的帧尾固定，上位机靠它对齐，**比文本解析快且不怕丢字节**
- `uart_send_dma` 非阻塞：100Hz 上报时阻塞发送会拖慢控制环
- 文本命令用 `sscanf` 解析，**现场用串口助手敲 `P 1.2` 就能改参数**，不用重新烧录
- 中断里只收字节、拼行，解析放到主循环，避免中断执行时间过长
- 行缓冲有上限，超长直接丢弃，防止缓冲区溢出
- 日志只在**状态变化**时记，不是每周期记，64 条足够还原一次完整流程
- 环形缓冲满时丢新保旧：旧数据往往才是问题发生时的现场

## 参数怎么调

1. 波特率 115200 起步；100Hz × 3 通道 ≈ 1.3KB/s，余量充足
2. 上报频率与控制频率分开：控制 200Hz，上报 50~100Hz 就够看波形
3. 命令回显 `OK/ERR`，否则你不知道参数到底改没改
4. `params_save` 写到 Flash 的固定页，**上电先读，校验失败用默认值**
5. OLED 菜单只放 3~5 个最常改的参数，翻页层级不要超过两层

## 最小验证方法

1. 上电 3 秒内能看到“程序活着”的指示（LED/屏幕）
2. 100Hz 上报 10 分钟，丢包率 < 0.1%
3. 串口发 `P 1.2`，回显 `OK P=1.200`，参数立即生效
4. 拔掉上位机，控制环周期不变
5. 导出日志，能还原一次完整任务的每个状态切换

## 常见错误与排查

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 上位机全是乱码 | 波特率/时钟配置错 | 核对 PCLK 与分频 |
| 波形锯齿、丢点 | 阻塞发送拖慢主循环 | 改 DMA 或降频率 |
| 参数改了没反应 | 命令没匹配上 / 被默认值覆盖 | 加回显，检查保存逻辑 |
| 调参后车行为突变 | 参数越界 | 每个参数加范围检查 |
| 一接串口就复位 | 电平不匹配 / 共地不良 | 加电平转换，检查地线 |
| OLED 刷新时控制抖动 | I2C 阻塞 | 降刷新率，或改 SPI |
| 日志导出到一半卡住 | 发送太快无流控 | 加 10ms 间隔或握手 |
| 现场改完参数忘了保存 | 只改 RAM | 加 `S` 命令 + 保存提示 |

::: warning 第一个小时就把波形打通
电赛四天三夜，**第一天上午打通“控制量 → 上位机波形”**，后面调参效率是盲调的十倍。没有波形，你只能靠猜。
:::

## 在真题里怎么用

模块页只保证「代码能跑、参数能调」。真实题目里还要处理标定、机械误差和多模块耦合，看这几页补上那部分：

- [2015](../cases/2015) — 摆杆轨迹必须录波形
- [2018](../cases/2018) — 电流与电压同时上看
