---
title: Linux 系统编程
description: "进程与线程、五种 IPC、epoll 事件循环、信号与守护进程，以及多线程同步里的死锁和虚假唤醒，按工程问题组织而不是按 API 罗列。"
type: knowledge
stage: 3
level: 3
tags: [Linux, 系统编程, IPC, epoll, 多线程]
platform: Linux x86_64 / ARM32 / ARM64
software: Linux 6.6 LTS、GCC 12+、glibc 2.35+
refs: Linux man-pages、APUE、The Linux Programming Interface
verified: 2026-12
status: 理论说明
limits: 示例接口跨架构通用，但 epoll、信号与线程调度细节需在目标内核上验证
---
# Linux 系统编程

## 要解决的问题

嵌入式的应用层程序，八成是“采集 + 处理 + 上报”的循环。这个循环一旦要同时管多路串口、一个网络连接、几个定时任务，就会立刻撞上进程模型、I/O 多路复用和线程同步。

这一页不讲 API 手册，讲**每一类问题该用哪种机制，以及选错的代价**。

## 前置知识

[交叉编译与工具链](./toolchain)，能在板子上跑自己编的程序。

## 必须掌握

- 进程与线程的区别，以及 fork 的写时复制
- 五种 IPC 的适用边界
- 阻塞 I/O、I/O 多路复用、异步 I/O 的区别
- epoll 的 LT 与 ET，以及 ET 为什么必须配非阻塞
- 信号处理的安全写法
- 线程同步：互斥量、条件变量、读写锁、原子操作
- 守护进程的正确启动顺序

## 一、进程与线程

### fork 到底发生了什么

```text
fork()
  ├── 复制页表（不是复制物理内存）
  ├── 物理页标记为只读、双方共享
  ├── 任一方写入 → 缺页异常 → 内核复制该页 → 写时复制（COW）
  └── 返回值：子进程 0，父进程 >0
```

**继承的**：文件描述符表（共享文件偏移）、信号处理方式、环境变量、当前工作目录。
**不继承的**：父进程持有的锁、定时器、挂起的信号、`alarm`。

**最容易出的 bug**：fork 之后父子进程共享同一个 fd 的偏移量。两个进程交替写同一个文件，内容会交错。

### 什么时候用进程，什么时候用线程

| 维度 | 进程 | 线程 |
| --- | --- | --- |
| 隔离性 | 强，一个崩了不影响另一个 | 弱，一个段错误全挂 |
| 通信成本 | 高（要走 IPC） | 低（共享内存） |
| 创建成本 | 高 | 低 |
| 调试难度 | 低 | 高（竞态、死锁） |
| 适用 | 多个独立服务、需要隔离 | 同一个任务的多路并发 |

**不要用一句「能用线程就用线程」做决定。** 正确的顺序是先看约束，再看成本：

1. **故障边界**：一个模块崩溃能不能拖垮整机？能，就倾向进程；不能接受跨进程拷贝，就只能在进程内做隔离和看门狗。
2. **权限边界**：是否需要不同用户、不同 capability、不同 seccomp 策略？需要就拆进程。
3. **生命周期**：是否需要独立重启、独立升级、独立限流？需要就拆进程。
4. **数据通路**：是否每帧都要共享大块数据？是，线程或共享内存更合适；只是控制命令，Unix socket 足够。
5. **团队与部署**：是否由不同团队维护、独立发布？是，进程边界更清晰。

典型对照：串口采集加协议解析，放一个进程里的两个线程就够；网络服务加一个可能被恶意输入打崩的解析器，拆成两个进程，父进程负责重启；高频图像处理，线程加共享环形缓冲，避免每帧拷贝。

**选完要测**：同样功能各写一版，记录吞吐量、P50/P95/P99 延迟、常驻内存、上下文切换次数（`pidstat -w`）和故障注入后的恢复时间。没有这组数据，「进程更稳」只是感觉。

### 常见模式

```c
/* 模式：父进程只负责拉起和重启子进程 */
for (;;) {
    pid_t pid = fork();
    if (pid == 0) {
        run_worker();      /* 子进程干活 */
        _exit(0);
    }
    waitpid(pid, &status, 0);
    sleep(1);              /* 崩了就重启，实际要加退避 */
}
```

## 二、五种 IPC

