---
title: 底层机制
description: "这是区分“会用”和“懂”的分水岭。能讲清启动流程、链接脚本、Bootloader 的人，在面试里通常直接被归到“可以培养”那一档。"
type: knowledge
stage: 2
tags: [启动流程, 链接脚本, Bootloader]
platform: STM32 / ARM Cortex-M
software: arm-none-eabi-gcc 12+、GNU ld、GDB + OpenOCD
refs: GNU ld 手册、ARMv7-M 架构手册、STM32 参考手册
verified: 2026-12
status: 理论说明
limits: 链接脚本与启动文件以 GCC 工具链为例，Keil/IAR 的段名不同
---
# 底层机制

## 要解决的问题

这是区分“会用”和“懂”的分水岭。能讲清启动流程、链接脚本、Bootloader 的人，在面试里通常直接被归到“可以培养”那一档。

## 前置知识

[RTOS](./rtos)。

## 必须掌握

**启动流程**

- 上电 → 复位向量 → `Reset_Handler` → 拷贝 `.data` → 清零 `.bss` → `main`
- 中断向量表的重定位（VTOR）
- 为什么全局变量在 `main` 之前就已经有初值

**链接与内存**

- 链接脚本（`.ld`）每一段在做什么
- `.text` / `.data` / `.bss` / `heap` / `stack` 的布局
- map 文件怎么读，怎么定位“RAM 不够”

**Bootloader 与升级**

- 双区升级与回滚
- Flash 分区规划
- 固件校验（CRC / 签名）
- 传输协议设计（分包、重传、断点续传）

## 核心知识

### 从上电到 main 的全过程

这是面试必问，也是理解一切的前提。以 Cortex-M 为例：

<svg class="fig" viewBox="0 0 720 300" role="img" aria-label="Flash 与 RAM 的内存布局">
  <defs>
    <marker id="low-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 0 L10 5 L0 10 z" fill="currentColor"/>
    </marker>
  </defs>
  <text x="0" y="14" font-size="13" class="muted">链接脚本把固件切成几块，运行时 .data 要从 Flash 搬到 RAM</text>
  <text x="95" y="46" font-size="13" text-anchor="middle" class="accent">Flash（掉电不丢）</text>
  <rect x="20" y="58" width="150" height="50" class="box"/>
  <text x="95" y="79" font-size="12" text-anchor="middle">中断向量表</text>
  <text x="95" y="96" font-size="10" class="muted" text-anchor="middle">初始 MSP + Reset</text>
  <rect x="20" y="108" width="150" height="44" class="box"/>
  <text x="95" y="135" font-size="12" text-anchor="middle">.text 代码</text>
  <rect x="20" y="152" width="150" height="44" class="box"/>
  <text x="95" y="179" font-size="12" text-anchor="middle">.rodata 常量</text>
  <rect x="20" y="196" width="150" height="44" class="box"/>
  <text x="95" y="223" font-size="12" text-anchor="middle">.data 初值副本</text>
  <text x="95" y="256" font-size="10" class="muted" text-anchor="middle">_sidata</text>
  <text x="430" y="46" font-size="13" text-anchor="middle" class="accent">SRAM（掉电即丢）</text>
  <rect x="330" y="58" width="200" height="44" class="box"/>
  <text x="430" y="85" font-size="12" text-anchor="middle">.data 运行时变量</text>
  <rect x="330" y="102" width="200" height="44" class="box"/>
  <text x="430" y="129" font-size="12" text-anchor="middle">.bss 未初始化变量</text>
  <rect x="330" y="146" width="200" height="44" class="box"/>
  <text x="430" y="166" font-size="12" text-anchor="middle">堆 Heap</text>
  <text x="430" y="182" font-size="10" class="muted" text-anchor="middle">向上长 ↑</text>
  <rect x="330" y="196" width="200" height="56" class="box"/>
  <text x="430" y="218" font-size="12" text-anchor="middle">栈 Stack</text>
  <text x="430" y="236" font-size="10" class="muted" text-anchor="middle">向下长 ↓（栈顶在最高地址）</text>
  <path d="M170 218 H330" class="dash" marker-end="url(#low-arrow)"/>
  <text x="250" y="238" font-size="10" class="muted" text-anchor="middle">启动时拷贝</text>
  <path d="M170 80 H330" class="dash"/>
  <text x="250" y="72" font-size="10" class="muted" text-anchor="middle">CPU 直接取指</text>
  <text x="430" y="282" font-size="11" class="muted" text-anchor="middle">堆和栈相向增长，相撞就是栈溢出 —— 最常见的 HardFault 来源</text>
</svg>

<p class="fig-caption">图 1 · 看懂这张图，启动流程、map 文件、栈溢出就都能串起来</p>

