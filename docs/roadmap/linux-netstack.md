---
title: Linux 网络协议栈
description: "从 socket 到网卡：TCP/IP 收发路径、skb、socket 缓冲、NAPI 与软中断、GRO/GSO/TSO、队列与拥塞控制，附 tcpdump/ss/ethtool/perf 的瓶颈定位实验。"
type: knowledge
stage: 3
level: 3
tags: [Linux, 网络, NAPI, skb, 性能]
---
# Linux 网络协议栈

## 要解决的问题

会写 `socket` 和 `epoll`，只能说明会调 API。真遇到「吞吐上不去、延迟抖动、软中断打满一个核」时，必须知道一个包从网卡到应用、再从应用回到网卡，中间经过了哪些队列、哪些拷贝、哪些卸载。

这一页按「发送路径 → 接收路径 → 队列与中断 → 卸载 → 观测」组织，目标是能定位瓶颈，而不是背协议头。

## 前置知识

[网络与物联网接入](./network) 的 socket 编程，[Linux 系统编程](./system-programming) 的 epoll 与阻塞 I/O。

## 必须掌握

- `send`/`recv` 到 TCP/IP 再到网卡的路径
- `sk_buff` 是什么，为什么它决定了很多性能问题
- socket 发送/接收缓冲与背压
- NAPI、软中断、NAPI poll 与 IRQ affinity
- GRO、GSO、TSO、checksum offload
- 多队列、RPS/RFS 与 qdisc
- 拥塞控制与 Bufferbloat

## 一、发送路径

```text
应用 send()
  → socket 发送缓冲（sk_wmem_queued）
  → TCP 分段、拥塞控制、重传队列
  → IP 路由、分片/DF
  → qdisc 排队（默认 fq_codel / pfifo_fast）
  → 网卡驱动 TX ring
  → DMA 到网卡
  → 网卡发出，回收 TX 描述符
```

关键点：

- `send` 返回成功只代表数据进了 socket 缓冲，不代表对端收到
- 发送缓冲满时，阻塞 socket 会睡，非阻塞返回 `EAGAIN`
- `SO_SNDBUF` 太小会限制吞吐，太大会增加延迟和内存
- qdisc 是「排队的地方」，Bufferbloat 就发生在这里

查看：

```bash
ss -tmi state established '( dport = :443 )'
tc -s qdisc show dev eth0
```

## 二、接收路径

```text
网卡收到帧 → DMA 写 RX ring → 触发中断
  → 硬中断只做最少工作，调度 NAPI
  → 软中断 NET_RX_SOFTIRQ 执行 NAPI poll
  → 驱动收包，构造 skb
  → GRO 合并、协议栈逐层处理
  → TCP 排序、ACK、放入 socket 接收队列
  → 唤醒等待的应用，recv 拷贝到用户态
```

**NAPI 的意义**：高负载时从「每包一次中断」改成「中断 + 轮询批量收包」，避免中断风暴。代价是延迟略增，所以低负载时仍靠中断。

查看软中断和丢包：

```bash
cat /proc/softirqs | grep NET_RX
cat /proc/net/softnet_stat
ethtool -S eth0 | grep -E 'drop|err|miss'
```

`softnet_stat` 第二列是 dropped，持续增长说明软中断处理不过来，先看是不是单核打满。

## 三、skb 与零拷贝的边界

`sk_buff` 是内核里描述一个包的结构：数据区、各层头指针、控制信息、分片信息。它本身不大，但每个包都要分配、克隆、释放，包速率高时开销显著。

常见优化不是「消灭 skb」，而是减少拷贝和分配：

- `sendfile`/`splice` 减少用户态到内核态的拷贝
- `MSG_ZEROCOPY` 让发送路径少一次拷贝，但有完成通知成本
- XDP 在驱动层提前处理，绕过部分协议栈
- `SO_RCVLOWAT`、`SO_BUSY_POLL` 调整唤醒与轮询行为

嵌入式设备先别上 XDP，先把 MTU、缓冲、中断亲和性和 qdisc 调对，收益通常更大。

## 四、GRO、GSO、TSO