| 机制 | 数据量 | 跨主机 | 同步能力 | 典型场景 |
| --- | --- | --- | --- | --- |
| 管道 / FIFO | 小 | 否 | 有（阻塞） | shell 管道、父子进程 |
| 消息队列 | 中 | 否 | 有 | 结构化消息、优先级 |
| 共享内存 | 大 | 否 | 无（要自己加锁） | 大块数据、高频 |
| 信号量 | 无数据 | 否 | 纯同步 | 配合共享内存用 |
| 套接字 | 任意 | 是 | 有 | 跨进程、跨主机统一接口 |

### 共享内存 + 信号量

共享内存本身不提供任何同步，必须配信号量或互斥锁。最典型的错误是“写完就以为对方能看到”：

```c
/* 错误：没有屏障，编译器可能把写操作重排到标志之后 */
shm->data = value;
shm->ready = 1;

/* 正确：用信号量，或者至少加原子操作与屏障 */
__atomic_store_n(&shm->data, value, __ATOMIC_RELAXED);
__atomic_store_n(&shm->ready, 1, __ATOMIC_RELEASE);
```

### 什么时候用套接字

即使在同一台机器上，**用 Unix domain socket 往往比共享内存更省心**：自带同步语义、支持 `SOCK_SEQPACKET` 保序、可以用 `poll` 统一管理。只有数据量大到“拷贝一次就无法接受”时，才值得上共享内存。

## 三、I/O 模型

### 四种模型

```text
阻塞 I/O        ：read 一直等到有数据
非阻塞 I/O      ：read 立刻返回 EAGAIN
I/O 多路复用    ：一个线程等多个 fd（select / poll / epoll）
异步 I/O        ：内核读完再通知（aio / io_uring）
```

嵌入式应用层最常用的是**第三种**，因为线程资源宝贵。

### select / poll / epoll

| | select | poll | epoll |
| --- | --- | --- | --- |
| fd 上限 | 1024 | 无 | 无 |
| 每次调用 | 全量拷贝 fd 集合 | 全量拷贝 | 只在注册时拷贝 |
| 返回后 | 遍历全部找就绪 | 遍历全部 | 直接给就绪列表 |
| 复杂度 | O(n) | O(n) | O(就绪数) |
| 适用 | 连接少 | 连接少 | 大量连接 |

**连接数少且都很活跃时，poll 反而更简单**，epoll 的优势在“几千个连接里只有几个活跃”。

### LT 与 ET

```text
LT（水平触发）：只要缓冲区还有数据，epoll_wait 就一直返回
ET（边缘触发）：只在状态变化时通知一次，必须一次读到 EAGAIN
```

ET 减少了重复通知，但**是否更快取决于负载**：连接多、事件稀疏时通常更省；连接少、每次都有大量数据时，和 LT 的差距可能测不出来。**ET 必须把 fd 设成非阻塞**，否则最后一次 `read` 会永远阻塞。

```c
/* ET 模式的标准读循环 */
for (;;) {
    ssize_t n = read(fd, buf, sizeof(buf));
    if (n > 0) {
        handle(buf, n);
    } else if (n == 0) {
        close_conn(fd);      /* 对端关闭 */
        break;
    } else {
        if (errno == EAGAIN || errno == EWOULDBLOCK)
            break;           /* 读完了，正常退出 */
        if (errno == EINTR)
            continue;
        close_conn(fd);
        break;
    }
}
```

### 写侧：部分写入与 EPOLLOUT

只处理可读是不够的。非阻塞 `send` 可能只写进去一部分，也可能返回 `EAGAIN`；如果直接丢掉剩余数据，客户端就会收到半帧。正确做法是每个连接维护一个输出缓冲区，写不完就挂到 `EPOLLOUT` 上，等可写再继续。

