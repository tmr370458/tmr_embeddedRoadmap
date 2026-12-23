---
title: Linux 存储与 I/O
description: "VFS、Page Cache、writeback、fsync、块层、I/O 调度、文件系统日志与掉电一致性：解释 write() 成功为什么不等于落盘，附 iostat 与 tracepoint 实验。"
type: knowledge
stage: 3
level: 3
tags: [Linux, 存储, 文件系统, Page Cache, fsync]
---
# Linux 存储与 I/O

## 要解决的问题

「我 `write` 成功了，为什么断电后文件少了最后几行？」「`dd` 测出来很快，实际业务却卡在 I/O？」「eMMC 明明还有空间，为什么写入延迟突然飙到几秒？」这些问题要从 VFS、Page Cache、块层和设备队列一路看下去。

这一页讲清「一次写」的完整路径，以及怎么用 `iostat`、tracepoint 和掉电实验验证持久化。

## 前置知识

[Linux 内存管理](./linux-memory) 的 Page Cache，[存储与文件系统](./storage) 的 Flash 物理约束。

## 必须掌握

- VFS 与文件描述符、inode、dentry 的关系
- `write` → Page Cache → writeback → 块层 → 设备的路径
- `fsync`、`fdatasync`、`O_SYNC`、`O_DIRECT` 的区别
- 块层、I/O 调度器与设备队列
- 文件系统日志与掉电一致性
- `iostat`、`blktrace`、tracepoint 的用法

## 一、一次 write 走到哪

```text
应用 write(fd, buf, len)
  → VFS：file → inode → address_space
  → 复制到 Page Cache，标记脏页
  → 返回成功（此时还没落盘）
  → 内核 writeback 线程择机回写
  → 块层合并、排序、排队
  → I/O 调度器（none / mq-deadline / bfq）
  → 设备驱动 → eMMC/SD/NVMe
```

所以 `write` 的语义是「数据已交给内核」，不是「数据已在介质上」。要持久化，必须 `fsync` 或打开 `O_SYNC`。

## 二、fsync、fdatasync、O_SYNC、O_DIRECT

| 方式 | 保证 | 代价 | 适用 |
| --- | --- | --- | --- |
| `write` | 进 Page Cache | 最低 | 可丢失的日志 |
| `fdatasync` | 数据落盘，必要元数据 | 中 | 参数、记录 |
| `fsync` | 数据和元数据都落盘 | 高 | 事务提交、升级标志 |
| `O_SYNC` | 每次 write 都同步 | 很高 | 极小量关键写 |
| `O_DIRECT` | 绕过 Page Cache，对齐要求严格 | 高，需自己做缓存 | 数据库、特定设备 |

```c
/* 正确的事务提交顺序；write_full 与 fsync_retry 见下文 */
if (write_full(fd, record, len) != 0) return -1;
if (fsync_retry(fd) != 0) return -1;          /* 数据先落盘 */
if (write_full(meta_fd, &commit, sizeof commit) != 0) return -1;
if (fsync_retry(meta_fd) != 0) return -1;     /* 再写提交标记 */
```

顺序反了，掉电后会出现「提交标记在，数据不在」。

## 三、Page Cache 与 writeback

```bash
cat /proc/meminfo | grep -E 'Dirty|Writeback|Cached'
sysctl vm.dirty_ratio vm.dirty_background_ratio vm.dirty_expire_centisecs
```

脏页超过阈值会触发回写；回写期间业务写入可能被限流，表现为「突然卡顿」。嵌入式设备内存小，默认比例可能过于激进，需要按业务调整。

`echo 3 > /proc/sys/vm/drop_caches` 只清可回收缓存，不是解决内存泄漏的手段，生产环境慎用。

## 四、块层与 I/O 调度

```bash
lsblk -o NAME,ROTA,SCHED,SIZE,MOUNTPOINT
cat /sys/block/mmcblk0/queue/scheduler
```

| 调度器 | 特点 | 适用 |
| --- | --- | --- |
| `none` | 不排序，直接下发 | NVMe、eMMC 等多队列设备 |
| `mq-deadline` | 保证读延迟上限 | 通用块设备 |
| `bfq` | 按进程公平分配带宽 | 桌面、交互场景 |
| `kyber` | 低延迟队列 | 快速设备 |

嵌入式 eMMC 通常用 `none` 或 `mq-deadline`。调度器不是越复杂越好，先看设备是否多队列、是否有机械寻道。

## 五、文件系统与掉电一致性

ext4 的 `data=ordered` 保证数据先于元数据落盘，但**不保证你的业务事务原子**。要原子更新，仍然需要：

- 写临时文件 → `fsync` → `rename` → `fsync` 目录
- 或双备份加提交标记
- 或使用支持事务的数据库

