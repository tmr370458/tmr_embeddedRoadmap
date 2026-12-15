---
title: Linux 内核同步
description: "进程、中断、软中断、NMI 四类上下文的约束，mutex/spinlock/irqsave/semaphore/completion/RCU 的选择，锁顺序、PREEMPT_RT 与生产者消费者内核模块实验。"
type: knowledge
stage: 3
level: 3
tags: [Linux, 内核, 同步, 自旋锁, RCU]
---
# Linux 内核同步

## 要解决的问题

内核里的锁不能只按「快慢」选。一个在进程上下文里工作的 mutex，拿到中断上下文里就会睡眠，直接触发 `BUG: sleeping function called from invalid context`；一把 spinlock 忘了关中断，中断处理函数再来拿同一把锁，就是死锁。

这一页先讲上下文约束，再讲每种锁的适用边界，最后用一个生产者消费者模块把选择落地。

## 前置知识

[Linux 驱动开发](./linux-driver) 的字符设备与中断，[并发与内存模型](./concurrency) 的原子与内存序。

## 必须掌握

- 进程、软中断、硬中断、NMI 四类上下文能不能睡眠
- mutex、spinlock、`spin_lock_irqsave`、semaphore、completion、wait queue 的边界
- atomic 与 RCU 的适用场景
- 锁顺序、锁嵌套与死锁预防
- `PREEMPT_RT` 改变了什么

## 一、先判断上下文

| 上下文 | 能睡眠吗 | 能拿 mutex 吗 | 典型场景 |
| --- | --- | --- | --- |
| 进程上下文 | 能 | 能 | 系统调用、工作队列、内核线程 |
| 软中断 | 不能 | 不能 | 网络收包下半部、tasklet |
| 硬中断 | 不能 | 不能 | IRQ handler |
| NMI | 不能 | 不能 | 看门狗、性能采样 |

**能睡眠**意味着可以主动让出 CPU、等待 I/O、拿 mutex；不能睡眠的上下文只能用 spinlock、atomic、completion 的 `try_wait` 之类不阻塞的接口。

判断错上下文的后果不是「慢一点」，而是内核 oops 或随机死锁。写驱动时先问自己：这段代码可能从哪些路径进来？

## 二、锁的适用边界

| 原语 | 等不到时 | 可睡眠上下文 | 中断上下文 | 典型用途 |
| --- | --- | --- | --- | --- |
| mutex | 睡眠 | 是 | 否 | 进程上下文保护共享数据 |
| spinlock | 自旋 | 是（但别睡） | 是 | 极短临界区、中断共享数据 |
| `spin_lock_irqsave` | 自旋并关本地中断 | 是 | 是 | 中断和进程都会访问的数据 |
| semaphore | 睡眠 | 是 | 否 | 计数型资源 |
| completion | 睡眠等待 | 是 | 可 `complete` | 一方向另一方发完成信号 |
| wait queue | 睡眠等待 | 是 | 可 `wake_up` | 等事件、等数据 |
| atomic | 不等待 | 是 | 是 | 计数、标志、位图 |
| RCU | 不等待读 | 是 | 读侧是 | 读多写少、链表遍历 |

**最容易错的两条**：

1. 中断里拿了 spinlock，进程上下文拿同一把锁时没关中断 → 中断打断持锁进程，再拿锁 → 死锁
2. 用 `spin_lock` 保护可能睡眠的操作 → 自旋期间睡眠 → 调度器报错

## 三、irqsave 到底保存什么

```c
unsigned long flags;
spin_lock_irqsave(&demo_lock, flags);
/* 临界区：不能睡眠，不能调用可能睡眠的函数 */
spin_unlock_irqrestore(&demo_lock, flags);
```

`irqsave` 保存的是当前 CPU 的中断使能状态，解锁时恢复。它只关**本地 CPU** 的中断，不关其它 CPU；所以多核共享数据仍需要 spinlock 本身。

如果确定这段代码只在进程上下文、且中断不会拿同一把锁，可以用 `spin_lock`；但「确定」要靠代码结构保证，不能靠注释。

## 四、RCU：读多写少的场景