```c
/* 编译时加 -D_GNU_SOURCE，EPOLLRDHUP 才可用 */
typedef struct conn {
    int fd;
    uint8_t *out;
    size_t out_len, out_off;
    int peer_eof;        /* 对端已 shutdown(SHUT_WR) 或 recv 返回 0 */
    int want_write;      /* 当前是否已注册 EPOLLOUT */
} conn_t;

/* 返回 0 表示发完，1 表示还有剩余，-1 表示致命错误 */
int conn_flush(conn_t *c)
{
    while (c->out_off < c->out_len) {
        ssize_t n = send(c->fd, c->out + c->out_off,
                         c->out_len - c->out_off, MSG_NOSIGNAL);
        if (n > 0) {
            c->out_off += (size_t)n;
            continue;
        }
        if (n < 0 && errno == EINTR)
            continue;
        if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK))
            return 1;
        return -1;
    }
    c->out_off = c->out_len = 0;
    return 0;
}

/* ET 读循环：返回 1 表示正常读完，0 表示对端 EOF，-1 表示致命错误 */
int conn_read(conn_t *c)
{
    for (;;) {
        uint8_t buf[4096];
        ssize_t n = recv(c->fd, buf, sizeof buf, 0);
        if (n > 0) {
            if (handle_input(c, buf, (size_t)n) < 0)  /* 可能调用 conn_queue_send */
                return -1;
            continue;
        }
        if (n == 0) {
            c->peer_eof = 1;
            return 0;
        }
        if (errno == EINTR)
            continue;
        if (errno == EAGAIN || errno == EWOULDBLOCK)
            return 1;
        return -1;
    }
}

/* 只有输出缓冲非空时才注册 EPOLLOUT */
void conn_update_events(conn_t *c)
{
    uint32_t ev = EPOLLIN | EPOLLET | EPOLLRDHUP;
    if (c->out_off < c->out_len)
        ev |= EPOLLOUT;
    c->want_write = (c->out_off < c->out_len);
    struct epoll_event e = { .events = ev, .data.ptr = c };
    if (epoll_ctl(ep, EPOLL_CTL_MOD, c->fd, &e) < 0 && errno != ENOENT)
        conn_close(c);
}

/* 应用层要发送数据时调用：追加到 out，尝试发送，按需开关 EPOLLOUT */
int conn_queue_send(conn_t *c, const uint8_t *data, size_t len)
{
    /* 这里省略扩容与上限检查：out 必须预留空间，超限返回 -ENOBUFS */
    memcpy(c->out + c->out_len, data, len);
    c->out_len += len;

    int r = conn_flush(c);
    if (r < 0) {
        conn_close(c);
        return -1;
    }
    conn_update_events(c);
    return 0;
}

void conn_on_event(conn_t *c, uint32_t ev)
{
    if (ev & EPOLLERR) {
        conn_close(c);
        return;
    }

    if (ev & EPOLLIN) {
        int r = conn_read(c);
        if (r < 0) {
            conn_close(c);
            return;
        }
    }

    /* 对端半关闭：只表示它不再发数据，本端仍要把 out 里剩下的发完 */
    if (ev & (EPOLLRDHUP | EPOLLHUP))
        c->peer_eof = 1;

    if (ev & (EPOLLOUT | EPOLLHUP)) {
        int r = conn_flush(c);
        if (r < 0) {
            conn_close(c);
            return;
        }
        conn_update_events(c);
    }

    /* 销毁条件：对端不再发，且本端待发数据已经清空 */
    if (c->peer_eof && c->out_off == c->out_len)
        conn_close(c);
}
```

状态可以画成下面这张图：

```text
OPEN ──recv 返回 0 或 EPOLLRDHUP──► PEER_EOF（仍可发送，out 非空时保留 EPOLLOUT）
  │                                      │
  │ send 返回 EAGAIN                     │ out 发完
  ▼                                      ▼
PENDING_OUT（注册 EPOLLOUT）──────► CLOSE
  │ EPOLLERR / send 返回 EPIPE 等
  └──────────────────────────────────► CLOSE
```

四个边界必须测试：客户端只读不写导致发送缓冲满、一次 `send` 只写一半、`EINTR` 打断、对端 `shutdown(SHUT_WR)` 后仍要收完剩余数据。对端半关闭不等于本端立刻关闭；`EPOLLOUT` 只在输出缓冲非空时注册，否则 `epoll_wait` 会一直空转。

示例里的 `conn_close()` 必须是幂等的：把 `c->fd` 置为 -1，移除 epoll 注册，释放缓冲，并且事件循环在每次回调后检查 `c->fd < 0`，避免半关闭路径上重复释放。

### 一个最小的事件循环

