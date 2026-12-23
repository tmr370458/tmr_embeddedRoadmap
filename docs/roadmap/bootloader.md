---
title: Bootloader 与 OTA
description: "从分区规划到跳转细节、CRC 校验、A/B 双区回滚、OTA 分包与断点续传，以及安全启动的公钥验证，一套能落地的固件升级方案。"
type: knowledge
stage: 2
level: 3
tags: [Bootloader, OTA, Flash, 固件升级]
platform: STM32 Cortex-M / ARM 嵌入式设备
software: arm-none-eabi-gcc 12+、CRC32、A/B 分区方案
refs: STM32 参考手册、ARMv7-M 架构手册、Flash 器件数据手册
verified: 2026-12
status: 理论说明
limits: 分区地址、擦除粒度和 Flash 驱动需按具体芯片调整
---
# Bootloader 与 OTA

## 要解决的问题

产品一旦出货，就不能再靠“拔下来接 ST-Link”升级。Bootloader 要解决的是：**在现场、在弱网、在随时可能断电的条件下，把新固件安全地换上去，并且换失败还能回去**。

这件事的难点不在跳转那二十行代码，而在**分区怎么划、失败怎么判、回滚怎么保证**。

按讲次推进的版本见 [Bootloader 实战](../courses/bootloader)，共 8 讲，从启动链路一直做到断电回滚测试。

## 前置知识

[底层机制](./low-level) 里的启动流程、链接脚本与内存布局。

## 必须掌握

- Flash 分区规划：Bootloader、App、参数区、备份区各占多大
- 链接脚本怎么把 App 放到非零起始地址
- 跳转前必须做的四件事
- 固件完整性校验：CRC 与签名各自的适用边界
- A/B 双区升级与自动回滚的状态机
- OTA 传输协议：分包、序号、重传、断点续传
- 安全启动：为什么 CRC 防不住篡改

## 一、分区规划

### 最小可用方案

以 **STM32F103RC（256KB Flash，页大小 2KB）** 为例，所有边界都落在 2KB 页边界上：

```text
0x08000000 ┌──────────────────┐
           │  Bootloader 16K  │  只读，出厂烧录，永不覆盖
0x08004000 ├──────────────────┤
           │  App       220K  │  运行区
0x0803B000 ├──────────────────┤
           │  参数区      4K  │  升级标志、版本号、CRC
0x0803C000 ├──────────────────┤
           │  备份区     16K  │  关键参数的双份副本
0x08040000 └──────────────────┘
```

### 双区方案（A/B）

以 **STM32F407VG（1MB Flash）** 为例。F4 的扇区大小不均匀，必须按扇区表划分，不能按「每块 128K」想当然：

| 区域 | 扇区 | 起始地址 | 大小 |
| --- | --- | --- | --- |
| Bootloader | Sector 0–1 | `0x08000000` | 16K + 16K = 32K |
| Slot A | Sector 2–5 | `0x08008000` | 16K×3 + 64K + 128K = 224K |
| Slot B | Sector 6–7 | `0x08040000` | 128K×2 = 256K |
| 标志区 | Sector 8 | `0x08080000` | 128K（只用前几 KB） |
| 未使用 | Sector 9–11 | `0x080A0000` | 384K |

```text
0x08000000 ┌──────────────────┐
           │  Bootloader 32K  │  Sector 0-1
0x08008000 ├──────────────────┤
           │  Slot A    224K  │  Sector 2-5，当前运行
0x08040000 ├──────────────────┤
           │  Slot B    256K  │  Sector 6-7，下载目标
0x08080000 ├──────────────────┤
           │  标志区    128K  │  Sector 8，独立擦除
0x080A0000 └──────────────────┘
```

两个要点：

- **A/B 镜像大小按较小的 Slot A 算**，最大 224K；Slot B 多出的 32K 不用
- **标志区必须独占扇区**。如果按「Slot B 224K」把标志区放在 `0x08078000`，它会落在 Sector 7 里，擦 Slot B 时会把标志一起擦掉——这就是 F4 分区最常见的坑

