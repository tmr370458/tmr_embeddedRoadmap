---
title: 并发与内存模型
description: "数据竞争、原子操作、happens-before、memory_order、futex、缓存一致性与 false sharing：从会用 mutex 到能解释多核可见性，附 TSan 与伪共享实测。"
type: knowledge
stage: 3
level: 3
tags: [并发, 原子操作, 内存模型, 多线程]
---
# 并发与内存模型

## 要解决的问题

「加了 mutex 就安全」只对了一半。锁能保护临界区，但保护不了忘记加锁的访问；`volatile` 能阻止编译器优化，但不是原子操作；多核 CPU 还会重排、缓存、延迟可见。并发 bug 的可怕之处在于：它在你的机器上不复现，在客户现场每天一次。

这一页把「数据竞争 → 原子 → 内存序 → 锁 → 缓存 → 队列 → 测量」串成一条线，目标是能写出可证明正确的并发代码，而不是靠跑一夜没崩。

## 前置知识

[Linux 系统编程](./system-programming) 的线程与互斥量，[C 语言](./c-language) 的指针与对象模型。

## 必须掌握

- 数据竞争与竞态条件的区别
- C11 原子操作与 CAS
- happens-before 与 `memory_order`
- mutex、spinlock、futex 的实现层次
- 缓存一致性、false sharing 与对齐
- SPSC/MPMC 队列的适用边界
- ThreadSanitizer 与压力测试

## 一、数据竞争不是竞态条件

**数据竞争**有严格定义：两个线程访问同一内存位置，至少一个是写，没有同步，且不是原子操作。在 C11 里这是未定义行为，编译器可以做任何事。

**竞态条件**更宽：结果依赖执行顺序，即使每次访问都是原子的，也可能是逻辑竞态。

```c
/* 数据竞争：counter++ 是读-改-写 */
int counter;
void *worker(void *arg) { for (int i = 0; i < 100000; i++) counter++; }

/* 逻辑竞态：检查与使用之间状态会变 */
if (queue_not_empty(&q)) {
    /* 另一个线程可能在这里把元素取走 */
    item = queue_pop(&q);
}
```

第一种要原子或加锁，第二种要把「检查 + 使用」放进同一个临界区。

## 二、原子操作与 CAS

```c
#include <stdatomic.h>

atomic_int counter = 0;

void *worker(void *arg)
{
    for (int i = 0; i < 100000; i++)
        atomic_fetch_add_explicit(&counter, 1, memory_order_relaxed);
    return NULL;
}
```

`relaxed` 只保证原子性，不保证顺序。计数场景够用；一旦这个计数用来「发布」别的数据，就要 `release`/`acquire`。

CAS 是无锁结构的基础：

```c
bool try_push(node_t *n)
{
    node_t *old = atomic_load_explicit(&head, memory_order_relaxed);
    do {
        n->next = old;
    } while (!atomic_compare_exchange_weak_explicit(
        &head, &old, n, memory_order_release, memory_order_relaxed));
    return true;
}
```

`compare_exchange_weak` 允许伪失败，必须放在循环里；`strong` 不会伪失败，但可能更慢。

## 三、happens-before 与 memory_order

`memory_order` 不是「性能开关」，而是用来建立 happens-before 关系：

| 顺序 | 保证 | 典型用途 |
| --- | --- | --- |
| `relaxed` | 只保证原子性 | 统计计数 |
| `acquire` | 之后的读写不能重排到它之前 | 读标志、取锁 |
| `release` | 之前的读写不能重排到它之后 | 写标志、放锁 |
| `acq_rel` | 两者都有 | 读-改-写 |
| `seq_cst` | 全局单一顺序 | 默认，最贵但最好推理 |

经典发布模式：

```c
/* 生产者 */
data = 42;
atomic_store_explicit(&ready, 1, memory_order_release);

/* 消费者 */
while (!atomic_load_explicit(&ready, memory_order_acquire))
    ;
printf("%d\n", data);      /* 一定看到 42 */
```

