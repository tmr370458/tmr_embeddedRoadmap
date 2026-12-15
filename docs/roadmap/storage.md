---
title: 存储与文件系统
description: "Flash 不是硬盘：擦写寿命、写前必须擦除、断电会写坏一半。这一页讲参数存储、日志落盘、LittleFS 与 FAT 的取舍，以及掉电安全的三套写法。"
type: knowledge
stage: 2
level: 3
tags: [Flash, 文件系统, LittleFS, 掉电安全]
---
# 存储与文件系统

## 要解决的问题

设备要存参数、存日志、存升级包，一写 Flash 就出问题：**参数偶尔丢失、日志文件变成乱码、断电后设备起不来**。这些问题都不是“Flash 坏了”，而是用法错了。

这一页把 Flash 的物理限制讲清楚，再给出三套能直接用的写法：参数区、日志区、文件系统。

## 前置知识

- 链接脚本与内存布局（[底层机制](./low-level)）
- Bootloader 的双区设计（[Bootloader 与 OTA](./bootloader)）

## 必须掌握

- NOR / NAND / eMMC 的差异
- 擦除粒度与写粒度：为什么“改一个字节”要擦一整页
- 擦写寿命与磨损均衡
- 掉电的三个危险窗口
- 参数存储：双备份 + CRC
- 日志存储：追加写 + 循环覆盖
- 文件系统：LittleFS / FAT / SPIFFS 的取舍

## 一、Flash 的物理限制

把 Flash 当 RAM 用，是所有存储 bug 的根源。四条硬约束：

| 约束 | 含义 | 后果 |
| --- | --- | --- |
| 写前必须擦 | 只能把 1 写成 0，不能把 0 写回 1 | 直接写会得到错误数据 |
| 擦除有粒度 | 最小擦除单位是扇区（4KB 或更大） | 改 4 字节要擦 4KB |
| 写入有粒度 | 通常按字（32 位）或页写 | 小于粒度的写要做读-改-写 |
| 擦写有寿命 | NOR 约 10 万次，NAND 约 1 千~1 万次 | 频繁写同一块会写坏 |

**寿命是最容易被忽略的一条**。一个每秒写一次的计数器，写在同一个扇区，NOR 10 万次只能撑一天多。

## 二、掉电的三个危险窗口

写 Flash 的过程不是原子的，断电可能停在中间：

```text
窗口 1：擦除中      扇区内容全变成 0xFF，旧数据已丢
窗口 2：写入中      一半新数据一半旧数据，CRC 必然错
窗口 3：写完未确认  数据正确但标志位没写，下次不知道是否可靠
```

所以任何可靠的写法都必须满足：**任意时刻断电，下次上电都能判断出“这份数据是否完整”**。判断依据只有 CRC 或者双备份比对。

## 三、参数存储：双备份 + CRC

参数区不要只存一份。标准做法是两个扇区轮流写：

```c
typedef struct {
    uint32_t magic;        /* 固定值，识别是不是本结构 */
    uint32_t seq;          /* 版本号，大的更新 */
    uint16_t len;          /* 有效数据长度 */
    uint16_t crc;          /* 对 data 的 CRC16 */
    uint8_t  data[256];
} param_slot_t;

/* 上电：两个槽都读，取 seq 更大且 CRC 正确的那个 */
bool param_load(param_t *out)
{
    param_slot_t a, b;
    bool ok_a = slot_read(SLOT_A, &a) && a.magic == PARAM_MAGIC
                && crc16(a.data, a.len) == a.crc;
    bool ok_b = slot_read(SLOT_B, &b) && b.magic == PARAM_MAGIC
                && crc16(b.data, b.len) == b.crc;

    if (!ok_a && !ok_b) return false;          /* 都是坏的，用默认值 */

    const param_slot_t *best =
        (ok_a && ok_b) ? ((a.seq > b.seq) ? &a : &b) : (ok_a ? &a : &b);

    memcpy(out, best->data, best->len);
    return true;
}

/* 保存：写到"较旧"的那个槽，成功后 seq 加一 */
bool param_save(const param_t *in)
{
    uint8_t  target = slot_older();            /* 永远不覆盖正在用的那份 */
    param_slot_t s = {
        .magic = PARAM_MAGIC,
        .seq   = slot_seq(target) + 1,
        .len   = sizeof(*in),
    };
    memcpy(s.data, in, sizeof(*in));
    s.crc = crc16(s.data, s.len);

    return slot_erase(target) && slot_write(target, &s);
}
```