不同 F4 型号的扇区布局不一样（F401/F411 与 F405/F407 不同，F429 又不同），换芯片时重新查参考手册的 Flash sector table，不要复制上面这张表。

### 怎么选

| 方案 | Flash 占用 | 回滚能力 | 适用 |
| --- | --- | --- | --- |
| 单区 + 备份区 | 小 | 弱，只能靠“下载失败不擦除” | Flash 紧张、升级频率低 |
| A/B 双区 | 2 倍 App 空间 | 强，随时可回退 | 有 OTA 需求的产品 |
| 单区 + 外挂 Flash | 小 | 强 | 有 SPI Flash 的板子 |

**A/B 的代价很直接**：Flash 要能放下两份 App。如果 App 已经占了 70%，就别考虑 A/B，改用外挂 Flash 存下载包。

### 扇区对齐

STM32 的 Flash 擦除最小单位是扇区，不是字节。分区边界必须落在扇区边界上：

```text
F4 系列：扇区大小不等（16K / 64K / 128K），必须查手册
F1 系列：页大小 1K 或 2K，相对整齐
L4 系列：页 2K，支持双 bank
```

**最常见的错误**：按“16K 一个扇区”想当然地算，结果在 F4 的大扇区上把 Bootloader 和 App 划进了同一个扇区——擦 App 的时候把 Bootloader 一起擦了，板子直接变砖。

## 二、链接脚本

App 的起始地址不是 `0x08000000`，链接脚本必须改：

```ld
/* app.ld */
MEMORY
{
    FLASH (rx)  : ORIGIN = 0x08008000, LENGTH = 224K
    RAM   (rwx) : ORIGIN = 0x20000000, LENGTH = 128K
}

_estack = ORIGIN(RAM) + LENGTH(RAM);
```

同时要改三处，少一处都会出问题：

```c
/* 1. 向量表偏移，在 system_stm32f4xx.c 或 main 开头 */
SCB->VTOR = 0x08008000;

/* 2. 中断向量表放进 .isr_vector 段，链接脚本里标 KEEP 防止被裁掉 */
KEEP(*(.isr_vector))

/* 3. 如果用了 RTOS，任务栈和堆的边界也要跟着 LENGTH 调整 */
```

**验证方法**：编译完看 map 文件，确认 `.isr_vector` 的地址是 `0x08008000` 而不是 `0x08000000`。

## 三、跳转

### 完整流程

下面这段示例适用于**单核 Cortex-M3/M4/M7**（不使用 TrustZone）。Cortex-M0 没有 VTOR，M33 还要处理安全属性，不能直接照搬。

```c
#define APP_BASE   0x08008000u
#define RAM_BASE   0x20000000u
#define RAM_END    0x20020000u

/* 由启动文件或独立 .S 文件提供，见下文 */
extern void handoff_to_app(uint32_t sp, uint32_t entry);

static int read_app_vector(uint32_t app_addr, uint32_t *sp, uint32_t *pc)
{
    *sp = *(volatile uint32_t *)app_addr;
    *pc = *(volatile uint32_t *)(app_addr + 4);

    if ((*sp & 0x3u) != 0 || *sp <= RAM_BASE || *sp > RAM_END)
        return -1;
    if ((*pc & 1u) == 0)              /* 必须带 Thumb 位 */
        return -1;
    return 0;
}

int jump_to_app(uint32_t app_addr)
{
    uint32_t sp, pc;

    if (read_app_vector(app_addr, &sp, &pc) != 0)
        return -1;

    /* 1. 关中断，停 SysTick；Bootloader 用过的外设在这里 DeInit */
    __disable_irq();
    SysTick->CTRL = 0;
    SysTick->LOAD = 0;
    SysTick->VAL  = 0;

    /* 2. 清 NVIC 使能与挂起。数组长度随芯片实现，不要写死 8 */
    for (size_t i = 0; i < sizeof(NVIC->ICER) / sizeof(NVIC->ICER[0]); i++) {
        NVIC->ICER[i] = 0xFFFFFFFFu;
        NVIC->ICPR[i] = 0xFFFFFFFFu;
    }

    /* 3. 清异常屏蔽与线程状态。若 Bootloader 用过 FPU，先保存并清 FPCCR/FPSCR */
    __set_BASEPRI(0);
    __set_FAULTMASK(0);
    __set_PSP(0);
    __set_CONTROL(0);                 /* 回到 MSP；FPU 状态见下方说明 */

    /* 4. 重定位向量表，并用屏障保证后续取指看到新向量表 */
    SCB->VTOR = app_addr;
    __DSB();
    __ISB();

    /* 5. 最后一跳交给汇编：设 MSP 后不再执行任何普通 C 代码 */
    handoff_to_app(sp, pc);
    return -1;                        /* 正常情况下不会返回 */
}
```

