---
title: 性能分析
description: "用 perf、ftrace、strace 和 valgrind 定位启动慢、卡顿、内存泄漏与 CPU 跑满，按“先量再改”的顺序组织。"
type: knowledge
stage: 3
level: 3
tags: [性能, perf, ftrace, strace, 内存泄漏]
platform: Linux ARM32 / ARM64 / x86
software: Linux 6.6 LTS、perf、ftrace、strace、ASan / Valgrind
refs: Linux perf wiki、内核 ftrace 文档、Valgrind 与 ASan 文档
verified: 2026-12
status: 理论说明
limits: 嵌入式板卡是否支持 perf/ftrace 取决于内核配置、PMU 和调试符号
---
# 性能分析

## 要解决的问题

“系统慢”“启动要 40 秒”“跑几天内存就满了”——这类问题靠读代码几乎找不到答案。性能问题的默认解法是**先测量，再定位，最后才改**，跳过测量直接优化，八成会优化错地方。

这一页按四类问题组织：启动慢、运行时卡顿、CPU 跑满、内存泄漏。

## 前置知识

[Linux 系统编程](./system-programming) 与 [调试与排错](./debug)。

## 必须掌握

- 启动时间的分段测量（bootloader / 内核 / init / 应用）
- `ftrace` 的 function、function_graph、事件三种用法
- `perf` 的采样与火焰图
- `strace` 与 `ltrace` 的分工
- 内存泄漏与内存碎片的区别
- 一次完整的“从现象到根因”的分析流程

## 一、启动慢

### 先分段

不知道时间花在哪一段，优化就是猜。先加时间戳：

```text
上电         → bootloader 开始
bootloader   → 内核解压、传参
内核         → 挂载根文件系统、init
init         → 拉起服务
应用         → 自己初始化
```

**bootloader 段**：多数 U-Boot 会打印 `Trying to boot from...`，加 `bootdelay=0` 能省 1–3 秒，这是最容易拿到的收益。

**内核段**：打开 `initcall_debug` 和 `printk.time`：

```text
console=ttyS0,115200 initcall_debug printk.time=1 loglevel=7
```

启动日志里每一行会带 `[ 0.123456]` 时间戳，直接看出哪个 initcall 耗时。

**init 段**：用 `systemd-analyze`：

```bash
systemd-analyze                # 总耗时分解
systemd-analyze blame          # 各服务耗时排序
systemd-analyze critical-chain # 关键路径
```

**关键路径比总耗时更重要**：`blame` 里耗时最长的服务如果不在关键路径上，优化它没有意义。

### 应用段

应用自己的初始化，用 `clock_gettime(CLOCK_MONOTONIC)` 在各阶段打点：

```c
static struct timespec t0;

void mark(const char *name) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    long ms = (t.tv_sec - t0.tv_sec) * 1000 + (t.tv_nsec - t0.tv_nsec) / 1000000;
    fprintf(stderr, "[%5ld ms] %s\n", ms, name);
}
```

**注意用 `CLOCK_MONOTONIC`**，`CLOCK_REALTIME` 会被 NTP 调整，测出来的时间可能为负。

## 二、ftrace

ftrace 是内核自带的追踪器，不需要额外装东西，开销比 perf 低。

### 三种用法

```text
function        ：记录每个内核函数调用（开销大，只适合短时间抓）
function_graph  ：记录调用树和每个函数的耗时
event           ：记录内核事件（调度、中断、块 I/O），开销小
```

### 找“谁把 CPU 占住了”

```bash
cd /sys/kernel/debug/tracing
echo 0 > tracing_on
echo function_graph > current_tracer
echo 1 > tracing_on
# 运行可疑操作
echo 0 > tracing_on
cat trace | head -100
```

输出是缩进的调用树，每个函数后面有耗时（`us`），**直接看出哪个函数是热点**。

### 找“延迟尖峰”

调度延迟、中断关断时间这类问题，用事件追踪更合适：

```bash
# 追踪调度切换，看谁抢了 CPU
echo 1 > events/sched/sched_switch/enable

# 追踪中断开关
echo 1 > events/irq/enable

# 只抓耗时超过 100us 的块 I/O
echo 1 > events/block/block_rq_issue/enable
```

**`function_graph` 的坑**：它会追踪所有函数，开销可能达到 2–5 倍。抓几十毫秒还可以，抓几秒会让系统行为完全失真。

### 一个实用组合：找启动时的长延迟

```bash
trace-cmd record -p function_graph -g do_initcalls &
trace-cmd report | sort -k2 -n | tail -20
```

`trace-cmd` 是 ftrace 的封装，输出更容易读。

## 三、perf

### 采样