把 `release` 换成 `relaxed`，消费者可能看到 `ready == 1` 但 `data` 还是旧值。x86 上这种重排很少见，ARM 上很常见，所以「我本机没事」不能作为正确性证据。

## 四、mutex、spinlock 与 futex

| 机制 | 等不到时 | 适用 | 代价 |
| --- | --- | --- | --- |
| mutex | 睡眠，让出 CPU | 临界区较长、进程上下文 | 两次上下文切换 |
| spinlock | 自旋 | 极短临界区、中断上下文 | 浪费 CPU |
| futex | 用户态 CAS 快速路径，失败才进内核 | mutex/条件变量的底层 | 无竞争时几乎零开销 |

用户态 `pthread_mutex` 在无竞争时通常只是一条 CAS；有竞争才通过 futex 进内核睡眠。所以「mutex 一定慢」是误解，真正的成本在竞争和上下文切换。

## 五、缓存一致性与 false sharing

多核通过缓存一致性协议保证同一地址的可见性，但**不同变量落在同一个 cache line** 时，两个核会互相让缓存行失效：

```c
struct counters {
    atomic_long a;      /* 和 b 很可能在同一行 */
    atomic_long b;
};

/* 修正：按 cache line 对齐，通常 64 字节 */
struct counters {
    _Alignas(64) atomic_long a;
    _Alignas(64) atomic_long b;
};
```

实测方法：两个线程各自高频写自己的计数器，先跑未对齐版本，再跑对齐版本，比较 `perf stat` 的 `cache-misses` 和总耗时。False sharing 的典型特征是「逻辑上无共享，性能却随核数变差」。

## 六、SPSC 与 MPMC

- **SPSC**：一个生产者一个消费者，head/tail 各自只被一方写，可用 release/acquire 做到无锁
- **MPMC**：多生产者多消费者，需要 CAS 循环或分槽位序号，ABA、内存回收都是难点

不要为了「无锁」三个字上 MPMC。绝大多数嵌入式场景，一把 mutex 加条件变量更简单、更容易验证。只有队列长度固定、临界区极短、且测量证明锁是瓶颈时，才考虑无锁。

## 七、工具与实验

**ThreadSanitizer**：

```bash
gcc -fsanitize=thread -g -O1 race.c -pthread -o race
./race
```

TSan 会在报告里给出两个访问的调用栈和「哪个锁保护了它们」，比人眼可靠。注意它只能发现实际执行到的竞争，测试覆盖率仍然重要。

**压力测试**：让生产者/消费者跑 10 分钟，随机 sleep、随机批量、随机让出 CPU；同时开 TSan 或 Helgrind。只跑一次「正常路径」不算并发测试。

**验收指标**：无数据竞争报告、无死锁、队列不丢不重、P99 延迟可接受、CPU 占用不随核数异常上升。

## 八、常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 加 `volatile` 还是错 | 它不提供原子性 | 用 `atomic_*` 或锁 |
| x86 正常 ARM 崩 | 内存序不同 | release/acquire 或 seq_cst |
| 双核越跑越慢 | false sharing | 按 cache line 对齐 |
| 无锁队列偶尔丢数据 | ABA 或回收问题 | 改用有锁队列或带标签指针 |
| TSan 报竞争但「业务没问题」 | 未定义行为不等于立刻崩 | 修，不要赌 |
| 死锁 | 锁顺序不一致 | 固定锁顺序，或用 trylock 回退 |

## 九、验收

- [ ] 能区分数据竞争与竞态条件，并各写一个最小例子
- [ ] 能解释 release/acquire 如何建立 happens-before
- [ ] 能用 TSan 找出一个真实竞争并修复
- [ ] 能通过实测展示 false sharing 的影响
- [ ] 能说清 SPSC 无锁队列成立的前提

## 关联章节

- [Linux 系统编程](./system-programming)：线程、互斥量、条件变量
- [Linux 内核同步](./kernel-sync)：内核态的锁与上下文约束
- [RTOS 深入](./rtos-deep)：单核 RTOS 里的临界区与优先级反转