RCU 的思路是「读侧不加锁，写侧延迟释放」：

```c
rcu_read_lock();
p = rcu_dereference(g_ptr);
if (p)
    use(p);
rcu_read_unlock();
```

写侧用 `rcu_assign_pointer()` 发布新指针，等所有读侧临界区结束后再 `kfree_rcu()`。它适合路由表、配置表、设备列表这类读远多于写的结构，不适合频繁写或需要强一致顺序的场景。

## 五、锁顺序与死锁

死锁的四个必要条件里，内核最常犯的是「循环等待」。规则：

- 全局定义锁的层级，所有代码按同一顺序拿
- 持锁期间不调用可能回调用户代码或其它模块的函数
- 能用一把锁解决就不要用两把
- 必须嵌套时，用 `mutex_lock_nested()` 标注层级，配合 lockdep 检查

打开 `CONFIG_PROVE_LOCKING`、`CONFIG_DEBUG_MUTEXES`、`CONFIG_DEBUG_SPINLOCK`，让内核替你检查锁顺序。lockdep 报一次警告，比线上死锁便宜得多。

## 六、PREEMPT_RT 改变了什么

实时内核把大部分 spinlock 转成可睡眠的 rtmutex，把中断线程化，减少不可抢占区间。代价是：

- 不能假设 spinlock 期间不会调度
- 中断上下文和进程上下文的边界变模糊
- 某些驱动需要重新验证

`PREEMPT_RT` 不会把普通 Linux 变成硬实时，它只是把最坏延迟压得更小。硬实时仍然要看最坏路径、关中断长度和优先级设计。

## 七、实验：生产者消费者内核模块

目标：一个内核线程生产数据，另一个消费，用 completion 加 mutex 同步，跑 10 万次不丢不重。

```c
static DEFINE_MUTEX(buf_lock);
static DECLARE_COMPLETION(data_ready);
static int shared_value;
static bool has_data;

/* 生产者线程 */
while (!kthread_should_stop()) {
    mutex_lock(&buf_lock);
    shared_value = produce();
    has_data = true;
    mutex_unlock(&buf_lock);
    complete(&data_ready);
    msleep(1);
}

/* 消费者线程 */
while (!kthread_should_stop()) {
    if (wait_for_completion_interruptible(&data_ready))
        break;
    mutex_lock(&buf_lock);
    if (has_data) {
        consume(shared_value);
        has_data = false;
    }
    mutex_unlock(&buf_lock);
}
```

验收：

- 跑 10 分钟，`dmesg` 无 lockdep 警告、无睡眠上下文错误
- 统计生产数和消费数，差值不超过 1
- 把 mutex 换成 spinlock 后，确认 `msleep` 会触发错误，理解为什么不能换
- 用 `perf lock` 看锁竞争，记录持锁时间和等待时间

## 八、常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| `sleeping function called from invalid context` | 中断/软中断里用了 mutex | 换 spinlock 或把工作推到线程 |
| 系统随机死锁 | 锁顺序不一致 | 固定层级，开 lockdep |
| 中断里拿锁后死机 | 进程侧没关中断 | `irqsave` 版本 |
| 读侧性能差 | 读多写少却用 mutex | 评估 RCU 或 seqlock |
| 持锁时间过长 | 临界区里做 I/O/分配 | 缩小临界区，锁外处理 |
| RT 补丁后驱动异常 | spinlock 语义变化 | 重新验证上下文与睡眠点 |

## 九、验收

- [ ] 能判断一段代码可能处在哪些上下文，并据此选锁
- [ ] 能解释 `spin_lock_irqsave` 保存和恢复的是什么
- [ ] 能说出 mutex、spinlock、completion、RCU 各自的适用边界
- [ ] 能写出一个无死锁的生产者消费者模块并通过 lockdep
- [ ] 能解释 PREEMPT_RT 对驱动的影响

## 关联章节

- [Linux 驱动开发](./linux-driver)：中断、并发与字符设备
- [并发与内存模型](./concurrency)：用户态原子与内存序
- [Linux 内存管理](./linux-memory)：分配器与上下文约束