```bash
# 对进程采样 10 秒，看热点函数
perf record -g -p $(pidof myapp) -- sleep 10
perf report

# 统计某段时间的上下文切换
perf stat -e context-switches,cpu-migrations,page-faults -p $(pidof myapp) sleep 5
```

### 火焰图

```bash
perf record -F 99 -g -p $(pidof myapp) -- sleep 30
perf script > out.perf
stackcollapse-perf.pl out.perf > out.folded
flamegraph.pl out.folded > flame.svg
```

火焰图看两件事：

- **宽度**：占 CPU 的比例，最宽的就是热点
- **高度**：调用栈深度，高而窄说明路径深但有优化空间

**常见误读**：看到某个函数很宽就直接改它。要看它是不是“被调用得多”而不是“自己慢”——火焰图里自己的开销在栈顶，被调用的开销在下面。

### perf 在嵌入式上的限制

```text
1. 需要内核打开 CONFIG_PERF_EVENTS
2. 多数 ARM 板子没有 PMU 驱动，只能用 software 事件（cpu-clock、task-clock）
3. 交叉编译的 perf 要用板子对应的内核源码
```

如果 perf 用不了，退回 ftrace 的 `function_graph`，精度差一点但够用。

## 四、strace 与 ltrace

### 分工

| 工具 | 追踪 | 开销 | 适用 |
| --- | --- | --- | --- |
| `strace` | 系统调用 | 高（10–100 倍） | 找“卡在哪个 syscall” |
| `ltrace` | 库函数调用 | 很高 | 找“哪个库函数慢” |

### 典型用法

```bash
# 只追踪文件相关调用
strace -e trace=openat,read,write,close ./app

# 统计每个 syscall 的次数和耗时
strace -c ./app

# 追踪并显示时间戳
strace -tt -T ./app

# 只追踪子进程
strace -f ./app
```

**最实用的是 `-c`**：一眼看出哪个 syscall 被调了几万次，通常就是性能问题的来源（比如循环里反复 `open` 配置）。

### 一个真实例子

```text
% time     seconds  usecs/call     calls    errors syscall
------ ----------- ----------- --------- --------- ----------------
 78.42    1.234567          12    102400           read
 12.10    0.190456          19     10000           openat
```

`read` 调用 10 万次、`openat` 1 万次——说明程序在循环里反复打开文件，改成打开一次缓存住就能解决。

## 五、内存问题

### 泄漏与碎片的区别

| 现象 | 泄漏 | 碎片 |
| --- | --- | --- |
| 表现 | 内存单调增长，不释放 | 总量够但分配失败 |
| 工具 | valgrind、ASan | 自己统计各尺寸的分配次数 |
| 修复 | 补 free | 换内存池、固定尺寸分配 |

**区分方法**：连续跑 72 小时，看 `VmRSS` 是否单调上升。上升是泄漏，稳定但 `malloc` 失败是碎片。

### valgrind

```bash
valgrind --leak-check=full --show-leak-kinds=all ./app
```

**嵌入式上的现实**：valgrind 需要完整 libc 和动态链接器，很多裁剪过的系统跑不起来。替代方案：

```c
/* 自己包一层，统计分配 */
static size_t total_alloc;
void *my_malloc(size_t n) { total_alloc += n; return malloc(n); }
void my_free(void *p) { free(p); }

#define malloc(n) my_malloc(n)   /* 只在调试构建里这样干 */
```

### ASan

```bash
gcc -fsanitize=address -g app.c -o app
```

ASan 能抓越界、use-after-free、泄漏，开销约 2 倍，**比 valgrind 轻得多**。交叉编译时要注意：需要目标平台的 libasan。

### 内核侧

```text
KASAN        ：内核内存错误
kmemleak     ：内核内存泄漏
slabtop      ：看 slab 占用
```

## 六、一次完整分析

以“设备跑三天后变慢”为例：

```text
1. 先确认现象：top 看是 CPU 高还是内存高
2. CPU 高 → perf top 看热点；内存高 → 看 VmRSS 趋势
3. 如果是 sys 态高 → strace -c 看 syscall 分布
4. 如果是内核函数 → ftrace function_graph
5. 定位到具体函数后，再看代码
6. 改完用同样的方法复测，确认指标真的降了
```

**第 6 步最容易省掉**，但“改完没变快”是常态，必须用同一套测量方法对比。

## 七、可复现的基准测试

“优化后快了 30%”如果没有环境、负载和统计方法，等于没说。一个可复现的基准至少包含五部分：

1. **环境**：CPU 型号、核心数、内存、内核版本、编译器和优化选项、CPU 频率策略
2. **负载**：固定输入、固定并发、固定运行时长，脚本可一键重跑
3. **预热**：先跑 30 秒丢弃，避免 page cache 和频率爬升影响
4. **重复**：至少 10 次，报告 P50/P95/P99，不只报平均值
5. **原始数据**：每次运行的 CSV 和 perf 统计，和结论一起提交

