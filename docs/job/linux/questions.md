---
title: Linux 面试题
description: "嵌入式 Linux 面试题：进程线程、IPC、epoll、字符驱动、设备树、并发同步、oops 分析、BSP 启动流程，含追问链。"
type: guide
stage: 3
direction: linux
level: 3
frequency: high
tags: [求职, Linux, 面试题, 驱动]
---
# Linux 面试题

Linux 岗的追问链是**从应用层一路问到底层**。下面按这条链组织。

## 一、系统编程

### Q1 fork 之后发生了什么 ★★★

子进程复制父进程的地址空间（写时复制）、文件描述符表、信号处理设置；但 PID 不同，返回值不同（父得子 PID，子得 0）。

**追问**：写时复制是什么？父子共享物理页，任一方写入时才真正复制。

**追问**：`fork` 后马上 `exec` 有什么优化？`vfork` 或 `posix_spawn` 避免复制页表。

### Q2 进程和线程的区别 ★★★

| | 进程 | 线程 |
| --- | --- | --- |
| 地址空间 | 独立 | 共享 |
| 切换开销 | 大 | 小 |
| 通信 | IPC | 共享变量 + 同步 |
| 崩溃 | 隔离 | 整个进程挂 |

**追问**：线程共享哪些资源？地址空间、文件描述符、信号处理、当前工作目录。

### Q3 五种 IPC ★★★

管道、消息队列、共享内存、信号量、socket。

**追问**：哪个最快？共享内存，因为不需要内核拷贝。但要自己做同步。

### Q4 select / poll / epoll ★★★

| | select | poll | epoll |
| --- | --- | --- | --- |
| 复杂度 | O(n) | O(n) | O(1) |
| fd 上限 | 1024 | 无 | 无 |
| 触发 | 水平 | 水平 | 水平 + 边缘 |

**追问**：边缘触发要注意什么？必须配非阻塞 IO，且一次读到 `EAGAIN`，否则会丢事件。

**加分**：能说出 `epoll` 用红黑树存 fd、就绪链表返回，避免每次全量遍历。

### Q5 粘包 ★★★

TCP 是字节流，没有消息边界。解决：长度前缀、固定分隔符、定长。

**追问**：长度前缀要注意什么？限制最大长度，防止恶意包导致内存爆炸。

### Q6 线程同步 ★★★

互斥锁、条件变量、读写锁、信号量、自旋锁。

**追问**：条件变量为什么要配互斥锁？检查条件和等待必须原子，否则会丢唤醒。

**加分**：能说出“用 `while` 而不是 `if` 检查条件，防止虚假唤醒”。

## 二、内核与驱动

### Q7 字符设备驱动骨架 ★★★

```c
static const struct file_operations fops = {
    .owner = THIS_MODULE,
    .open  = my_open,
    .read  = my_read,
    .write = my_write,
    .unlocked_ioctl = my_ioctl,
};
```

注册：`register_chrdev` 或 `alloc_chrdev_region` + `cdev_add`。

**追问**：`copy_to_user` 为什么不能直接解引用？用户地址不可信，可能缺页或恶意。

**追问**：`ioctl` 的命令号怎么定义？用 `_IOR` / `_IOW` 宏，编码方向、大小、类型、序号。

### Q8 probe 没被调用 ★★★

```text
1. dmesg 有没有报错
2. 设备树的 compatible 和 of_match_table 是否一致
3. 设备树节点 status 是否 okay
4. 驱动是否编进内核 / 模块是否加载
5. /sys/bus/platform/devices 里有没有这个设备
```

**加分**：能说出“probe 返回 `-EPROBE_DEFER` 会延后重试，常用于依赖的资源还没就绪”。

### Q9 设备树 ★★★

```text
&i2c1 {
    status = "okay";
    sensor@48 {
        compatible = "vendor,sensor";
        reg = <0x48>;
    };
};
```

**追问**：`reg` 的含义？I2C 设备是地址，platform 设备是寄存器基址 + 长度。

**追问**：怎么验证设备树生效？`/proc/device-tree` 下看节点，或 `dmesg` 看解析日志。

### Q10 platform 框架 ★★

把“设备”和“驱动”分离：设备由设备树描述，驱动注册 `platform_driver`，总线负责匹配。

**追问**：和字符设备的区别？platform 是总线模型，字符设备是用户接口，两者常配合使用。