```text
上电/复位
   │
   ├─► 读 0x00000000 的初始 MSP → 装入 SP
   ├─► 读 0x00000004 的 Reset_Handler 地址 → 装入 PC
   │
   ▼
Reset_Handler:
   1. 拷贝 .data 段:Flash 中的初值 → RAM
   2. 清零 .bss 段
   3. 调用 SystemInit()(配置时钟)
   4. 调用 __libc_init_array()(C++ 全局构造、构造函数)
   5. 跳转 main()
```

对应汇编（典型 GCC 版本）：

```asm
Reset_Handler:
    ldr   r0, =_sdata        /* RAM 起点 */
    ldr   r1, =_edata        /* RAM 终点 */
    ldr   r2, =_sidata       /* Flash 中初值起点 */
    movs  r3, #0
copy_loop:
    cmp   r0, r1
    bcs   copy_done
    ldr   r4, [r2, r3]
    str   r4, [r0, r3]
    adds  r3, r3, #4
    b     copy_loop
copy_done:
    ldr   r0, =_sbss
    ldr   r1, =_ebss
    movs  r2, #0
zero_loop:
    cmp   r0, r1
    bcs   zero_done
    str   r2, [r0], #4
    b     zero_loop
zero_done:
    bl    SystemInit
    bl    __libc_init_array
    bl    main
```

**为什么必须做这两步**：Flash 里的 `.data` 初值是“模板”，RAM 才是变量真正待的地方。跳过拷贝，所有带初值的全局变量都是随机值。

### 链接脚本

```text
MEMORY
{
    FLASH (rx)  : ORIGIN = 0x08000000, LENGTH = 512K
    RAM   (rwx) : ORIGIN = 0x20000000, LENGTH = 128K
}

SECTIONS
{
    .text :
    {
        KEEP(*(.isr_vector))    /* 向量表必须放最前面 */
        *(.text*)
        *(.rodata*)
    } > FLASH

    .data :
    {
        _sdata = .;
        *(.data*)
        _edata = .;
    } > RAM AT > FLASH          /* 运行在 RAM,存在 Flash */

    _sidata = LOADADDR(.data);  /* Flash 中的地址 */

    .bss :
    {
        _sbss = .;
        *(.bss*)
        *(COMMON)
        _ebss = .;
    } > RAM
}
```

关键语法 `> RAM AT > FLASH`：**这段代码运行时在 RAM,但内容存放在 Flash**。这就是 `.data` 段的本质。

`KEEP(*(.isr_vector))` 不能少。默认情况下链接器会丢弃“没被引用”的段，向量表没人引用，不加 `KEEP` 就没了，一中断直接跑飞。

### 读 map 文件

RAM 不够时，看 map 文件的这几个部分：

```text
Memory Configuration
   FLASH: 512K, used 87K
   RAM:   128K, used 121K   ← 快满了

Linker script and memory map
 .bss  0x20000000  0x1a000
  .bss.uart_rx_buf   0x20000100   0x1000   ← 4K 缓冲区
  .bss.adc_samples   0x20001100   0x8000   ← 32K!最大头
```

排查顺序：

1. 先看总占用
2. 找**单个最大的符号**，通常是数组缓冲区
3. 检查是不是有重复定义的全局数组
4. 考虑把只读数据加 `const` 挪到 Flash

**常见错误**：`const uint8_t table[]` 忘了 `const`,整个表被拷进 RAM。

### 中断向量表重定位

Bootloader 跳转到 App 时，App 的向量表不在 `0x08000000`,需要重定位：

```c
/* 在 App 的 SystemInit 之后执行 */
SCB->VTOR = APP_BASE_ADDR;   /* 如 0x08008000 */

/* 或用 CMSIS 接口 */
NVIC_SetVectorTable(APP_BASE_ADDR, 0);
```

**不重定位会怎样**：App 里一进中断，跳回 Bootloader 的向量表，执行错误的处理函数，表现为“莫名其妙死机”。

### Bootloader 跳转

完整版（含汇编交接、NVIC 清理范围、FPU 与 Cache 处理）见 [Bootloader 与 OTA](./bootloader) 第三节。最小示例如下，适用于单核 Cortex-M3/M4：

```c
extern void handoff_to_app(uint32_t sp, uint32_t entry);  /* 汇编：msr msp; bx r1 */

int jump_to_app(uint32_t app_addr)
{
    uint32_t sp = *(volatile uint32_t *)app_addr;
    uint32_t pc = *(volatile uint32_t *)(app_addr + 4);

    if ((sp & 0x3u) != 0 || sp < 0x20000000u || sp > 0x20020000u)
        return -1;
    if ((pc & 1u) == 0)
        return -1;

    __disable_irq();
    SysTick->CTRL = 0;
    for (size_t i = 0; i < sizeof(NVIC->ICER) / sizeof(NVIC->ICER[0]); i++) {
        NVIC->ICER[i] = 0xFFFFFFFFu;
        NVIC->ICPR[i] = 0xFFFFFFFFu;
    }
    __set_BASEPRI(0);
    __set_FAULTMASK(0);
    __set_PSP(0);
    __set_CONTROL(0);

    SCB->VTOR = app_addr;
    __DSB();
    __ISB();
    handoff_to_app(sp, pc);   /* 设 MSP 后立刻 bx，不再执行 C 代码 */
    return -1;
}
```