一个最小例子：测试「字符串解析」函数的吞吐和尾延迟。

```bash
#!/bin/sh
set -eu
CPU=${CPU:-2}
for i in $(seq 1 10); do
    taskset -c "$CPU" ./bench --seconds 30 --warmup 5 \
        --csv "raw/run-$i.csv"
done
```

程序内部用 `clock_gettime(CLOCK_MONOTONIC)` 记录每次操作的耗时，排序后输出：

```c
int cmp_u64(const void *a, const void *b)
{
    uint64_t x = *(const uint64_t *)a, y = *(const uint64_t *)b;
    return (x > y) - (x < y);
}

void report(uint64_t *ns, size_t n)
{
    qsort(ns, n, sizeof(*ns), cmp_u64);
    printf("n=%zu p50=%llu p95=%llu p99=%llu max=%llu\n",
           n,
           (unsigned long long)ns[n * 50 / 100],
           (unsigned long long)ns[n * 95 / 100],
           (unsigned long long)ns[n * 99 / 100],
           (unsigned long long)ns[n - 1]);
}
```

同时采集 CPU 侧指标：

```bash
perf stat -e cycles,instructions,cache-misses,context-switches \
    taskset -c 2 ./bench --seconds 30
```

报告模板：

| 字段 | 示例 |
| --- | --- |
| 硬件 | Raspberry Pi 4B，Cortex-A72 4 核，4GB |
| 内核 | 6.6.31-v8+，`performance` governor |
| 编译 | GCC 12.2，`-O2 -g`，静态链接 |
| 负载 | 1KB JSON，单线程，30 秒 |
| 结果 | 12.4k ops/s，P50 78us，P95 96us，P99 142us |
| 对照 | 优化前 9.1k ops/s，P99 310us |

注意固定 CPU 频率、绑核、关闭后台服务；Wi-Fi、日志、温度都会让尾延迟漂移。测完把脚本、原始 CSV 和 `perf stat` 输出一起提交，别人才能复现。

## 八、最小验证

```text
1. 用 initcall_debug 抓一次启动，找出最慢的三个 initcall
2. 用 systemd-analyze blame 排出服务耗时，识别关键路径
3. 用 function_graph 抓一次“读文件”的调用树
4. 用 strace -c 统计一个程序，找出调用次数最多的 syscall
5. 故意写一个泄漏程序，用 VmRSS 趋势证明能发现它
6. 故意写一个热点循环，用 perf record 找出它
```

## 九、常见错误与排查

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| perf 报 `Permission denied` | `perf_event_paranoid` 限制 | `echo -1 > /proc/sys/kernel/perf_event_paranoid` |
| ftrace 目录不存在 | 内核没开 `CONFIG_FUNCTION_TRACER` | 重新配置内核 |
| `function_graph` 抓到一半就断 | 缓冲区太小 | 调大 `buffer_size_kb` |
| strace 把程序拖到卡死 | 开销太大 | 只追踪必要 syscall，或改 `-c` 统计 |
| valgrind 跑不起来 | 缺 libc / 动态链接器 | 用 ASan 或在完整系统上测 |
| 优化后没变快 | 优化错了地方 / 测量方法不一致 | 先测量，改完用同样方法对比 |
| 启动时间波动大 | 没固定 CPU 频率 / 有并发服务 | 固定频率，用多次取中位数 |
| 内存缓慢增长但不是泄漏 | 缓存或 slab 未回收 | 看 `/proc/meminfo` 的 `Cached` 和 `SReclaimable` |

## 十、验收

- [ ] 能把启动时间拆成四段并分别测量
- [ ] 能用 `initcall_debug` 找出最慢的内核初始化
- [ ] 能用 `systemd-analyze critical-chain` 说清关键路径
- [ ] 能用 `function_graph` 抓一条调用树并读出耗时
- [ ] 能用 `strace -c` 找出 syscall 热点
- [ ] 能区分内存泄漏与碎片，并说清各自的验证方法
- [ ] 完成一次“测量 → 定位 → 修改 → 复测”的完整闭环
- [ ] 能给出一次带 P50/P95/P99、环境记录和原始数据的基准报告

## 关联章节

- [Linux 系统编程](./system-programming)：被分析的程序长什么样
- [调试与排错](./debug)：HardFault、栈溢出这类崩溃问题
- [嵌入式 Linux](./embedded-linux)：内核配置与裁剪
- [初始化系统与启动优化](./systemd)：启动时间是性能分析的第一个战场
- [网络与物联网接入](./network)：长跑之后的内存与连接泄漏
- [故障排查专题](./troubleshooting)：从现象出发的九类真实故障证据链
- [调试工具速查与学习资料](./toolbox)：perf、ftrace、strace、抓包与 GPU 工具命令