```c
int ep = epoll_create1(0);
struct epoll_event ev = { .events = EPOLLIN | EPOLLET };
ev.data.fd = listen_fd;
epoll_ctl(ep, EPOLL_CTL_ADD, listen_fd, &ev);

struct epoll_event events[64];
for (;;) {
    int n = epoll_wait(ep, events, 64, -1);
    if (n < 0) {
        if (errno == EINTR) continue;
        break;
    }
    for (int i = 0; i < n; i++) {
        int fd = events[i].data.fd;
        if (fd == listen_fd) accept_all(listen_fd);
        else on_readable(fd);
    }
}
```

## 四、信号

### 为什么信号处理函数里几乎什么都不能做

信号处理函数可能在任意时刻打断主流程，包括 `malloc` 执行到一半。所以里面只能用**异步信号安全**的函数（`write`、`_exit`、`sig_atomic_t` 赋值）。

```c
/* 错误：printf 不是异步信号安全的，可能死锁 */
void handler(int sig) { printf("got %d\n", sig); }

/* 正确：只置标志，主循环处理 */
static volatile sig_atomic_t g_stop = 0;
void handler(int sig) { (void)sig; g_stop = 1; }
```

### self-pipe 模式

```c
int sig_pipe[2];
pipe(sig_pipe);
fcntl(sig_pipe[0], F_SETFL, O_NONBLOCK);
fcntl(sig_pipe[1], F_SETFL, O_NONBLOCK);

void handler(int sig) {
    int saved = errno;
    write(sig_pipe[1], &sig, sizeof(sig));   /* write 是异步信号安全的 */
    errno = saved;
}

/* 主循环里把 sig_pipe[0] 加进 epoll，信号和数据走同一套逻辑 */
```

**这是把信号纳入事件循环的标准做法**，比在主循环里轮询全局标志更可靠。

### SIGPIPE

往一个已经关闭的连接写数据，默认会收到 `SIGPIPE` 直接终止进程。服务端程序几乎都要忽略它：

```c
signal(SIGPIPE, SIG_IGN);   /* 之后 write 会返回 -1 和 EPIPE */
```

## 五、线程同步

### 互斥量与条件变量

```c
/* 生产者 */
pthread_mutex_lock(&m);
queue_push(&q, item);
pthread_cond_signal(&c);
pthread_mutex_unlock(&m);

/* 消费者 */
pthread_mutex_lock(&m);
while (queue_empty(&q))
    pthread_cond_wait(&c, &m);   /* 内部会释放锁并重新获取 */
item = queue_pop(&q);
pthread_mutex_unlock(&m);
```

**为什么是 `while` 不是 `if`**：条件变量存在**虚假唤醒**（spurious wakeup），被唤醒时条件不一定成立。用 `if` 会拿到空队列。

### 三种锁怎么选

| 锁 | 读并发 | 写并发 | 适用 |
| --- | --- | --- | --- |
| 互斥量 | 无 | 无 | 临界区短、读写都频繁 |
| 读写锁 | 有 | 无 | 读多写少 |
| 原子操作 | 有 | 有 | 单个变量计数、标志 |

**读写锁不是万能的**：读锁的获取也有开销，读操作极短时不如直接互斥量。

### 死锁的四个条件与破解

```text
互斥、占有且等待、不可剥夺、循环等待
```

工程上最有效的是**破坏循环等待**：给所有锁编号，永远按编号从小到大加锁。

```c
/* 反例：线程 A 先锁 1 再锁 2，线程 B 先锁 2 再锁 1 */
/* 正例：两个线程都按 1 → 2 的顺序加锁 */
```

## 六、守护进程

### 正确顺序

```c
/* 1. 先屏蔽信号，避免 fork 期间收到 */
sigset_t mask;
sigemptyset(&mask);
sigaddset(&mask, SIGHUP);
sigprocmask(SIG_BLOCK, &mask, NULL);

/* 2. 第一次 fork，父进程退出，子进程脱离 shell */
pid_t pid = fork();
if (pid > 0) _exit(0);

/* 3. 建立新会话，脱离控制终端 */
setsid();

/* 4. 第二次 fork，保证不会重新获得控制终端 */
pid = fork();
if (pid > 0) _exit(0);

/* 5. 清理继承来的环境 */
chdir("/");
umask(0);

/* 6. 标准流重定向到 /dev/null */
int fd = open("/dev/null", O_RDWR);
dup2(fd, STDIN_FILENO);
dup2(fd, STDOUT_FILENO);
dup2(fd, STDERR_FILENO);

sigprocmask(SIG_UNBLOCK, &mask, NULL);
```

