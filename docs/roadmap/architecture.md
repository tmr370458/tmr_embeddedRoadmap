---
title: 嵌入式系统架构
description: "从 demo 到产品：分层与依赖方向、硬件抽象层、接口替身、状态机、错误码、配置与日志，让同一业务模块既能在 MCU 上跑，也能在 PC 上做单元测试。"
type: knowledge
stage: 3
level: 3
tags: [架构, 可测试性, HAL, 状态机, 模块边界]
---
# 嵌入式系统架构

## 要解决的问题

Demo 阶段，所有代码写在 `main.c` 里也能跑。产品阶段，需求一改就牵一发动全身：换个传感器要改业务逻辑，加个通信协议要动控制循环，想写单元测试发现每一步都要上板。

架构不是画一张漂亮的框图，而是回答三个问题：**谁依赖谁、错误怎么传、怎么在没有硬件的情况下验证。**

## 前置知识

[工程化能力](./engineering) 的单元测试与依赖注入，[C 语言](./c-language) 的结构体与函数指针。

## 必须掌握

- 分层与依赖倒置，依赖方向只能从外向内
- 硬件抽象层（HAL）与板级支持包（BSP）的边界
- 接口替身与 mock，让业务逻辑在 PC 上可测
- 状态机、错误码、配置与日志的统一约定
- 模块契约与依赖图

## 一、分层与依赖方向

```text
应用层（业务规则、状态机）
        ↓ 依赖接口
服务层（协议、存储、控制）
        ↓ 依赖接口
驱动层（传感器、通信、Flash）
        ↓
硬件
```

关键规则：**内层不知道外层的存在**。业务层只依赖「温度传感器接口」，不依赖「STM32 的 I2C1」。这样换芯片只改驱动，业务一行不动。

反例：业务代码里直接 `HAL_I2C_Mem_Read(&hi2c1, ...)`，测试时必须上板，换芯片时全文件重写。

## 二、用接口把硬件挡在外面

```c
/* sensor.h：业务层看到的契约 */
typedef struct sensor sensor_t;

typedef struct {
    int  (*read)(sensor_t *self, float *celsius);
    int  (*init)(sensor_t *self);
    void (*deinit)(sensor_t *self);
} sensor_ops_t;

struct sensor {
    const sensor_ops_t *ops;
    void *ctx;
};

static inline int sensor_read(sensor_t *s, float *v)
{
    return s->ops->read(s, v);
}
```

驱动实现：

```c
/* tmp102.c */
static int tmp102_read(sensor_t *self, float *celsius)
{
    tmp102_t *dev = self->ctx;
    uint8_t raw[2];
    if (i2c_read(dev->bus, dev->addr, raw, sizeof raw) != 0)
        return -EIO;
    int16_t v = (int16_t)((raw[0] << 8) | raw[1]);
    *celsius = (float)(v >> 4) * 0.0625f;
    return 0;
}

static const sensor_ops_t tmp102_ops = { .init = tmp102_init, .read = tmp102_read };
```

业务层只拿 `sensor_t *`，不知道背后是 TMP102、DS18B20 还是假数据。

## 三、接口替身与 PC 测试

```c
/* test_sensor.c */
static int fake_read(sensor_t *self, float *celsius)
{
    (void)self;
    *celsius = 25.0f;
    return 0;
}

static const sensor_ops_t fake_ops = { .read = fake_read };

void test_alarm_threshold(void)
{
    sensor_t fake = { .ops = &fake_ops };
    alarm_t a;
    alarm_init(&a, 30.0f);
    alarm_update(&a, &fake);
    TEST_ASSERT_FALSE(alarm_is_active(&a));
}
```

同一份 `alarm.c`，在 PC 上用 fake，在板子上用真实驱动。**业务逻辑必须能在没有硬件的情况下跑完所有分支**，这是可测试性的最低标准。

## 四、状态机：把隐含顺序写出来

复杂流程不要用一堆 `if (step == 3)`，用显式状态机：