对应的汇编交接例程：

```asm
    .syntax unified
    .thumb
    .global handoff_to_app
    .type   handoff_to_app, %function
/* r0 = 应用初始 MSP，r1 = 应用复位入口（bit0 已为 1） */
handoff_to_app:
    msr     msp, r0
    dsb
    isb
    cpsie   i               /* VTOR 与 MSP 都已就绪，此时开中断是安全的 */
    bx      r1              /* 直接切换到应用入口，不再使用旧栈 */
    .size   handoff_to_app, . - handoff_to_app
```

**为什么必须在汇编里交接**：调用 `__set_MSP(sp)` 之后，编译器仍可能为后续 C 语句生成压栈或访问局部变量的指令；此时栈已经换成应用栈，轻则覆盖应用数据，重则 HardFault。把 `msr msp` 和 `bx r1` 放进同一个汇编例程，保证切换栈之后不再依赖旧栈。

**容易漏的处理器状态**：

- `CONTROL.SPSEL`：Bootloader 若切过 PSP，要回到 MSP；示例用 `__set_CONTROL(0)` 清零
- `BASEPRI`、`FAULTMASK`：FreeRTOS 或安全库可能改过，交接前清零
- `PRIMASK`：上面在汇编里最后一步 `cpsie i` 打开；如果选择保持关中断，App 必须在 `Reset_Handler` 里显式开，两种策略要统一
- **FPU**：Bootloader 若用过 FPU，`CONTROL.FPCA` 和 `FPCCR` 的 `ASPEN/LSPACT` 可能残留；先清 FP 上下文，或干脆在 Bootloader 里不启用 FPU
- **Cache（M7）**：从 Flash 搬运新固件后，交接前清干净 D-Cache、失效 I-Cache，否则可能取到旧指令
- **NVIC**：`NVIC->ICER` 的数组长度由 CMSIS 和设备决定，示例用 `sizeof` 计算；仍要对照芯片手册确认，并关闭 Bootloader 打开过的外设时钟与 DMA

### 四个必做项的理由

| 动作 | 不做会怎样 |
| --- | --- |
| 校验栈顶 | 跳到空白 Flash（全 0xFF）时 MSP 变成非法值，一进函数就 HardFault，表现为“复位循环” |
| 校验 PC 最低位 | Cortex-M 只支持 Thumb，最低位为 0 会触发 INVSTATE 异常 |
| 关中断与 NVIC | Bootloader 里开着的定时器中断会在 App 里继续触发，而对应的中断向量已经换了，跳到错误位置 |
| 设 VTOR | 中断仍然走 Bootloader 的向量表，App 的中断一个都不响应 |

**还有一个容易漏的**：如果 Bootloader 用了外设（比如串口 DMA），要在跳转前 `DeInit`。App 重新初始化时，残留的 DMA 传输可能往新地址写数据。

### 跳转前要不要开中断

上面的例子在汇编最后一步 `cpsie i` 开中断，因为 App 的 `Reset_Handler` 不一定会重新开中断。两种做法都行，但**必须统一**：

- 方案 A：交接时开中断，App 里不再管（如上）
- 方案 B：交接时保持关中断，App 的 `Reset_Handler` 或 `main` 开头显式开

混用会导致“App 能跑但所有中断都不响应”，很难查。

## 四、校验

### CRC32

