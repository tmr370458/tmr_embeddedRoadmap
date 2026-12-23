---
title: 网络编程与物联网接入
description: "从 socket 的阻塞与非阻塞讲起，给出嵌入式网关的完整骨架：串口采集、MQTT 上报、断网缓存与重连，以及协议选型的判据。"
type: knowledge
stage: 3
level: 3
tags: [socket, MQTT, 网络编程, 物联网]
platform: Linux ARM / x86 网关或 MCU + 无线模组
software: Linux 6.6 LTS、BSD socket、MQTT 5.0、常见 TCP 抓包工具
refs: RFC 9293（TCP）、MQTT 5.0 规范、Beej's Guide to Network Programming
verified: 2026-12
status: 理论说明
limits: 不绑定具体云平台或模组 AT 指令，示例需按器件手册适配
---
# 网络编程与物联网接入

## 要解决的问题

设备要联网，代码就绕不开三件事：**连得上、传得稳、断了能恢复**。大多数教程只讲前两件，"断了怎么办"留给现场。这一页把第三件也写清楚。

BLE、LoRa、Wi-Fi 三条无线链路的系统课程见 [无线协议栈课](../courses/wireless)。

## 前置知识

- 进程、线程与同步（[Linux 系统编程](./system-programming)）
- epoll 的 LT / ET（同上）
- 基本的 TCP 概念：三次握手、TIME_WAIT、滑动窗口

## 必须掌握

- socket 的创建、连接、收发与关闭
- 阻塞 / 非阻塞 / 多路复用的取舍
- TCP 与 UDP 各适合什么
- MQTT 的模型：主题、QoS、保留消息、遗嘱
- 断网检测与重连退避
- 本地缓存与补传
- 心跳与超时的配合

## 一、socket 的四种写法

| 写法 | 适用 | 代价 |
| --- | --- | --- |
| 阻塞 + 单线程 | 只连一个服务器，逻辑简单 | 一个连接卡住全卡住 |
| 阻塞 + 每连接一线程 | 连接数少（几十） | 线程栈开销，切换成本 |
| 非阻塞 + epoll | 连接数多、事件驱动 | 状态机复杂，必须处理半包 |
| 阻塞 + 独立线程 + 队列 | 嵌入式最常见 | 需要线程安全队列 |

**嵌入式网关最常用的是第四种**：一个网络线程负责收发，业务线程只读写队列。它比 epoll 好写，比单线程阻塞好维护。

```c
/* 网络线程的主循环骨架 */
static void *net_thread(void *arg)
{
    int fd = -1;
    int backoff_ms = 1000;

    for (;;) {
        if (fd < 0) {
            fd = tcp_connect(SERVER_HOST, SERVER_PORT, 3000);
            if (fd < 0) {
                /* 指数退避，封顶 30 秒 */
                msleep(backoff_ms);
                backoff_ms = (backoff_ms * 2 > 30000) ? 30000 : backoff_ms * 2;
                continue;
            }
            backoff_ms = 1000;          /* 连上就复位 */
            on_connected();
        }

        int rc = net_loop_once(fd);
        if (rc < 0) {
            close(fd);
            fd = -1;
        }
    }
    return NULL;
}
```

**退避一定要有上限。** 没有上限的指数退避会让设备在服务器恢复后等很久才重连。

## 二、TCP 与 UDP 怎么选

| 需求 | 选 TCP | 选 UDP |
| --- | --- | --- |
| 连接存续期间不能乱序丢字节（配置、告警） | ✅ | ❌ |
| 时延抖动敏感、能容忍少量丢包（实时音频、游戏） | 重传可能加剧抖动，需评估 | 可用，但需自己做丢包恢复与拥塞控制 |
| 需要穿透 NAT | ✅ 长连接保活 | 需要额外方案 |
| 周期性小包上报 | ✅ 配合心跳 | ✅ 更省开销 |
| 一对多广播 | ❌ | ✅ |

工程的常见做法是**主通道用 TCP，局域网发现用 UDP 广播**，两者不冲突。

**UDP 不天然等于低延迟**：它只是不做重传、排序和拥塞控制。没有拥塞控制时，大量 UDP 流量会把链路打满，丢包反而更严重；要做可靠的 UDP，要么在应用层补 ACK/重传/拥塞控制，要么直接用 QUIC。选择依据是业务对可靠性、时延抖动、消息边界和应用层复杂度的要求，不是「追求低延迟就选 UDP」。

### TCP 的可靠，边界在哪

TCP 保证的是**同一条连接内、字节流有序且不重复**：丢了会重传，乱了会排序，ACK 没到会再发。但它不保证：

- 断线期间应用写入的数据还在（内核发送缓冲会随连接销毁）
- 对端业务代码已经处理（ACK 只代表内核收到字节）
- 重连后不重复（新连接是新的字节流）
- 消息边界（TCP 是流，不是包）

所以「TCP 数据不能丢」这句话只在连接存活期间成立。要做到业务级不丢，需要应用层 ACK 加持久化：

