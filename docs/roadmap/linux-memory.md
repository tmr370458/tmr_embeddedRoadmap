---
title: Linux 内存管理
description: "从进程地址空间、页表与缺页，到 mmap、Page Cache、Buddy/SLUB、OOM 和 RSS/PSS：一套能定位内存异常的实践路径，附可复现的 smaps 实验。"
type: knowledge
stage: 3
level: 3
tags: [Linux, 内存管理, mmap, Page Cache, OOM]
---
# Linux 内存管理

## 要解决的问题

设备跑久了变慢、`free` 看着还有很多内存却分配失败、进程 RSS 一直涨但 valgrind 查不出泄漏——这些问题的答案都不在 `malloc` 里，而在虚拟内存、页缓存和内核分配器里。

这一页按「地址空间 → 缺页 → 映射 → 缓存 → 分配器 → 观测」的顺序，把定位内存异常所需的最小知识串起来。

## 前置知识

[Linux 系统编程](./system-programming) 的进程与文件 I/O，以及 [Linux 驱动开发](./linux-driver) 的内核态概念。

## 必须掌握

- 进程地址空间的布局与 VMA
- 页表、TLB、缺页异常的三条路径
- `brk` 与 `mmap` 的区别，匿名页与文件映射
- Page Cache、脏页与 writeback
- Buddy 分配器与 SLUB
- OOM killer 与 memory cgroup
- RSS、PSS、USS 的区别，以及 `smaps` 怎么读

## 一、进程地址空间

每个进程看到的是一段连续的虚拟地址，内核用 VMA（`vm_area_struct`）描述「哪一段可读、可写、可执行、映射到哪个文件」：

```text
高地址
┌──────────────┐
│   栈（向下长） │
├──────────────┤
│ mmap 区       │  ← 共享库、文件映射、大块 malloc
├──────────────┤
│   堆（向上长） │  ← brk
├──────────────┤
│ .bss / .data  │
├──────────────┤
│ .text / .rodata│
└──────────────┘
低地址
```

查看方式：

```bash
cat /proc/$PID/maps          # 每行一个 VMA
cat /proc/$PID/smaps         # 每个 VMA 的 RSS/PSS/Shared/Clean/Dirty
pmap -x $PID                 # 更易读的汇总
```

**常见误判**：`maps` 里的地址是虚拟地址，大小不等于物理内存占用。一个 `mmap` 了 1GB 文件但只读了几页的进程，RSS 可能只有几 MB。

### RSS、PSS 与 Page Cache 不是一回事

- **普通 `read()` 的 Page Cache**：属于全局页缓存，通常不计入调用进程的 RSS，只在 `free`/`meminfo` 的 Cached 里看到
- **文件映射页（`mmap`）**：进程访问并驻留的文件页会计入该进程的 RSS；多进程共享时，RSS 会重复计算，PSS 会按共享进程数分摊
- **匿名页**：堆、栈、`malloc` 得到并触碰过的页，计入 RSS；`fork` 后写时复制才变成私有页
- **分配器保留内存**：`free()` 之后 glibc 不一定会还给内核，RSS 不降但不算泄漏，看 `smaps` 的 `Heap` 和 `malloc_info()`

`smaps` 里最有用的是 `Anonymous`、`Private_Dirty`、`Shared_Clean`、`Pss` 和 `Rss`。判断泄漏看 `Anonymous`/`Private_Dirty` 是否持续单调上升；判断共享成本看 `Pss`；怀疑文件映射看 `Shared_Clean` 和对应文件路径。

## 二、页表、TLB 与缺页

CPU 访问虚拟地址，先查 TLB；TLB 不命中就查页表；页表项不存在或权限不符，触发缺页异常。三条路径要分清：

| 类型 | 触发条件 | 代价 | 典型场景 |
| --- | --- | --- | --- |
| Minor fault | 页在内存里，只是没建立映射 | 低 | 首次访问匿名页、COW |
| Major fault | 页不在内存，要读磁盘 | 高 | 文件映射首次读、换出页 |
| Invalid fault（SIGSEGV） | 地址未映射、权限不符、空指针 | 进程收到 SIGSEGV | 野指针、越界、写只读页 |
| Invalid fault（SIGBUS） | 映射有效但后端无法提供该页 | 进程收到 SIGBUS | 访问超出文件当前长度的映射区、文件被截断、某些架构的非对齐访问 |

`SIGSEGV` 和 `SIGBUS` 不要都叫「段错误」：对文件做 `mmap` 后，如果另一个进程把文件截短，再访问被截掉的页会收到 `SIGBUS`；按页对齐映射后读取超过文件末尾的部分也可能触发它。

观测：

```bash
/usr/bin/time -v ./app        # 看 minor/major page faults
perf stat -e page-faults,minor-faults,major-faults ./app
```

`fork` 之后的写时复制会先产生 minor fault；如果程序大量 major fault，说明它在随机读文件或频繁换页，先查访问模式，不要急着重构算法。

## 三、brk 与 mmap

```c
/* 小对象：glibc 通常用 brk 扩展堆 */
void *p = malloc(128);

/* 大块或文件映射：glibc 通常直接 mmap */
void *q = mmap(NULL, 1 << 20, PROT_READ | PROT_WRITE,
               MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
```