关键点：

- **永远写较旧的那个槽**，写坏了还有另一份可用
- **`seq` 必须递增**，靠它判断哪份更新，不能靠时间
- **CRC 覆盖数据本身**，`magic` 只用来识别，不参与校验
- **擦除和写入都可能失败**，失败就不要更新 `seq`

这套写法能扛住任意时刻断电：最坏情况是这次保存没生效，但旧参数一定还在。

### 先查数据手册，再写代码

不同芯片的约束差一个数量级，下面六个数必须从数据手册确认，不能凭经验：

| 参数 | 去哪查 | STM32F103C8T6 示例 | W25Q64 示例 |
| --- | --- | --- | --- |
| 页大小 | Flash 章节的 page erase | 1KB | 256B |
| 扇区大小 | sector erase | 1KB | 4KB |
| 编程粒度 | program width | 16 位 | 256B page |
| 擦除时间 | erase time | 约 20ms | 约 45ms |
| 擦写寿命 | endurance | 10k 次 | 100k 次 |
| ECC | 是否内置 | 无 | 无 |

查完这六项，再决定参数区多大、双备份还是三备份、日志一次擦多少。换芯片时这张表要重填，地址和粒度都不能写死。

### 提交标记：让「写完了」也可判定

只有 CRC 还不够：CRC 正确只能说明「这段字节自洽」，不能说明「这次更新已经完成」。更稳的记录格式是：

```text
magic | version | len | seq | data | data_crc | commit
```

- `data_crc` 覆盖 magic 到 data，先写
- `commit` 是一个固定魔数，最后单独写
- 上电时先看 `commit`，再看 CRC；两者都过才算有效

如果 `commit` 和 data 在同一个编程页里，掉电可能只写进去一半，所以 `commit` 要么单独占一个可编程单元，要么放在独立扇区。日志式存储则把「提交记录」当成下一条记录，只有它完整落盘，前一条才算生效。

## 四、日志：追加写 + 循环覆盖

日志和参数不一样：**写得多、不要求每条都保、要求总量可控**。

```c
/* 日志区按固定大小的记录顺序写，写满回到开头覆盖最旧 */
typedef struct {
    uint32_t ts;         /* 时间戳 */
    uint16_t type;
    uint16_t len;
    uint8_t  payload[28];/* 固定 28 字节，整条记录 36 字节 */
    uint16_t crc;
} log_rec_t;
```

固定长度记录的好处：**不需要索引，按序号就能算出地址**，断电后扫描一遍就能恢复。

```c
/* 追加一条：找第一个"空"或"最旧"的位置写 */
bool log_append(const log_rec_t *rec)
{
    uint32_t idx = log_head;
    uint32_t addr = LOG_BASE + idx * sizeof(log_rec_t);

    /* 擦除是按扇区的，只有跨扇区时才擦 */
    if (addr % SECTOR_SIZE == 0) {
        if (!flash_erase_sector(addr)) return false;
    }
    if (!flash_write(addr, rec, sizeof(*rec))) return false;

    log_head = (idx + 1) % LOG_SLOTS;
    return true;
}
```

注意：上面这种写法只适合**一个扇区一个槽**的简化设计。真正的循环日志需要按扇区管理，否则擦除会把还没读的旧记录一起擦掉。

更稳的做法是**扇区级环形**：日志区切成 N 个扇区，写满一个扇区再换下一个，擦除只擦“最老的那个扇区”。

## 五、文件系统怎么选

| 方案 | 优点 | 缺点 | 适用 |
| --- | --- | --- | --- |
| FAT | PC 能直接读，兼容性最好 | 掉电容易损坏，需要卸载 | U 盘、SD 卡导出 |
| LittleFS | 掉电安全，有磨损均衡，占用小 | PC 不能直接读 | 设备内部存储 |
| SPIFFS | 简单，ESP 常用 | 已停止维护，性能一般 | 老项目、小文件 |
| 自己写 | 完全可控，代码量小 | 功能有限，容易写错 | 固定格式的日志/参数 |

**判据**：数据要在 PC 上直接看，用 FAT；数据只在设备内部用，用 LittleFS。

LittleFS 的最小用法：