**为什么要两次 fork**：`setsid` 之后进程是会话首进程，如果它再打开一个终端设备，就会重新获得控制终端。第二次 fork 让真正的守护进程不是会话首进程，从而不可能再获得终端。

### systemd 时代

现代发行版更推荐用 systemd 托管，而不是自己写守护化逻辑：

```ini
[Unit]
Description=My collector
After=network.target

[Service]
ExecStart=/opt/app/collector
Restart=always
RestartSec=2
WatchdogSec=30
User=app

[Install]
WantedBy=multi-user.target
```

`Restart=always` 已经覆盖了“崩了自动拉起”，`WatchdogSec` 配合 `sd_notify` 能做应用级心跳。**自己写守护化反而更难做对**。

## 七、最小验证

```text
1. 写一个 fork 程序，打印父子进程的 fd 偏移，验证共享
2. 写一个 epoll + ET 的 echo 服务器，用 nc 压测
3. 故意把 ET 的 fd 设成阻塞，看最后一次 read 是否卡住
4. 写一个条件变量程序，去掉 while 改成 if，人为触发虚假唤醒
5. 写一个 self-pipe，用 kill -HUP 触发，确认信号能进 epoll
6. 把程序写成守护进程，用 systemd 托管，验证崩溃自动重启
```

## 八、常见错误与排查

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 子进程读到重复数据 | 父子共享 fd 偏移 | 每个进程各开一份 fd |
| epoll 一直返回可读但不读 | LT 模式没读完 | 读到 EAGAIN，或改用 ET |
| ET 模式 CPU 100% | fd 是阻塞的 | 设 `O_NONBLOCK` |
| 条件变量偶发拿到空队列 | 用了 `if` 不是 `while` | 循环检查条件 |
| 信号处理后进程挂起 | 处理函数里调了非安全函数 | 只置标志或写 self-pipe |
| 写已关闭连接进程被杀 | 没忽略 SIGPIPE | `signal(SIGPIPE, SIG_IGN)` |
| 守护进程启动后立刻退出 | 第一次 fork 后没 `setsid` | 按标准六步做，或用 systemd |
| 两个线程互相等待 | 加锁顺序不一致 | 统一编号顺序 |
| 共享内存数据偶尔错乱 | 缺内存屏障 | 用信号量或原子操作配 `RELEASE/ACQUIRE` |

## 九、验收

- [ ] 能解释 fork 的写时复制，以及哪些东西是共享的
- [ ] 能说出五种 IPC 各自适合什么场景
- [ ] 能写出一个 epoll + ET 的服务器，并解释为什么必须非阻塞
- [ ] 能说清条件变量为什么要用 `while`
- [ ] 能用 self-pipe 把信号纳入事件循环
- [ ] 能说出守护进程每一步的目的，以及为什么用 systemd 更省事

## 十、调试与验证工具

Linux 应用层故障先用退出码和系统调用定位，不要一上来加日志：

| 工具 | 典型用途 | 先确认什么 |
| --- | --- | --- |
| `gdb` + core dump | 段错误、SIGABRT、线程卡死 | 崩溃调用栈、线程状态和出错地址 |
| `strace -f -tt -T` | 程序卡住、文件或网络调用异常 | 阻塞在哪个 syscall、耗时多长 |
| `ss` / `tcpdump` / Wireshark | 连接堆积、超时、半关闭和重传 | 连接状态、抓包时间线与 ACK/RST |
| ASan / UBSan / Valgrind | 越界、释放后使用、未定义行为 | 精确的文件、行号和访问宽度 |

进程退出码、半关闭、慢客户端和内存泄漏的完整案例，见 [故障排查专题](./troubleshooting)。

## 关联章节

- [交叉编译与工具链](./toolchain)：把程序编到板子上跑
- [性能分析](./profiling)：程序跑起来之后怎么找瓶颈
- [嵌入式 Linux](./embedded-linux)：内核侧与用户侧的边界
- [初始化系统与启动优化](./systemd)：进程是谁拉起来的、怎么管
- [网络与物联网接入](./network)：epoll 拿来写什么
- [并发与内存模型](./concurrency)：原子、内存序与伪共享
- [Linux 内存管理](./linux-memory)：地址空间、缺页与 Page Cache