| 维度 | brk | mmap |
| --- | --- | --- |
| 粒度 | 连续堆顶，易碎片 | 按页，可离散 |
| 释放 | 只能从顶部回收 | `munmap` 直接还 |
| 文件映射 | 不支持 | 支持 |
| 典型用途 | 小对象 | 大块、共享、文件 |

文件映射示例：

```c
int fd = open("data.bin", O_RDONLY);
struct stat st;
fstat(fd, &st);
char *p = mmap(NULL, st.st_size, PROT_READ, MAP_PRIVATE, fd, 0);
/* 访问 p[0..st.st_size-1] */
munmap(p, st.st_size);
close(fd);
```

`MAP_SHARED` 的写入会进 Page Cache，`MAP_PRIVATE` 的写入触发 COW，不会改文件。两者都别忘了检查 `MAP_FAILED`。

## 四、Page Cache 与 writeback

Linux 的读写默认都经过 Page Cache：`read` 先查缓存，`write` 先写缓存并标记脏页，再由内核线程回写磁盘。所以：

- `write()` 返回成功，只代表数据进了页缓存，**不代表已经落盘**
- `fsync()` 才把文件数据和元数据刷到持久介质
- `fdatasync()` 只保证数据，不保证不影响读取的元数据

```c
ssize_t n = write(fd, buf, len);   /* 进 Page Cache */
if (n != len) { /* 处理部分写 */ }
if (fsync(fd) != 0) { /* 处理落盘失败 */ }
```

掉电一致性必须靠 `fsync` 加文件系统日志，不能靠「我调用了 write」。数据库和参数存储都是这个道理。

## 五、Buddy 与 SLUB

内核物理页由 Buddy 分配器按 2 的幂管理，小块对象由 SLUB 从 slab 里切：

```bash
cat /proc/buddyinfo          # 各阶空闲页块数量
cat /proc/slabinfo           # 各 slab 缓存的对象数
slabtop -o                   # 按占用排序
```

**碎片**的典型表现：`free` 显示还有很多空闲页，但连续大块分配失败，`buddyinfo` 里高阶块为 0。这时重启只能缓解，根因要查谁在长期持有小页。

用户态看 `malloc` 的碎片，用 `malloc_stats()`、`malloc_info()` 或 `mallinfo2()`；不要拿 `free` 的数值直接判断进程泄漏。

## 六、OOM 与 cgroup

内存不足时，内核先回收 Page Cache，再回收可回收 slab，最后触发 OOM killer。容器里则由 memory cgroup 限制：

```bash
cat /sys/fs/cgroup/memory.max
cat /sys/fs/cgroup/memory.current
cat /sys/fs/cgroup/memory.events      # 看 oom / oom_kill 计数
```

嵌入式设备建议给关键服务设 `MemoryMax`，避免一个进程把整机拖进 OOM；同时给 OOM 打分（`oom_score_adj`）让非关键进程先死。

## 七、可复现实验：RSS、PSS 与缺页

```bash
#!/bin/sh
set -eu
./memdemo & PID=$!
sleep 2
grep -E 'Rss|Pss|Shared_Clean|Private_Dirty' /proc/$PID/smaps | \
    awk '{sum[$1]+=$2} END {for (k in sum) printf "%s %d kB\n", k, sum[k]}'
cat /proc/$PID/stat | awk '{print "minflt=" $10, "majflt=" $12}'
kill $PID
```

让 `memdemo` 依次做四件事：读 100MB 文件、`mmap` 后只读 1MB、`fork` 后写一页、`malloc` 100MB 但不触碰。观察 RSS/PSS 的变化，能直观看到「映射不等于占用」「COW 才产生私有页」。

## 八、常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| `free` 很少但系统正常 | Page Cache 可回收 | 看 `available`，不要看 `free` |
| RSS 涨但无泄漏 | 匿名页、文件映射驻留或分配器保留，不一定是 Page Cache | 看 `smaps` 的 Anonymous/Private_Dirty/Pss，区分映射与 `read` |
| 分配大块失败 | 虚拟地址碎片或 overcommit | 查 `overcommit_memory`、`buddyinfo` |
| `write` 成功但断电丢数据 | 没 `fsync` | 关键路径显式同步 |
| 容器随机被杀 | cgroup 内存上限 | 看 `memory.events`，调上限或修泄漏 |
| major fault 很高 | 随机读文件/换页 | 改访问顺序、加缓存、查内存压力 |

## 九、验收

- [ ] 能画出进程地址空间，并解释 VMA、RSS、PSS 的关系
- [ ] 能区分 minor fault、major fault 和非法访问
- [ ] 能说清 `write` 与 `fsync` 的边界
- [ ] 能用 `smaps` 和 `buddyinfo` 判断泄漏、碎片还是缓存
- [ ] 能完成一次 mmap 文件映射实验并解释 RSS 变化

## 关联章节

- [Linux 系统编程](./system-programming)：`mmap`、文件 I/O 与进程
- [存储与文件系统](./linux-storage)：Page Cache 到块设备的完整路径
- [性能分析](./profiling)：内存与 CPU 的联合定位