### Q11 并发与同步 ★★★

| 机制 | 能睡眠 | 场景 |
| --- | --- | --- |
| 自旋锁 | 否 | 中断上下文、短临界区 |
| 互斥锁 | 是 | 进程上下文、长临界区 |
| 原子操作 | 否 | 单个计数 |
| RCU | 否（读侧） | 读多写少 |

**追问**：中断里为什么不能用互斥锁？会睡眠，中断上下文不允许。

**追问**：`spin_lock_irqsave` 为什么要关本地中断？防止中断处理函数在同一 CPU 上死锁。

### Q12 中断处理 ★★★

上半部（硬中断）做最少的事，下半部（softirq / tasklet / workqueue）做耗时处理。

**追问**：workqueue 和 tasklet 的区别？workqueue 在进程上下文，可以睡眠。

## 三、调试

### Q13 oops 怎么定位 ★★★

```text
1. 从日志拿 PC 值
2. addr2line -e vmlinux <PC>
3. 看调用栈和寄存器
4. 判断是空指针、越界还是竞态
```

**追问**：没有 vmlinux 怎么办？用 `System.map` 找符号，或开 `CONFIG_DEBUG_INFO` 重新编译。

### Q14 内存泄漏 ★★★

- `kmemleak` 扫描未释放的分配
- `/proc/meminfo` 和 `slabinfo` 看增长
- 自己封装分配函数加计数

**追问**：用户态泄漏怎么查？`valgrind`、`AddressSanitizer`、`/proc/<pid>/maps` 看映射增长。

### Q15 系统卡死 ★★

- `sysrq` 导出所有 CPU 栈（`echo l > /proc/sysrq-trigger`）
- 看是否在等锁、等 IO
- `hung_task` 超时日志
- `perf` 看热点

### Q16 strace 怎么用 ★★

```bash
strace -f -T -tt -p <pid>
```

看进程卡在哪个系统调用、每次调用耗时多少。

**追问**：`strace` 会影响性能吗？会，每次系统调用都要陷入内核，只适合排查不适合压测。

## 四、BSP 与启动

### Q17 启动流程 ★★★

```text
ROM → SPL → u-boot → kernel → initramfs / rootfs → init
```

**追问**：u-boot 做了什么？初始化 DDR、加载内核和设备树、传 `bootargs`、跳转。

### Q18 交叉编译 ★★

在 x86 上编译出 ARM 可执行文件，需要对应的工具链（`arm-linux-gnueabihf-gcc`）。

**追问**：动态库怎么处理？要么把库一起拷到板子，要么静态链接。

### Q19 根文件系统 ★★

三种形式：initramfs（内存）、NFS（网络，开发期方便）、Flash（量产）。

**追问**：为什么开发期用 NFS？改完直接生效，不用每次烧写。

### Q20 板子起不来怎么查 ★★★

```text
1. 量电源、看时钟
2. 串口有没有输出 → 判断 u-boot 是否跑起来
3. 波特率对不对
4. 引导介质对不对（SD / eMMC / SPI Flash）
5. DDR 初始化是否成功
```

## 五、场景题

### S1 驱动加载后设备没反应 ★★★

```text
1. dmesg 看 probe 是否成功
2. 设备树 compatible 是否匹配
3. 寄存器读写是否正常（devmem 或调试打印）
4. 时钟、复位、电源是否使能
5. 用示波器看总线有没有波形
```

### S2 系统运行几天后 OOM ★★★

```text
1. /proc/meminfo 确认是泄漏还是缓存
2. kmemleak 或 slabinfo 找增长点
3. 定位到模块，看是否漏 kfree
4. 加引用计数检查
```

### S3 应用偶发卡住 ★★

```text
1. strace 看卡在哪个 syscall
2. gdb attach 看线程栈
3. 看是否死锁（多个线程互相等锁）
4. 看是否等 IO 超时
```

### S4 内核 panic ★★★

```text
1. 保存完整日志（串口 / pstore）
2. 看 panic 前的 oops 和调用栈
3. addr2line 定位
4. 判断是驱动 bug、内存越界还是硬件问题
```

## 复习方法

1. 每个问题都往下追问两层，答不上就是缺口
2. 场景题说排查顺序，不要直接给结论
3. 准备一个从应用层查到内核层的完整案例
4. 在真板子上复现至少一次 oops 并定位