```c
uint32_t crc32(const uint8_t *data, uint32_t len)
{
    uint32_t crc = 0xFFFFFFFFu;
    for (uint32_t i = 0; i < len; i++) {
        crc ^= data[i];
        for (int b = 0; b < 8; b++)
            crc = (crc >> 1) ^ (0xEDB88320u & (0u - (crc & 1u)));
    }
    return ~crc;
}
```

**CRC 要存在哪里**：

- 方案 A：放在固件末尾，Bootloader 跳过这 4 字节计算
- 方案 B：放在标志区，与版本号、长度一起存

方案 B 更好，因为 CRC 本身也能被校验（结构体整体再算一次 CRC）。

### CRC 的边界

CRC 只能发现**随机错误**（传输干扰、Flash 位翻转），防不住**人为篡改**——攻击者改完固件，把 CRC 一起改了就行。

### 签名

安全要求高的场景用非对称签名：

```text
服务器：固件 → SHA-256 → 私钥签名 → 附在固件后
Bootloader：固件 → SHA-256 → 用内置公钥验签 → 通过才跳转
```

公钥烧在 Bootloader 里，私钥只在服务器。这样即使有人拿到了设备、读出了 Flash，也造不出能通过验证的固件。

**代价**：Bootloader 要带 ECDSA 或 RSA 验签代码（几 KB），Flash 紧张时要权衡。

### 安全启动到底防什么

先把威胁模型写清楚，否则「加了签名」只是心理安慰：

| 威胁 | CRC 能防吗 | 签名能防吗 | 还需要什么 |
| --- | --- | --- | --- |
| 传输位翻转、Flash 老化 | 能 | 能 | 无 |
| 攻击者改固件后重算 CRC | 不能 | 能 | 公钥不可替换 |
| 攻击者刷入旧版本漏洞固件 | 不能 | 不能 | 单调递增的防回滚计数器 |
| 攻击者读出固件复制到另一台设备 | 不能 | 不能 | 每设备密钥或绑定 ID |
| 私钥泄露 | 不能 | 不能 | 密钥轮换与吊销机制 |

**信任链**要一路到底：复位后第一段代码（BootROM 或 Bootloader）必须是不可改的，它验证下一级，下一级再验证 App。中间任何一级被替换，链就断了。公钥不能和固件放在同一个可写分区，最好烧进 OTP、选项字节或安全区。

**防回滚**不是把版本号写在固件头里就完了，攻击者可以一起改。要有一个攻击者改不动的单调计数器：

- 存在 OTP 或安全元件里，只能增加不能减少
- 每次升级前比较「新版本号 > 计数器」，否则拒绝
- 升级成功后先写计数器，再置启动标志；顺序反了会留下可回滚窗口

**密钥管理**要提前想好三件事：私钥放 HSM 或离线签名机，不进 CI 变量；公钥更新要走一次「签名过的公钥包」，不能直接覆盖；私钥泄露时要有吊销列表或版本号强制下线。没有这三条，安全启动只是一次性摆设。

**验证失败的策略**必须是「停在一个已知安全的旧固件」，而不是「停在 Bootloader 死等」。所以 A/B 双区和签名要一起设计，单独任何一项都不完整。

## 五、A/B 升级

### 状态机

```text
        ┌──────────────┐
        │  正常运行 A  │
        └──────┬───────┘
               │ 收到升级包
               ▼
        ┌──────────────┐
        │ 下载到 B     │──失败──► 标记 B 无效，删包
        └──────┬───────┘
               │ 下载完成 + CRC 通过
               ▼
        ┌──────────────┐
        │ 置"待切换"标志│
        └──────┬───────┘
               │ 复位
               ▼
   ┌───────────────────────┐
   │ Bootloader 读标志      │
   │ 校验 B 完整性          │
   └───────┬───────────────┘
      通过 │         失败
           ▼            ▼
      跳转 B        清标志，跳 A
           │
           ▼
   ┌──────────────────────┐
   │ B 启动，启动计数器 +1 │
   │ 稳定运行 N 秒后清标志  │
   └───────┬──────────────┘
     崩溃  │        正常
           ▼          ▼
    复位时计数超限   确认升级成功
    Bootloader 回滚
```

### 回滚的关键设计

**“启动成功”不能靠 App 自己说**，因为坏固件可能连 `main` 都进不去。