```text
设备：消息写入本地队列 → 发送 → 等待应用 ACK
服务端：收到 → 落库（带 msg_id 唯一约束）→ 返回 ACK
设备：收到 ACK 才删除本地记录；超时重发，msg_id 不变
```

`msg_id` 由设备生成并持久化，服务端用唯一索引去重。这样即使 QoS 1 重复投递，业务也只执行一次。

MQTT QoS 2 的四次握手解决的是「这条 PUBLISH 报文在协议层不重复交付」，它不能原子地覆盖你的数据库写入、GPIO 动作或第三方 API 调用。业务层的 exactly-once 只能靠**幂等键 + 事务/去重表**实现；做不到时，就明确接受「至少一次 + 幂等」。

验证方法：拔网线 30 秒再恢复，观察服务端是否收到重复 `msg_id`、设备是否在收到 ACK 前重复发送、数据库是否有唯一约束冲突。只测「在线时能收到」说明不了任何问题。

## 三、MQTT 的关键概念

嵌入式上报最省事的是 MQTT：一条长连接，按主题发布，服务器负责分发。

| 概念 | 含义 | 用错的后果 |
| --- | --- | --- |
| 主题 `topic` | 层级路径，如 `plant/line1/temp` | 层级设计混乱，后期无法批量订阅 |
| QoS 0 | 最多一次，不重传 | 丢包就没了，适合高频遥测 |
| QoS 1 | 至少一次，可能重复 | 接收端必须幂等 |
| QoS 2 | 协议层恰好一次，四次握手 | 只保证 MQTT 报文不重复交付，不保证业务副作用只执行一次 |
| 保留消息 `retain` | 服务器保存该主题最后一条，新订阅者立即收到 | 适合「新订阅者需要最新状态快照」；事件和遥测不一定适合，retain 只留最后一条 |
| 遗嘱 `will` | 客户端异常断开时服务器代发 | 掉线告警的关键 |
| 心跳 `keepalive` | 超过 1.5 倍时间无包则判定掉线 | 设太大掉线发现慢，太小费流量 |

`retain` 和普通消息、遗嘱消息是三件事：普通消息只发给当前订阅者；`retain` 让服务器保留最后一条，之后新订阅者也能收到；遗嘱消息只在客户端异常断开时由服务器代发一次。状态快照可以用 `retain`，高频遥测和历史事件不要滥用，否则新客户端会被一条过时数据误导。

主题设计建议按「产品/位置/设备/量」分层，不要把所有信息塞进一级：

```text
✗  device_data_12345
✓  plant/line1/pump7/status
✓  plant/line1/pump7/telemetry
✓  plant/line1/pump7/cmd
```

这样一条 `plant/line1/+/status` 就能订阅整条产线的状态。

## 四、断网缓存

这是嵌入式网关和普通网络程序最大的区别：**网络不可靠是常态，数据不能因为断网就丢**。

```c
#define ITEM_SIZE  64
#define CACHE_CAP  256

/* 定长槽环形缓冲：单生产者单消费者，满时拒绝新数据 */
typedef struct {
    uint8_t  slot[CACHE_CAP][ITEM_SIZE];
    uint16_t len[CACHE_CAP];
    uint32_t head, tail, count;
    uint32_t dropped;
} cache_t;

bool cache_push(cache_t *c, const void *item, size_t len)
{
    if (item == NULL || len == 0 || len > ITEM_SIZE)
        return false;                       /* 超长直接拒绝，不截断 */
    uint32_t n = __atomic_load_n(&c->count, __ATOMIC_RELAXED);
    if (n > CACHE_CAP)
        return false;                       /* 状态已损坏 */

    if (n == CACHE_CAP) {
        c->dropped++;                       /* 丢新：保完整历史 */
        return false;
    }

    memcpy(c->slot[c->head], item, len);
    c->len[c->head] = (uint16_t)len;
    __atomic_store_n(&c->head, (c->head + 1u) % CACHE_CAP, __ATOMIC_RELEASE);
    __atomic_fetch_add(&c->count, 1u, __ATOMIC_RELAXED);
    return true;
}

bool cache_pop(cache_t *c, void *out, size_t cap, size_t *out_len)
{
    if (__atomic_load_n(&c->count, __ATOMIC_ACQUIRE) == 0)
        return false;
    size_t n = c->len[c->tail];
    if (n > cap)
        return false;                       /* 调用方缓冲区太小 */
    memcpy(out, c->slot[c->tail], n);
    *out_len = n;
    __atomic_store_n(&c->tail, (c->tail + 1u) % CACHE_CAP, __ATOMIC_RELEASE);
    __atomic_fetch_sub(&c->count, 1u, __ATOMIC_RELAXED);
    return true;
}
```

这段代码的边界条件写死了：`len == 0` 拒绝、`len > ITEM_SIZE` 拒绝、空队列返回 false、满队列覆盖最旧并计数。`count` 和 `head` 的并发更新只在单生产者单消费者下成立；多生产者要么加互斥量，要么把整个结构换成带 CAS 的无锁队列。

四个必须想清楚的问题：