```c
typedef enum {
    ST_IDLE,
    ST_WAIT_SENSOR,
    ST_SEND,
    ST_WAIT_ACK,
    ST_ERROR,
} state_t;

typedef struct {
    state_t state;
    uint32_t deadline_ms;
    uint32_t retries;
    int last_error;
} app_t;

void app_step(app_t *a, uint32_t now_ms, const event_t *ev)
{
    switch (a->state) {
    case ST_IDLE:
        if (ev->type == EV_START) {
            a->state = ST_WAIT_SENSOR;
            a->deadline_ms = now_ms + 100;
        }
        break;
    case ST_WAIT_SENSOR:
        if (ev->type == EV_SENSOR_READY) {
            a->state = ST_SEND;
        } else if ((int32_t)(now_ms - a->deadline_ms) >= 0) {
            a->last_error = ERR_TIMEOUT;
            a->state = ST_ERROR;
        }
        break;
    /* ... */
    }
}
```

状态机的价值：每个状态的入口、出口、超时和错误都能单独测试；状态迁移图可以直接对照需求评审。

## 五、错误码与错误传播

统一错误码，不要混用 `-1`、`false`、`NULL`：

```c
typedef enum {
    ERR_OK = 0,
    ERR_TIMEOUT,
    ERR_IO,
    ERR_INVAL,
    ERR_NOMEM,
    ERR_CRC,
} err_t;
```

规则：

- 底层返回具体错误，不要吞掉
- 中间层可以转换，但要保留原因（`last_error`）
- 对外接口只返回枚举，不返回 `errno` 风格的数字
- 日志里打印错误码和上下文，不打印「失败了」三个字

## 六、配置与日志

**配置**分三层：编译期常量（引脚、缓冲区大小）、出厂参数（校准值）、运行配置（阈值）。三层不要混在一个 `config.h` 里。

**日志**分级：`ERROR`、`WARN`、`INFO`、`DEBUG`。日志宏要能编译期裁剪，否则 Flash 很快被字符串吃满：

```c
#define LOG_E(fmt, ...) log_emit(LOG_ERROR, __FILE__, __LINE__, fmt, ##__VA_ARGS__)
#ifdef DEBUG_BUILD
#define LOG_D(fmt, ...) log_emit(LOG_DEBUG, __FILE__, __LINE__, fmt, ##__VA_ARGS__)
#else
#define LOG_D(fmt, ...) ((void)0)
#endif
```

日志里不要打印密钥、用户数据和大块二进制；串口同步打印会拖慢实时任务，关键路径用环形缓冲加 DMA。

## 七、模块契约与依赖图

每个模块写清四件事：

1. 提供什么接口（头文件）
2. 依赖谁（只允许依赖更内层）
3. 在哪个上下文运行（中断/任务/线程）
4. 失败时怎么表现（返回码、重试、降级）

依赖图不用工具也能画：把每个 `.c` 的 `#include` 列出来，看有没有环。业务层反过来包含驱动头文件、驱动又包含业务头文件，就是典型的环。

## 八、常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 换个传感器改遍全工程 | 业务直接调 HAL | 抽 sensor 接口 |
| 单元测试必须上板 | 逻辑和寄存器耦合 | 依赖注入 + fake |
| 状态越加越乱 | 隐含顺序散落在 if 里 | 显式状态机 |
| 错误被吞掉 | 底层返回 -1，上层不检查 | 统一错误码 + 日志 |
| Flash 被日志撑爆 | 字符串没裁剪 | 分级 + 编译期开关 |
| 模块互相包含 | 依赖成环 | 分层，接口下沉 |

## 九、验收

- [ ] 能画出项目的分层与依赖方向，确认没有环
- [ ] 业务模块能在 PC 上不接硬件跑完主要分支
- [ ] 能用 fake 替换至少一个硬件接口
- [ ] 复杂流程有显式状态机和超时处理
- [ ] 错误码、配置、日志有统一约定

## 关联章节

- [工程化能力](./engineering)：单测、CMake、CI
- [CI/CD 与硬件在环](./ci-testing)：把 PC 测试接进流水线
- [Linux 驱动开发](./linux-driver)：驱动层的接口与生命周期