```c
/* 标志区结构 */
typedef struct {
    uint32_t magic;          /* 0x5A5AA5A5 表示有效 */
    uint32_t generation;     /* 单调递增，选择最新副本 */
    uint32_t active_slot;    /* 0 = A, 1 = B */
    uint32_t pending_slot;   /* 0xFFFFFFFF = 无待切换 */
    uint32_t boot_attempts;  /* 本次升级已尝试启动次数 */
    uint32_t fw_version;
    uint32_t fw_crc;
    uint32_t struct_crc;     /* 上面所有字段的 CRC */
    uint32_t commit;         /* 最后单独写入的提交标记 */
} boot_flag_t;
```

Bootloader 的逻辑：

```c
if (flag.pending_slot != NONE) {
    if (flag.boot_attempts >= 3) {
        /* 试了 3 次都没成功 → 回滚 */
        flag.pending_slot = NONE;
        flag.active_slot  = other(flag.active_slot);
        flag.boot_attempts = 0;
        save_flag(&flag);
        jump_to_app(slot_addr(flag.active_slot));
    }
    /* 尝试启动新固件，计数 +1 并立即落盘 */
    flag.boot_attempts++;
    save_flag(&flag);
    jump_to_app(slot_addr(flag.pending_slot));
}

/* App 完成关键初始化并通过自检后调用，不是固定延时后调用 */
bool app_healthy(void)
{
    return sensors_ok() && comm_ready() && self_test_passed();
}

void app_try_confirm_boot(void)
{
    if (!app_healthy())
        return;                  /* 不确认，等看门狗复位，Bootloader 计数后回滚 */
    flag.pending_slot = NONE;
    flag.active_slot  = current_slot();
    flag.boot_attempts = 0;
    save_flag(&flag);
}
```

**两个细节决定成败**：

1. `boot_attempts++` 必须在跳转**之前**写入 Flash，否则新固件一进去就崩，计数没加上，永远回滚不了
2. App 确认不能只看「活了 10 秒」，要看**健康检查**：关键外设初始化成功、通信建立、必要自检通过。确认失败就不写标志，让 Bootloader 按次数回滚

### 标志区的可靠性

标志区是“唯一的真相来源”，它坏了整套机制就废了。只靠两份 CRC 还不够：如果掉电发生在「备份已写入新数据、主副本仍是旧数据」，两份都能通过 CRC，却内容不同，必须有一个字段判断谁更新。三条措施：

- **双份存储**：读两份，选「有效且 `generation` 最大」的那份
- **有效判定**：`magic`、`commit` 标记和 `struct_crc` 三者同时通过才算有效
- **写入顺序**：永远写较旧的那份；先写正文，再单独写 `commit`，最后回读校验

```c
static bool flag_slot_valid(const boot_flag_t *f)
{
    if (f->magic != 0x5A5AA5A5u || f->commit != 0xC0DED00Du)
        return false;
    return crc32((const uint8_t *)f, offsetof(boot_flag_t, struct_crc)) == f->struct_crc;
}

static int flag_load(boot_flag_t *out)
{
    boot_flag_t a, b;
    bool ok_a = flash_read(FLAG_A_ADDR, &a, sizeof a) == 0 && flag_slot_valid(&a);
    bool ok_b = flash_read(FLAG_B_ADDR, &b, sizeof b) == 0 && flag_slot_valid(&b);

    if (!ok_a && !ok_b) return -1;
    if (ok_a && ok_b)
        *out = (a.generation >= b.generation) ? a : b;
    else
        *out = ok_a ? a : b;
    return 0;
}

static uint32_t pick_older_flag_slot(void)
{
    boot_flag_t a, b;
    bool ok_a = flash_read(FLAG_A_ADDR, &a, sizeof a) == 0 && flag_slot_valid(&a);
    bool ok_b = flash_read(FLAG_B_ADDR, &b, sizeof b) == 0 && flag_slot_valid(&b);

    if (!ok_a) return FLAG_A_ADDR;
    if (!ok_b) return FLAG_B_ADDR;
    return (a.generation <= b.generation) ? FLAG_A_ADDR : FLAG_B_ADDR;
}

int save_flag(boot_flag_t *f)
{
    boot_flag_t tmp = *f;
    boot_flag_t cur;
    uint32_t next_gen = 1;

    if (flag_load(&cur) == 0)
        next_gen = cur.generation + 1;       /* uint32 回绕时用模比较或改 64 位 */

    tmp.magic = 0x5A5AA5A5u;
    tmp.generation = next_gen;
    tmp.commit = 0;
    tmp.struct_crc = crc32((uint8_t *)&tmp, offsetof(boot_flag_t, struct_crc));

    /* 选择较旧的槽：无效槽优先；都有效则写 generation 较小的那个 */
    uint32_t target = pick_older_flag_slot();
    uint32_t commit = 0xC0DED00Du;

    if (flash_erase(target, FLAG_SIZE) != 0)
        return -1;
    if (flash_write(target, &tmp, sizeof tmp) != 0)
        return -1;
    if (flash_write(target + offsetof(boot_flag_t, commit), &commit, sizeof commit) != 0)
        return -1;
    if (flash_read(target, &cur, sizeof cur) != 0 || !flag_slot_valid(&cur))
        return -1;

    *f = cur;
    return 0;
}
```