1. **缓存放哪**：RAM 重启就丢，Flash 有寿命。折中做法是 RAM 缓存 + 定期落盘关键数据
2. **满了丢谁**：丢最旧的（保最新状态）还是丢最新的（保完整历史），取决于业务
3. **补传顺序**：按时间正序补，否则服务器看到的数据会倒流
4. **记录边界**：定长槽最简单；变长记录必须存长度并校验，不能只 `memcpy` 到字节数组里再按固定步长切

测试用例至少覆盖：`len = 0`、`len = ITEM_SIZE`、`len = ITEM_SIZE + 1`、空队列、刚好满、环绕一圈、连续覆盖 1000 次、生产消费并发跑 10 分钟。开 ASan/UBSan 跑一遍，确认没有越界和未定义行为。

Flash 落盘要用**追加写 + 循环覆盖**，不要每次重写整个文件，那会迅速写坏扇区。

## 五、心跳、超时与重连

三者必须配套，单独设一个都会出问题：

| 参数 | 太小 | 太大 |
| --- | --- | --- |
| `keepalive`（MQTT） | 流量大，服务器压力 | 掉线发现慢 |
| TCP `SO_KEEPALIVE` | 误判断线 | 半开连接长期占用 |
| 重连退避上限 | 服务器压力大 | 恢复后重连慢 |
| 应用层心跳 | 误判断线 | 假在线 |

**判定掉线的可靠方法是应用层心跳**：服务器定期发 ping，客户端在 N 个周期内没收到就主动断开重连。只靠 TCP 层，半开连接（对方掉电但没发 FIN）会一直假装在线。

```c
/* 应用层看门狗：超过 3 个周期没收到任何包就重连 */
static void check_link(app_t *a, uint32_t now_ms)
{
    if (now_ms - a->last_rx_ms > 3 * HEARTBEAT_MS) {
        log_warn("link timeout, reconnect");
        a->need_reconnect = true;
    }
}
```

## 六、最小验证

| 步骤 | 做法 | 合格线 |
| --- | --- | --- |
| 1 | 拔网线 30 秒再插回 | 30 秒内自动重连，缓存不丢 |
| 2 | 服务器进程直接 kill | 客户端不崩溃，退避重连 |
| 3 | 让服务器不回包（模拟半开） | 应用层心跳能在 3 个周期内发现 |
| 4 | 缓存塞满 | 丢弃计数增加，程序不崩 |
| 5 | 断电重启 | 关键数据能从 Flash 恢复 |
| 6 | 连续跑 24 小时 | 内存不增长，连接不泄漏 |

第 3 步是很多人没测过的：拔网线会触发 TCP 的 RST 或超时，但「网线在、服务器假死」这种情况只有应用层心跳能救。

## 七、常见错误与排查

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 连接建立后立刻断开 | 服务器要求先认证 / 协议版本不符 | 抓包看第一个来回 |
| 偶发收不全 | 没有处理 TCP 半包 | 按长度字段缓冲，凑齐再解析 |
| 内存持续增长 | 每次重连泄漏 fd 或缓冲区 | `ls /proc/<pid>/fd` 看数量 |
| 断网后不恢复 | 只在启动时连一次 | 加退避重连循环 |
| 服务器看到重复数据 | QoS 1 且未做幂等 | 带消息 ID 去重 |
| 电量消耗快 | keepalive 太短 + 频繁唤醒 | 拉长周期，用批量上报 |
| 时间戳错乱 | 设备无 RTC，用本地时间 | 用服务器时间或单调时钟 |
| 大量 TIME_WAIT | 频繁短连接 | 改长连接，或设 `SO_REUSEADDR` |

## 八、验收

- [ ] 能写出一个带指数退避重连的 TCP 客户端
- [ ] 能解释为什么嵌入式网关常用「网络线程 + 队列」而不是 epoll
- [ ] 能设计一套主题命名，支持按产线批量订阅
- [ ] 能说清 QoS 0/1/2 各自的代价，并给出选择理由
- [ ] 能实现断网缓存与按序补传，并说明满了丢谁
- [ ] 能用应用层心跳发现「网线在但服务器假死」

## 九、调试与验证工具

网络问题的核心是分清“连接状态、阻塞位置、链路上的包”三件事：

| 工具 | 回答什么问题 |
| --- | --- |
| `ss -tnp` | 谁在监听、连接处于哪种状态、哪个进程持有 fd |
| `strace -f -tt -T` | 应用卡在 `connect`、`read` 还是某个锁上 |
| `tcpdump` | 包是否发出、是否有重传、ACK 和 RST |
| Wireshark | 结合时间线看握手、半关闭、重连和异常断连 |

超时、`CLOSE-WAIT` 堆积和长跑泄漏的排查过程，见 [故障排查专题](./troubleshooting)。

## 关联章节

- [Linux 系统编程](./system-programming)：epoll、线程与队列的基础
- [初始化系统与启动优化](./systemd)：让网关服务开机自启并可控
- [通信协议](./protocols)：串口侧的帧协议，网关的另一半
- [性能分析](./profiling)：长跑之后怎么找泄漏与卡顿
- [Linux 网络协议栈](./linux-netstack)：从 socket 到网卡的完整路径