```c
#include "lfs.h"

static lfs_t lfs;
static struct lfs_config cfg = {
    .read  = bd_read,
    .prog  = bd_prog,
    .erase = bd_erase,
    .sync  = bd_sync,
    .read_size      = 16,
    .prog_size      = 16,
    .block_size     = 4096,
    .block_count    = 64,          /* 256KB 分区 */
    .cache_size     = 16,
    .lookahead_size = 16,
    .block_cycles   = 500,         /* 磨损均衡强度 */
};

int fs_mount(void)
{
    int err = lfs_mount(&lfs, &cfg);
    if (err) {
        lfs_format(&lfs, &cfg);    /* 首次或损坏时格式化 */
        err = lfs_mount(&lfs, &cfg);
    }
    return err;
}
```

`block_cycles` 是磨损均衡的关键参数：值越小，越频繁地在块之间搬数据，寿命越长但写放大越严重。500 是常见起点。

## 六、写放大与寿命估算

写放大 = 实际擦写的量 / 应用写入的量。LittleFS 和日志系统都会有写放大。

```text
寿命（年）≈ 擦写次数 × 容量 / (每天写入量 × 写放大 × 365)
```

举例：128KB 分区、NOR 10 万次、每天写 10KB、写放大 3：

```text
100000 × 128KB / (10KB × 3 × 365) ≈ 1170 年
```

看着很多，但如果每天写 1MB（比如高频日志），就变成 11 年——还在可接受范围。真正危险的是**每秒写同一个地址**，那种情况几天就报废。

## 七、最小验证

| 步骤 | 做法 | 合格线 |
| --- | --- | --- |
| 1 | 保存参数后立刻断电重启 | 参数正确恢复 |
| 2 | 保存过程中反复断电 100 次 | 每次都能起来，参数是新的或旧的，不会丢 |
| 3 | 写满日志区 | 最旧的被覆盖，最新的可读，不卡死 |
| 4 | 故意写坏一个扇区 | 系统能检测到并降级使用备份 |
| 5 | 连续写 10 万次 | 不出现写失败 |
| 6 | 用 PC 读 LittleFS 镜像 | 文件内容完整，大小正确 |
| 7 | 在擦除、写入、写提交标记三个点分别断电 | 每次要么读到旧版，要么读到新版，不出现半条记录 |

第 2 步是核心验证。做法是写一个循环，每次保存到一半就断电，跑 100 次看是否有一次起不来。

第 7 步要用**具体芯片**记录结果，例如「STM32F103C8T6，1KB 页，擦除 20ms，掉电点用可编程电源在 5ms 内切到 2.0V」。没有芯片型号和断电时序的「掉电测试」不可复现，也不算验收。

## 八、常见错误与排查

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 参数偶尔变成全 0 或全 FF | 只存一份，写到一半断电 | 改双备份 + CRC |
| 改一个参数要等很久 | 每次擦整个扇区 | 改用双槽轮换，或换 LittleFS |
| 日志文件打不开 | FAT 未卸载就断电 | 用 LittleFS，或定期卸载 |
| 写几次就报错 | 忘了先擦除 | 擦除粒度要对齐 |
| 寿命很短 | 高频写同一地址 | 加磨损均衡或分散写 |
| LittleFS 挂载失败 | 分区大小/块大小配错 | 核对 `block_size` 与 `block_count` |
| 数据读出来少一截 | 写入粒度不足 32 位 | 补齐到字边界 |
| 换芯片后参数全丢 | 地址写死在代码里 | 用链接脚本定义的符号取地址 |

## 九、验收

- [ ] 能说清擦除粒度、写粒度、寿命这三条约束，并各举一个踩坑例子
- [ ] 能写出双备份 + CRC 的参数存储，并解释为什么永远写较旧那份
- [ ] 能设计一个扇区级环形的日志区，说明擦除时机
- [ ] 能根据「数据要不要在 PC 上读」选出 FAT 或 LittleFS
- [ ] 能估算一个分区的理论寿命，并指出写放大的来源
- [ ] 能通过反复断电测试证明存储方案是掉电安全的

## 关联章节

- [底层机制](./low-level)：链接脚本里的 Flash 分区
- [Bootloader 与 OTA](./bootloader)：升级包怎么存、怎么校验
- [低功耗设计](./low-power)：休眠前怎么把数据安全落盘
- [可靠性设计](./reliability)：掉电检测与异常恢复
- [Linux 存储与 I/O](./linux-storage)：Page Cache、fsync 与块层