**掉电窗口**：任意时刻断电，最坏情况是这次写入没生效，另一份仍是完整的旧记录；如果新记录写完了正文但 `commit` 没写进去，它会被判为无效，不会出现「两份都有效但不知道选哪份」。

`generation` 用 `uint32_t` 时大约 43 亿次写入才回绕，对参数更新足够；如果确实可能回绕，改用 64 位，或用「差值转有符号比较」处理。两个槽必须位于**不同的擦除扇区**，否则擦一个会连带擦掉另一个。

## 六、OTA 传输协议

### 包结构

```text
┌────────┬────────┬────────┬────────┬──────────┬────────┐
│ 帧头   │ 序号   │ 总包数 │ 长度   │ 数据     │ CRC16  │
│ 2B     │ 2B     │ 2B     │ 2B     │ ≤ 1KB    │ 2B     │
└────────┴────────┴────────┴────────┴──────────┴────────┘
```

设计要点：

| 字段 | 为什么需要 |
| --- | --- |
| 帧头 | 重同步，防止错位后一直解析错 |
| 序号 | 检测丢包、乱序、重复 |
| 总包数 | 接收端能算出进度，也能提前发现“包数不对” |
| 长度 | 最后一包可能不满，不能写死 |
| CRC16 | 单包校验，错了只重传这一包 |

### 重传策略

```text
发送方：发 N 包 → 等 ACK 位图 → 重发缺的 → 直到全齐
接收方：收到包 → 校验 → 写入暂存区 → 置位图 → 回 ACK
```

**不要用“停等协议”**（发一包等一个 ACK）：弱网下吞吐会掉到十分之一。用**位图批量确认**，一次 ACK 覆盖 32 或 64 包。

### 断点续传

设备重启后不能从头下载。做法：

```c
/* 每收到一包，记录进度到 RAM；每 16 包同步一次到 Flash */
typedef struct {
    uint32_t fw_crc;        /* 本次升级包的整体 CRC，用于识别"是不是同一个包" */
    uint32_t received;      /* 已接收字节数 */
    uint8_t  bitmap[256];   /* 256 × 8 = 2048 包 */
} ota_progress_t;
```

重连时设备上报 `fw_crc + received + bitmap`，服务器从缺的包开始补。

**关键**：`fw_crc` 必须参与匹配。否则用户中途升级了另一个版本，设备会拿着旧进度去拼新包，拼出来的固件 CRC 永远对不上。

### 什么时候擦除

**不要在收到第一包时就擦除目标区**。正确顺序：

```text
1. 全部包收齐（或边收边写入暂存区）
2. 整包 CRC 校验通过
3. 才擦除目标 Slot
4. 从暂存区搬运到目标 Slot
5. 再校验一次
6. 置待切换标志
```