| 机制 | 方向 | 做什么 | 代价 |
| --- | --- | --- | --- |
| GRO | 接收 | 把多个小包合并成一个大包再上交 | 增加延迟 |
| GSO | 发送 | 协议栈生成大包，交给网卡前再分段 | 依赖硬件/软件分段 |
| TSO | 发送 | 网卡负责 TCP 分段 | 抓包看到的是大包 |
| checksum offload | 双向 | 网卡算校验和 | 抓包可能显示校验和错误 |

用 `ethtool -k eth0` 看开关，`ethtool -K` 临时改。抓包时看到「校验和错误」不一定是真错，可能是 offload 导致的，先用 `ethtool -K eth0 tx off rx off` 关掉再抓。

## 五、多队列、RPS/RFS 与中断亲和

多核设备上，一个网卡队列的中断固定在一个 CPU，很容易把那个核打满：

```bash
cat /proc/interrupts | grep eth0
ethtool -l eth0                 # 队列数
ethtool -L eth0 combined 4      # 调整为 4 队列
```

没有多队列的虚拟网卡可以用 RPS/RFS 把软中断分散到多核：

```bash
echo f > /sys/class/net/eth0/queues/rx-0/rps_cpus
echo 4096 > /sys/class/net/eth0/queues/rx-0/rps_flow_cnt
```

中断亲和性用 `irqbalance` 或手动写 `/proc/irq/<n>/smp_affinity_list`。注意：把网络中断和应用放同一个核，可能提高缓存命中，也可能互相抢 CPU，必须实测。

## 六、拥塞控制与 Bufferbloat

```bash
sysctl net.ipv4.tcp_congestion_control
sysctl net.core.default_qdisc
tc -s qdisc show dev eth0
```

嵌入式网关常见问题是「上行带宽不大，但延迟很高」：qdisc 队列太长，包在本地排了几百毫秒。把 qdisc 换成 `fq_codel`、限制队列长度，通常比换拥塞控制算法更有效。

不要在不了解链路的情况下盲目开 BBR：它适合有一定丢包和缓冲的路径，不适合所有局域网场景。

## 七、可复现的瓶颈定位实验

目标：在板子上跑一个 TCP echo 服务，找出吞吐上不去的原因。

```bash
# 1. 看连接与重传
ss -tmi
netstat -s | grep -E 'retrans|overflow|drop'

# 2. 看网卡队列与错误
ethtool -S eth0 | grep -E 'drop|err|miss|queue'

# 3. 看软中断分布
mpstat -P ALL 1 5
cat /proc/softirqs | grep NET_RX

# 4. 看 qdisc 排队
tc -s qdisc show dev eth0

# 5. 抓包确认是否真的丢
tcpdump -i eth0 -nn -w cap.pcap
```

判定顺序：先看是不是单核软中断打满，再看 qdisc 是否长期排队，再看 socket 缓冲是否太小，最后才怀疑应用层。每一步都记录数据，别凭感觉改 `sysctl`。

## 八、常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 吞吐只有百兆 | 单核软中断打满 | 多队列/RPS/中断亲和 |
| 延迟随负载升高 | qdisc 队列太长 | fq_codel、限制队列 |
| `send` 经常 EAGAIN | 发送缓冲小或对端慢 | 调 `SO_SNDBUF`、加应用层背压 |
| 抓包校验和错误 | offload | 关 tx/rx offload 再抓 |
| 重传率高 | 链路丢包或缓冲不足 | 看 `netstat -s`、qdisc、驱动统计 |
| 小包性能差 | 每包中断/分配开销 | GRO/GSO、批量收发 |

## 九、验收

- [ ] 能画出一次 `send` 和一次 `recv` 的完整内核路径
- [ ] 能解释 NAPI、软中断和中断亲和性的关系
- [ ] 能用 `ss`、`ethtool`、`tc`、`perf` 定位一次吞吐瓶颈
- [ ] 能说清 GRO/GSO/TSO 对抓包和延迟的影响
- [ ] 能完成一次「基线 → 调整 → 复测」的网络性能实验

## 关联章节

- [网络与物联网接入](./network)：socket、MQTT 与应用层
- [性能分析](./profiling)：perf 与 tracepoint
- [Linux 内存管理](./linux-memory)：socket 缓冲与 Page Cache