```c
static int write_full(int fd, const void *buf, size_t len)
{
    const uint8_t *p = buf;
    while (len > 0) {
        ssize_t n = write(fd, p, len);
        if (n > 0) {
            p += n;
            len -= (size_t)n;
            continue;
        }
        if (n < 0 && errno == EINTR)
            continue;
        return -1;                 /* 包括 n == 0 和真正的错误 */
    }
    return 0;
}

static int fsync_retry(int fd)
{
    while (fsync(fd) != 0) {
        if (errno != EINTR)
            return -1;
    }
    return 0;
}

static int sync_dir(const char *dir)
{
    int fd = open(dir, O_RDONLY | O_DIRECTORY | O_CLOEXEC);
    if (fd < 0)
        return -1;
    int rc = fsync_retry(fd);
    int saved = errno;
    close(fd);
    errno = saved;
    return rc;
}

/* 原子替换：同目录临时文件 → 写全 → fsync → rename → fsync 目录 */
int conf_update(const char *dir, const char *name,
                const void *buf, size_t len)
{
    char tmp[PATH_MAX], dst[PATH_MAX];
    snprintf(tmp, sizeof tmp, "%s/.%s.tmp", dir, name);
    snprintf(dst, sizeof dst, "%s/%s", dir, name);

    int fd = open(tmp, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0644);
    if (fd < 0)
        return -1;

    if (write_full(fd, buf, len) != 0 || fsync_retry(fd) != 0) {
        close(fd);
        unlink(tmp);
        return -1;
    }
    if (close(fd) != 0) {
        unlink(tmp);
        return -1;
    }
    if (rename(tmp, dst) != 0) {
        unlink(tmp);
        return -1;
    }
    /* rename 已生效，这里失败不能删 tmp（它已不存在），返回错误让上层告警/重试 */
    return sync_dir(dir);
}
```

`rename` 在同一文件系统内是原子的，但「rename 已落盘」需要目录 `fsync`。任何一步失败都要清理临时文件；`write` 的部分写、`EINTR`、`fsync` 失败都不能当成成功。

## 六、观测：iostat、blktrace、tracepoint

```bash
iostat -x 1 5
iotop -o
blktrace -d /dev/mmcblk0 -o trace
blkparse -i trace.blktrace.0 | head
```

关键指标：

- `await`：平均等待时间，升高说明队列拥塞或设备慢
- `aqu-sz`：平均队列深度
- `%util`：设备繁忙比例，接近 100% 说明饱和
- `r/s`、`w/s`：IOPS

ftrace 的 `block:block_rq_issue`、`block:block_rq_complete` 能看到每个请求的排队和完成时间，比平均值更能定位尾延迟。

## 七、实验：write 成功与持久化

```bash
#!/bin/sh
set -eu
IMG=/tmp/disk.img
dd if=/dev/zero of=$IMG bs=1M count=64
mkfs.ext4 -q $IMG
mkdir -p /mnt/t
mount -o loop $IMG /mnt/t

for i in $(seq 1 100); do
    echo "record $i" >> /mnt/t/data
    # 分别测试：不同步、fsync、O_SYNC
done
sync
umount /mnt/t
```

在虚拟机里用 `echo 1 > /proc/sys/kernel/sysrq; echo b > /proc/sysrq-trigger` 模拟掉电，重启后检查最后几条记录。对比「只 write」「write + fsync」「O_SYNC」三种模式的丢失条数，就能直观看到持久化边界。

## 八、常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 断电丢最后几行 | 只 write 没 fsync | 关键路径显式同步 |
| 文件出现 0 字节 | 元数据先落盘 | 用临时文件 + rename |
| 写入突然卡几秒 | 脏页回写/GC | 看 `iostat`、调 dirty 比例 |
| eMMC 寿命短 | 高频小写、写放大 | 批量写、日志式、磨损均衡 |
| `O_DIRECT` 报 EINVAL | 地址/长度/偏移未对齐 | 按块大小对齐 |
| 容器里 fsync 很慢 | 宿主机存储拥塞 | 看宿主机 `iostat`，不要只看容器 |

## 九、验收

- [ ] 能画出 write → Page Cache → 块层 → 设备的路径
- [ ] 能说清 `fsync`、`fdatasync`、`O_SYNC`、`O_DIRECT` 的区别
- [ ] 能用 `iostat` 和 tracepoint 定位一次 I/O 尾延迟
- [ ] 能完成一次掉电实验，证明同步与不同步的差异
- [ ] 能解释文件系统日志能保证什么、不能保证什么

## 关联章节

- [Linux 内存管理](./linux-memory)：Page Cache 与脏页
- [存储与文件系统](./storage)：Flash 擦写、参数区与 LittleFS
- [性能分析](./profiling)：I/O 与 CPU 的联合定位