如果 Flash 空间不够放暂存区，只能边收边写目标区，那就要接受“下载中途断电 = 目标区损坏”。这种情况下必须保证**运行区不受影响**——这也是 A/B 方案的价值。

## 七、最小验证

```text
1. 只烧 Bootloader，App 区全 0xFF
   → 预期：Bootloader 校验失败，停在等待升级状态，不死机

2. 烧 Bootloader + 正常 App
   → 预期：正常跳转，App 的中断全部可用（用一个定时器中断验证）

3. 故意把 App 的 VTOR 改回 0x08000000
   → 预期：中断不响应或跑飞，验证"VTOR 必须改"这一条

4. 升级过程中拔电（在第 60% 时）
   → 预期：重新上电后仍运行旧固件

5. 下载一个 CRC 错误的固件
   → 预期：校验失败，不切换，旧固件继续运行

6. 下载一个"能通过 CRC 但启动即崩"的固件（比如 main 里直接 HardFault）
   → 预期：连续 3 次启动失败后自动回滚

7. 连续升级 20 次，每次断电位置不同
   → 预期：每次都能恢复到某个可用版本，不出现变砖
```

**第 6 步是整套机制的核心测试**。很多人只测了“CRC 错误不升级”，没测“CRC 正确但固件有 bug”，结果现场变砖。

## 八、常见错误与排查

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 跳转后立刻 HardFault | 栈顶非法 / PC 最低位为 0 / 目标区是空的 | 跳转前做两级校验，失败就停在 Bootloader |
| 跳转成功但中断不响应 | 没设 VTOR，或 NVIC 还开着旧中断 | 设 VTOR，清 ICER/ICPR |
| App 里 `printf` 卡死 | Bootloader 里初始化过串口，App 重复初始化 | 跳转前 `HAL_DeInit()` |
| 升级后跑的还是旧版本 | 标志没写进去 / 读的是缓存副本 | 标志写入后回读校验 |
| 断电后变砖 | 边收边写运行区，没有 A/B | 改 A/B，或加暂存区 |
| 回滚不触发 | `boot_attempts` 在跳转后才写 | 改成跳转前写并落盘 |
| Flash 写入失败 | 没按扇区擦除 / 写到了写保护区 | 查扇区边界，检查 Option Bytes |
| 升级包 CRC 对但设备起不来 | 固件本身有 bug | 这正是回滚机制存在的理由，必须有 |
| 升级耗时会越来越长 | 断点续传的 bitmap 没清 | 升级成功后清进度区 |

## 九、验收

- [ ] 能画出一张分区表，说明每一区的地址、大小和用途
- [ ] 能写出跳转函数，并解释四个校验/清理动作各自防的是什么
- [ ] 能说清 CRC 与签名的适用边界
- [ ] 能设计一个带尝试次数上限的回滚状态机
- [ ] 能说出 OTA 协议里每个字段解决什么问题
- [ ] 能解释为什么“第一包就擦除”是危险设计
- [ ] 完成过一次断电测试，并记录恢复结果

## 调试与验证工具

升级失败通常不能用“再烧一次”来解决，要留下可复验的证据：

- 用 GDB + OpenOCD 或 J-Link 查看中断向量表、栈顶和跳转后的 PC。
- 用串口日志记录分区状态、CRC 结果、尝试次数和回滚原因，日志要能掉电后保留。
- 用示波器看升级期间的供电和复位，排除擦写时掉电造成的假故障。
- 断电测试要覆盖“擦除中、写入中、写完未确认、首次启动未确认”四个节点，并确认每次都能回到可运行版本。

跳转失败、A/B 仍跑旧版和“变砖”的定位思路，见 [故障排查专题](./troubleshooting)。

## 关联章节

- [底层机制](./low-level)：启动流程、链接脚本、map 文件
- [工程化能力](./engineering)：版本号管理与构建产物
- [通信协议](./protocols)：OTA 走的串口 / 网络链路
- [调试与排错](./debug)：HardFault 现场定位
- [存储与文件系统](./storage)：升级包分区与掉电安全
- [可靠性设计](./reliability)：升级失败后的回滚与安全模式
- [嵌入式 Linux 安全](./linux-security)：信任链、密钥与防回滚