三个必做项：

1. **校验栈顶地址**，否则跳到空白 Flash 会 HardFault
2. **关全局中断和 SysTick**，否则 App 可能一进去就被旧中断打断
3. **设 VTOR**，否则中断跑飞

不要写成 `__set_MSP(sp); ((void (*)(void))pc)();`：切换 MSP 后编译器仍可能访问栈，交接必须放进汇编。

### A/B 分区升级

```text
┌────────────┬──────────────┬──────────────┐
│ Bootloader │   Slot A     │   Slot B     │
│  (只读)     │  (运行区)     │  (下载区)     │
└────────────┴──────────────┴──────────────┘
```

升级流程：

1. 新固件下载到**非运行区**
2. 校验 CRC / 签名
3. 写“待切换”标志到备份寄存器或 Flash 标志区
4. 复位
5. Bootloader 检查标志，**切换运行区**
6. 新固件启动成功后，清除标志
7. **如果新固件启动失败（看门狗复位且标志未清），Bootloader 自动回滚**

第 7 步是回滚的关键。实现方式：App 启动后延迟几秒再清标志，期间如果崩溃就会复位，标志还在，Bootloader 就知道要回滚。

### 固件校验

```c
uint32_t crc32(const uint8_t *data, uint32_t len)
{
    uint32_t crc = 0xFFFFFFFFu;
    for (uint32_t i = 0; i < len; i++) {
        crc ^= data[i];
        for (int b = 0; b < 8; b++) {
            crc = (crc >> 1) ^ (0xEDB88320u & (0u - (crc & 1u)));
        }
    }
    return ~crc;
}
```

CRC 只能发现**随机错误**，防不住人为篡改。安全性要求高的场景要用 **ECDSA 签名**：Bootloader 里存公钥，验证固件签名，私钥在服务器。这样即使固件被替换也验不过。

## 学习材料

| 材料 | 类型 | 说明 |
| --- | --- | --- |
| [痞子衡嵌入式 · 博客园](https://www.cnblogs.com/henjay724/) | 🔴 | 启动流程、Bootloader、OTA、Flash 分区，中文最透 |
| [Interrupt by Memfault](https://interrupt.memfault.com/) | 🔴 | 固件更新、崩溃分析、可观测性 |
| [Vivonomicon · 从零写 STM32 裸机](https://vivonomicon.com/) | 🔴 | 不用任何库，从启动文件开始写 |
| [Bootlin · 内核启动与链接](https://bootlin.com/docs/) | 🔴 | 延伸到 Linux 侧 |

## 验收项目

1. 手写一个最小启动文件和链接脚本，裸机点亮 LED，不用任何 IDE 生成代码
2. 实现一个串口 Bootloader，支持 A/B 分区升级和校验失败回滚
3. 读一个真实项目的 map 文件，找出最大的三个 RAM 占用者并优化

## 常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 程序下载后不运行 | 向量表没重定位 | Bootloader 跳转前改 `SCB->VTOR` |
| 跳转到 APP 就 HardFault | 没关中断 / 没设 MSP | 关外设中断、设新栈指针再跳 |
| 全局变量初值丢失 | `.data` 段没拷贝 | 检查启动文件与链接脚本的段名 |
| 未初始化变量不是 0 | `.bss` 没清零 | 同上，确认 `_sbss`/`_ebss` |
| 链接报内存溢出 | RAM 分区没算栈 | 改 `.ld` 里的 `_estack`/`LENGTH` |
| Bootloader 升级变砖 | 没做校验就跳转 | 先校验 CRC/签名，失败留在 Boot |
| A/B 升级后仍跑旧版 | 启动标志没切换 | 用独立标志区 + 双份备份 |
| map 文件和实际不符 | 用了旧的 elf | 清理构建目录重新链接 |
| 中断向量被覆盖 | 段放错位置 | 向量表加 `KEEP`，确认放在 Flash 起始 |

## 在电赛里怎么用

电赛现场很少有时间写完整 Bootloader，但“上电自检 + 分段调试”的思路一样适用：

- 把每个模块的自检串成一个 `selftest()`：[代码模块库](../contest/modules-code/)
- 调参阶段的参数持久化：[按键与 OLED](../contest/modules-code/ui)

## 往下深入

这一页只把 Bootloader 讲到“能跳转”。分区怎么划、失败怎么判、A/B 怎么回滚、OTA 怎么断点续传，单独成页：[Bootloader 与 OTA](./bootloader)。

Flash 的擦写寿命与掉电安全另开一页：[存储与文件系统](./storage)；复位后怎么判断是上电还是看门狗、崩溃现场怎么留：[可靠性设计](./reliability)。
