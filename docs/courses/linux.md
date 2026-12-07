---
title: Linux 系统课
description: "16 讲从命令行走到驱动：文件与进程、线程同步、IPC、epoll、网络、交叉编译、根文件系统、字符设备、设备树、platform、中断并发、调试与性能。"
type: guide
stage: 3
level: 3
tags: [课程, Linux, 驱动, 系统编程]
---
# Linux 系统课

## 课程说明

16 讲，建议 10–14 周。前半程在普通 Linux 上跑，后半程需要一块能跑 Linux 的开发板（树莓派、全志、i.MX6 都行）。

**主线教材**：没有一本能覆盖全部。按主题分配：

| 主题 | 主教材 |
| --- | --- |
| 系统编程 | [The Linux Programming Interface](https://man7.org/tlpi/)（TLPI，权威且细） |
| 操作系统原理 | [Operating Systems: Three Easy Pieces](https://pages.cs.wisc.edu/~remzi/OSTEP/)（免费） |
| 内核与驱动 | [Linux Kernel Labs](https://linux-kernel-labs.github.io/refs/heads/master/index.html) · [LKMPG](https://sysprog21.github.io/lkmpg/) |
| 内核 API | [内核官方文档](https://docs.kernel.org/) |
| 嵌入式构建 | [Bootlin 培训材料](https://bootlin.com/docs/) · [Buildroot 手册](https://buildroot.org/) |
| 中文视频 | [100ask 韦东山](https://www.100ask.net/) · [正点原子 Linux](http://www.openedv.com/docs/boards/arm-linux/index.html) · [野火 Linux](https://doc.embedfire.com/linux/imx6/linux_base/zh/latest/index.html) |

**工具书**：`man 2` 查系统调用，`man 3` 查库函数，`man 7` 查概念。会用 man 比多读一本书更重要。

## 课前准备

- 一台能装 Linux 的电脑或虚拟机（Ubuntu 22.04 即可）
- 会基本的 `cd / ls / cat / grep / chmod`，不会也没关系，第 1 讲补
- 一块 Linux 开发板，第 9 讲之后要用
- 一个串口模块，能看到板子的启动日志

## 第 1 讲 · 命令行与环境

**目标**：不靠图形界面完成日常操作，能看懂一个陌生的目录结构。

**资料**：`man 1` 各命令；[The Linux Command Line](https://linuxcommand.org/tlcl.php)（免费书，前 4 章）；[TLDP 入门](https://tldp.org/LDP/intro-linux/html/index.html)。

**关键问题**

- 硬链接和软链接的区别？删掉原文件后各自还能用吗？
- `PATH` 是什么？为什么 `./a.out` 能运行而 `a.out` 不行？
- 管道的本质是什么？`ps aux | grep x` 中间发生了什么？

**动手**：只用命令行完成：找出当前目录下 7 天内修改过的、大于 1MB 的文件，按大小排序，输出前 10 个。

**验收**：能一条命令写出来，并解释每个参数。

## 第 2 讲 · 文件 IO 与权限

**目标**：理解「一切皆文件」，能用系统调用读写文件。

**资料**：TLPI 第 4–5 章；`man 2 open read write lseek`。

**关键问题**

- `open` 的 `O_SYNC`、`O_APPEND`、`O_TRUNC` 各自解决什么问题？
- 文件描述符是什么？为什么默认从 3 开始？
- 缓冲区（用户态）和页缓存（内核态）各在哪一层？

**动手**：分别用标准库 `fwrite` 和系统调用 `write` 写 100MB 数据，比较耗时；再加 `O_SYNC` 测一次，解释差异。

**验收**：能说清「为什么 `printf` 之后立刻断电会丢数据」。

## 第 3 讲 · 进程与 fork

**目标**：能解释一次 `fork` 之后内存发生了什么。

**资料**：TLPI 第 24–26 章；OSTEP 第 5–6 章。

**关键问题**

- 写时复制（COW）省了什么？什么时候才真正复制？
- `fork` 之后子进程继承了哪些东西，哪些不继承？
- 孤儿进程和僵尸进程的区别，各自怎么处理？

**动手**：写一个程序 `fork` 出子进程，父子各改同一个全局变量，打印地址和值。再用 `ps` 观察僵尸进程，用 `wait` 回收。

**验收**：能画出 `fork` 前后页表的差异，并解释为什么地址相同但值不同。

## 第 4 讲 · exec 与进程生命周期

**目标**：理解 `fork + exec` 的组合为什么是 Unix 的核心设计。

**资料**：TLPI 第 27 章；`man 3 exec`。

**关键问题**

- `exec` 替换了哪些东西？文件描述符会被关闭吗？
- 为什么 `system()` 不推荐在服务里用？
- 环境变量怎么传递？`PATH` 查找是谁做的？

**动手**：写一个简易 shell，支持 `ls`、`cd`、`exit`，用 `fork + exec + waitpid` 实现外部命令，`cd` 必须用 `chdir` 而不能 fork。

**验收**：能解释为什么 `cd` 不能放在子进程里执行。

## 第 5 讲 · 线程与同步

**目标**：写出正确的多线程程序，不出现竞态。

**资料**：TLPI 第 29–30 章；OSTEP 第 26–28 章。

**关键问题**

- 线程共享什么、独享什么？
- 互斥量和自旋锁的取舍？
- 条件变量为什么必须配合 `while` 而不是 `if`？

**动手**：写一个生产者消费者，用互斥量加条件变量实现。先用 `if` 判断条件，制造虚假唤醒，观察崩溃；再改成 `while`。

**验收**：能复现一次虚假唤醒，并说明 `while` 如何防住。

## 第 6 讲 · 五种 IPC

**目标**：能根据场景选出正确的进程间通信方式。

**资料**：TLPI 第 43–55 章；[Linux Kernel Labs](https://linux-kernel-labs.github.io/refs/heads/master/index.html) 的 IPC 实验。

**关键问题**

- 管道、消息队列、共享内存、信号量、socket 各自的开销和限制？
- 共享内存为什么必须配同步机制？
- Unix domain socket 和 TCP socket 的区别，什么时候更快？

**动手**：用共享内存加信号量实现两个进程传 1MB 数据，和用管道传同样数据比耗时。

**验收**：能给出「数据量、延迟、跨机器」三个维度下的选型表。

## 第 7 讲 · 信号

**目标**：正确处理信号，不被默认行为坑。

**资料**：TLPI 第 20–22 章；`man 7 signal`。

**关键问题**

- 哪些函数可以在信号处理函数里安全调用？
- 为什么信号处理里通常只置标志或写 self-pipe？
- `SIGKILL` 和 `SIGSTOP` 为什么捕不到？

**动手**：写一个程序，收到 `SIGINT` 时不退出而是打印计数；再故意在处理函数里调 `printf`，观察偶发卡死。

**验收**：能用 self-pipe 把信号接入 `select`／`poll` 循环。

## 第 8 讲 · I/O 多路复用与 epoll

**目标**：写出一个能处理上千连接的服务器。

**资料**：TLPI 第 63 章；`man 7 epoll`。

**关键问题**

- `select`、`poll`、`epoll` 的复杂度差异在哪？
- 水平触发（LT）和边缘触发（ET）的区别？ET 为什么必须配非阻塞？
- 惊群问题是什么？

**动手**：用 epoll + ET 写一个 echo 服务器，用 `ab` 或自己写的压测客户端打 1000 并发。改回 LT 再测一次，比较 CPU 占用。

**验收**：能解释 ET 模式下漏读一个字节会导致什么。

## 第 9 讲 · 网络编程基础

**目标**：理解 TCP 连接的建立、收发与关闭。

**资料**：TLPI 第 56–61 章；[OSTEP](https://pages.cs.wisc.edu/~remzi/OSTEP/) 网络章节。

**关键问题**

- 三次握手和四次挥手，各自解决了什么？
- `TIME_WAIT` 为什么存在？大量出现说明什么？
- 半包和粘包的本质是什么？怎么处理？

**动手**：抓一次完整的 TCP 交互（`tcpdump` 或 Wireshark），标出每个包的作用；再写一个带长度前缀的协议解析器。

**验收**：能对着抓包解释「为什么服务端读到的是两个包合在一起」。

## 第 10 讲 · 交叉编译与工具链

**目标**：把程序编到板子上跑，不再被 `No such file or directory` 卡住。

**资料**：[Bootlin Embedded Linux 培训](https://bootlin.com/training/embedded-linux/)；本站 [交叉编译与工具链](./../roadmap/toolchain)。

**关键问题**

- 三元组 `arm-linux-gnueabihf` 每一段是什么意思？
- sysroot 里装了什么？为什么混用主机的库会出问题？
- 静态链接和动态链接各适合什么场景？

**动手**：交叉编译一个 hello world，分别静态和动态链接，放到板子上跑。用 `readelf -l` 找出动态版本依赖的解释器路径。

**验收**：能解释「文件明明存在却提示 No such file」的真实原因。

## 第 11 讲 · 根文件系统与构建

**目标**：自己做出一份能启动的根文件系统。

**资料**：[Buildroot 手册](https://buildroot.org/)；[Linux From Scratch](https://www.linuxfromscratch.org/lfs/)（理解组成，不必全做）。

**关键问题**

- 一个能启动的根文件系统最少需要哪些目录和文件？
- BusyBox 是什么？它和普通 coreutils 的区别？
- init 进程怎么决定启动哪些服务？

**动手**：用 Buildroot 给板子生成镜像，能启动、能登录、能联网。再手工裁掉一个不需要的包，对比镜像大小。

**验收**：能列出镜像里每个顶层目录的用途。

## 第 12 讲 · 内核模块基础

**目标**：写出第一个能加载、能卸载的模块。

**资料**：[LKMPG](https://sysprog21.github.io/lkmpg/) 前 3 章；[内核文档](https://docs.kernel.org/)。

**关键问题**

- `insmod` 和 `modprobe` 的区别？
- 模块的 `__init`／`__exit` 标记有什么用？
- 内核模块出错为什么常常直接 oops 而不是返回错误码？

**动手**：写一个打印 `hello` 的模块，加载后用 `dmesg` 看输出，卸载再看一次。故意在 `init` 里访问空指针，观察 oops 信息。

**验收**：能从 oops 信息里读出出错函数和偏移。

## 第 13 讲 · 字符设备驱动

**目标**：写一个能被 `read`／`write` 的字符设备。

**资料**：[Linux Kernel Labs](https://linux-kernel-labs.github.io/refs/heads/master/index.html) 字符设备实验；[LDD3](https://lwn.net/Kernel/LDD3/) 第 3 章（老但经典）。

**关键问题**

- `file_operations` 里哪些回调是必须实现的？
- `copy_to_user` 为什么不能用 `memcpy` 代替？
- 主设备号和次设备号各标识什么？

**动手**：写一个字符设备，`write` 存数据、`read` 取数据，用 `echo` 和 `cat` 验证。再加一个 `ioctl` 清空缓冲区。

**验收**：能说清一次 `read` 从用户态到驱动再返回的完整路径。

## 第 14 讲 · 设备树

**目标**：用设备树描述硬件，让驱动自动匹配。

**资料**：[内核文档 devicetree](https://docs.kernel.org/);[Device Tree 规范](https://www.devicetree.org/)。

**关键问题**

- `compatible` 是怎么匹配到驱动的？
- `reg`、`interrupts`、`status` 各自的作用？
- 设备树编译后放在哪？运行时怎么查看？

**动手**：在设备树里加一个 I2C 传感器节点，用 `cat /proc/device-tree/...` 确认内核读到了。改错 `compatible` 再试，观察 `probe` 不执行。

**验收**：能解释「设备树改了但驱动没反应」的三种可能原因。

## 第 15 讲 · platform 框架与中断并发

**目标**：写出符合内核模型的 platform 驱动。

**资料**：[内核文档 driver-api](https://docs.kernel.org/driver-api/index.html)；[Bootlin 内核培训](https://bootlin.com/training/kernel/)。

**关键问题**

- platform 驱动为什么要把 `probe` 和资源获取分开？
- 中断上下文为什么不能睡眠？哪些锁能用？
- 上半部和下半部（tasklet／workqueue）怎么选？

**动手**：把第 13 讲的字符设备改成 platform 驱动，资源从设备树取。再加一个 GPIO 中断，用 workqueue 处理。

**验收**：能用 `cat /proc/interrupts` 确认中断触发次数。

## 第 16 讲 · 调试与性能

**目标**：出问题时能定位，而不是重启试试。

**资料**：本站 [性能分析](./../roadmap/profiling) · [初始化系统与启动优化](./../roadmap/systemd)；[perf wiki](https://perf.wiki.kernel.org/)。

**关键问题**

- `dmesg`、`journalctl`、`/proc`、`/sys` 各查什么？
- `perf top` 和 `perf record` 的区别？
- 内存泄漏和内存碎片的判断方法有什么不同？

**动手**：写一个故意泄漏内存的程序，用 `valgrind` 或 ASan 找出来；再对一个程序做 `perf record` + 火焰图，找出最热的函数。

**验收**：能完成一次「测量 → 定位 → 修改 → 复测」的完整闭环，并给出前后数据。

## 结课项目

做一个「Linux 数据网关」，必须包含：

- 串口采集（自定义帧协议，带 CRC）
- 多线程或 epoll 架构，能同时处理串口和网络
- MQTT 或 TCP 上报，断网时本地缓存、恢复后补传
- 一个字符设备驱动，暴露设备状态给用户态
- systemd 服务，开机自启、异常重启
- 用 perf 或 ftrace 做过一次性能测量，并写出结论

**验收**

- [ ] 拔网线 30 秒后自动重连，数据不丢
- [ ] 连续运行 72 小时内存不增长
- [ ] 能画出从串口中断到网络发送的完整数据流
- [ ] 能说清驱动里每一处锁的必要性
- [ ] 能用一条命令看到服务当前状态和最近日志

## 常见问题

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 程序在板子上提示 No such file | 动态链接器路径不存在 | `readelf -l` 查 interpreter，静态编译或对齐 sysroot |
| 驱动 probe 不执行 | `compatible` 不匹配 | 设备树字符串必须与驱动完全一致 |
| 模块加载报版本不符 | 内核与模块不是同一次编译 | 用同一个 build 目录 |
| epoll ET 模式 CPU 100% | fd 没设非阻塞 | 加 `O_NONBLOCK` |
| 多线程偶发数据错乱 | 缺锁或锁顺序不一致 | 统一加锁顺序，用工具检测 |
| 服务开机不启动 | 没 `systemctl enable` | 检查 `WantedBy` 与 `is-enabled` |
| 启动慢但找不到原因 | 只看 blame 没看关键路径 | 用 `systemd-analyze critical-chain` |

## 关联章节

- [嵌入式 Linux](./../roadmap/embedded-linux)：全景与最小可用流程
- [Linux 系统编程](./../roadmap/system-programming)：进程、IPC、epoll 的浓缩版
- [Linux 驱动开发](./../roadmap/linux-driver)：字符设备、设备树、platform
- [交叉编译与工具链](./../roadmap/toolchain)：工具链与 sysroot
- [初始化系统与启动优化](./../roadmap/systemd)：服务管理与开机提速
- [性能分析](./../roadmap/profiling)：perf、ftrace、strace
