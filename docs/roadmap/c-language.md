---
title: C 语言
description: "嵌入式的 C 和“考试里的 C”不是一回事。这里不需要你刷算法题，但必须彻底搞懂四件事：指针、结构体、位运算、内存布局。"
type: knowledge
stage: 0
tags: [C语言, 指针, 内存]
---
# C 语言

## 要解决的问题

嵌入式的 C 和“考试里的 C”不是一回事。这里不需要你刷算法题，但必须彻底搞懂四件事：指针、结构体、位运算、内存布局。

## 前置知识

无。会基本语法即可开始。

## 必须掌握

- 指针与数组的关系，指针的指针
- 结构体、位域、`union`
- 位运算：置位、清位、取反、移位，以及寄存器操作的惯用写法
- `volatile` 为什么必须加，不加会出什么事
- `const`、`static`、`extern` 在嵌入式里的实际含义
- 栈、堆、`.data`、`.bss`、`.text` 段的分布
- 函数指针与回调
- 大小端、对齐、`packed`

## 核心知识

### volatile：编译器不能优化掉的那部分

```c
volatile uint32_t * const GPIOA_ODR = (uint32_t *)0x40020014;
*GPIOA_ODR |= (1u << 5);
```

`volatile` 告诉编译器：**每次都要真的读写这块内存，不许缓存到寄存器、不许删掉“看起来没用”的访问**。

不加会出什么事：

```c
uint8_t flag = 0;

void EXTI_IRQHandler(void) { flag = 1; }   /* 在中断里改 */

int main(void) {
    while (flag == 0) { }   /* 编译器可能把 flag 读进寄存器,只读一次 */
    do_something();         /* 永远到不了这里 */
}
```

开了 `-O2` 之后，`while (flag == 0)` 可能被编译成死循环。加 `volatile` 才对。

反过来，**乱加 `volatile` 也是错的**。它不保证原子性，不保证内存屏障，更不能替代临界区。下面这种写法依然有竞态：

```c
volatile uint32_t counter;
counter++;   /* 读-改-写三条指令,中断打断就丢数据 */
```

正确的分工是：

- **MMIO 寄存器**：用 `volatile`，因为它要求每次访问都真的落到总线上
- **ISR 与主循环共享的标志或索引**：`volatile` 只解决「编译器看不见」，还要用临界区、原子操作或 acquire/release 语义解决「CPU 和编译器重排」
- **多字节共享数据**：优先关中断保护，或使用双缓冲加发布指针；不要指望两次 8 位读写天然原子

```c
/* Cortex-M 上的最小临界区：保存并恢复 PRIMASK，支持嵌套 */
static inline uint32_t crit_enter(void)
{
    uint32_t pm = __get_PRIMASK();
    __disable_irq();
    return pm;
}

static inline void crit_exit(uint32_t pm)
{
    __set_PRIMASK(pm);
}

uint32_t snapshot(void)
{
    uint32_t pm = crit_enter();
    uint32_t v = shared_counter;   /* 读-改-写整体受保护 */
    crit_exit(pm);
    return v;
}
```

临界区要短。关中断 10us 就足以让一个 115200 的串口丢字节，所以临界区里只做复制和指针交换，不做浮点、打印和 Flash 操作。

### 位运算的四种基本操作

| 目的 | 写法 | 说明 |
| --- | --- | --- |
| 置位 | `x \|= (1u << n)` | 把第 n 位置 1 |
| 清位 | `x &= ~(1u << n)` | 把第 n 位置 0 |
| 取反 | `x ^= (1u << n)` | 翻转第 n 位 |
| 读取 | `(x >> n) & 1u` | 判断第 n 位 |

寄存器操作的标准形式：

```c
/* 清除 BIT[3:2] 再写入新值,不能直接赋值,否则会破坏其他位 */
REG = (REG & ~(0x3u << 2)) | (value << 2);
```

这就是读-改-写。**如果这个寄存器在中断里也被改，就必须关中断或用位带/原子指令**。

### 内存分段

编译出来的程序在 Flash 和 RAM 里是分段的，理解它才能看懂 map 文件：

| 段 | 位置 | 内容 | 是否占 RAM |
| --- | --- | --- | --- |
| `.text` | Flash | 机器码、常量 | 否 |
| `.rodata` | Flash | `const` 全局、字符串 | 否 |
| `.data` | Flash + RAM | 带初值的全局/静态变量 | 是 |
| `.bss` | RAM | 初值为 0 的全局/静态变量 | 是 |
| `heap` | RAM | `malloc` 分配 | 是 |
| `stack` | RAM | 局部变量、返回地址 | 是 |

关键洞察：**`.data` 段的初值存在 Flash 里，启动时由 `Reset_Handler` 拷贝到 RAM**。这就是为什么全局变量的初值能在 `main` 之前就位。

```c
int a = 5;          /* .data,占 Flash(初值5) + RAM */
int b;              /* .bss,只占 RAM */
const int c = 7;    /* .rodata,只占 Flash */
void f(void) {
    int d = 1;      /* 栈,函数返回就没了 */
    static int e;   /* .bss */
}
```

### 结构体与对齐

```c
struct bad {
    uint8_t  a;   /* 偏移 0 */
    uint32_t b;   /* 偏移 4(中间补 3 字节) */
    uint8_t  c;   /* 偏移 8 */
};                 /* sizeof = 12,不是 6 */
```

编译器为了访问效率会插入填充字节。结构体成员按大小从大到小排列，能减少 padding。

**`packed` 不是协议序列化方案。** `__attribute__((packed))` 是 GCC/Clang 的编译器扩展，不是标准 C；它只是告诉编译器「不要插填充」，既不处理字节序，也不处理位域布局、版本兼容和非法输入。把收到的字节流直接强转成 `packed` 结构体指针，还可能在严格对齐的架构上触发异常，或者违反有效类型规则。需要一次性拷贝时，优先 `memcpy` 到对齐的普通结构体，再按字段处理。

`packed` 只适合一种场景：**同一编译器、同一 ABI、双方都明确知道布局**的共享内存或寄存器映射。跨设备通信应当逐字节编解码：

```c
/* 帧格式：AA 55 | len(1B) | seq(2B, 大端) | payload | crc16(2B, 大端) */
typedef struct {
    uint8_t  len;
    uint16_t seq;
    uint8_t  payload[64];
} frame_t;

static uint16_t crc16(const uint8_t *data, size_t n);

static uint16_t rd_be16(const uint8_t *p)
{
    return (uint16_t)((uint16_t)p[0] << 8 | p[1]);
}

static void wr_be16(uint8_t *p, uint16_t v)
{
    p[0] = (uint8_t)(v >> 8);
    p[1] = (uint8_t)v;
}

int frame_decode(const uint8_t *buf, size_t n, frame_t *out)
{
    if (n < 8 || buf[0] != 0xAA || buf[1] != 0x55)
        return -1;
    uint8_t len = buf[2];
    if (len > sizeof(out->payload) || n != (size_t)len + 7)
        return -1;
    if (crc16(buf, n - 2) != rd_be16(buf + n - 2))
        return -1;
    out->len = len;
    out->seq = rd_be16(buf + 3);
    memcpy(out->payload, buf + 5, len);
    return 0;
}
```

这样写多几行，但端序、长度、截断、超长和校验都在明处。真正的可移植性来自「显式编码规则」，不是来自一个编译器扩展。

### 函数指针与命令分发

嵌入式里代替一大堆 `if/else` 的标准写法：

```c
typedef void (*cmd_handler_t)(const char *arg);

typedef struct {
    const char   *name;
    cmd_handler_t handler;
} cmd_entry_t;

static void cmd_led(const char *arg)   { /* ... */ }
static void cmd_reset(const char *arg) { /* ... */ }

static const cmd_entry_t cmd_table[] = {
    { "led",   cmd_led   },
    { "reset", cmd_reset },
};

void dispatch(const char *name, const char *arg) {
    for (size_t i = 0; i < sizeof(cmd_table) / sizeof(cmd_table[0]); i++) {
        if (strcmp(cmd_table[i].name, name) == 0) {
            cmd_table[i].handler(arg);
            return;
        }
    }
}
```

这段代码后面会反复用到：串口命令、状态机、中断向量表本质上都是这个模式。

### 环形缓冲区

UART 收数据最典型的场景：**中断里写、主循环里读**，只有一个生产者、一个消费者（SPSC）。先明确场景：单核 MCU、ISR 与主循环共享，不涉及多核。

**先纠正一个常见误解**：`volatile` 只约束编译器不要缓存该对象的访问；它不提供原子性，也不是内存屏障。变量对齐也不自动等于原子访问——是否原子取决于具体的指令、总线、存储类型和芯片手册的实现说明。8 位 MCU 上的 16 位索引读写可能拆成两条指令，Cortex-M 的某些对齐访问也有前提，必须查对应内核的 TRM，而不是靠「对齐了就行」。

在单核 MCU 上，最不需要证明的就是**关中断临界区**版本：

```c
#define RING_SIZE 256u   /* 必须是 2 的幂 */

typedef struct {
    uint8_t  buf[RING_SIZE];
    uint16_t head;       /* ISR 写、主循环读 */
    uint16_t tail;       /* 主循环写、ISR 读 */
} ring_t;

static inline void irq_lock(uint32_t *pm)
{
    *pm = __get_PRIMASK();
    __disable_irq();
    __asm volatile("" ::: "memory");   /* 编译器屏障 */
}

static inline void irq_unlock(uint32_t pm)
{
    __asm volatile("" ::: "memory");
    __set_PRIMASK(pm);
}

/* 在 ISR 中调用：put 不可重入 */
static inline bool ring_put(ring_t *r, uint8_t byte)
{
    uint32_t pm;
    bool ok = false;

    irq_lock(&pm);
    uint16_t next = (uint16_t)((r->head + 1u) & (RING_SIZE - 1u));
    if (next != r->tail) {
        r->buf[r->head] = byte;
        r->head = next;
        ok = true;
    }
    irq_unlock(pm);
    return ok;
}

/* 在主循环中调用 */
static inline bool ring_get(ring_t *r, uint8_t *byte)
{
    uint32_t pm;
    bool ok = false;

    irq_lock(&pm);
    if (r->head != r->tail) {
        *byte = r->buf[r->tail];
        r->tail = (uint16_t)((r->tail + 1u) & (RING_SIZE - 1u));
        ok = true;
    }
    irq_unlock(pm);
    return ok;
}
```

这个版本在**任何单核 MCU** 上都成立：两个函数都在关中断区间内完成索引和数据的读写，不依赖 `volatile` 的原子性，也不依赖编译器重排。代价是临界区，里面只做几次内存访问，长度是微秒级以内。

如果确实要无锁，就要明确写出成立条件，而不是靠 `volatile`：

```c
#include <stdatomic.h>

typedef struct {
    uint8_t buf[RING_SIZE];
    atomic_uint_least16_t head, tail;
} ring_atomic_t;

_Static_assert(ATOMIC_INT_LOCK_FREE == 2,
               "ISR 场景要求原子操作无锁，不能调用库函数");

/* 生产者：先写数据，再 release 发布 head */
r->buf[h] = byte;
atomic_store_explicit(&r->head, next, memory_order_release);

/* 消费者：acquire 读 head，再读数据，最后 release 推进 tail */
```

注意三点：

1. **`atomic_*` 必须 lock-free**。如果编译器在 Cortex-M0 上把 16 位原子操作实现成库调用，在 ISR 里用可能不安全，必须查 `atomic_is_lock_free()` 和反汇编
2. **生产者只写 head、消费者只写 tail**，不能两边都改同一个索引
3. 容量是 `RING_SIZE - 1`，牺牲一个槽位区分空和满；先写数据，再发布索引

### C 对象模型与未定义行为

很多「玄学 bug」不是语法错，而是违反了 C 的对象模型。下面五组规则值得单独记住，标准版本以 C11 为准。

**1. 存储期决定生命周期**

```c
int *bad(void) {
    int x = 1;
    return &x;        /* x 的自动存储期在函数返回时结束 */
}

static int y;         /* 静态存储期，整个程序期间有效 */
```

自动、静态、线程、动态四种存储期，决定对象什么时候创建、什么时候销毁。返回局部变量地址、释放后继续使用，都是 UB。

**2. 有效类型与严格别名**

```c
float f = 1.0f;
uint32_t u = *(uint32_t *)&f;   /* 违反严格别名，UB */

uint32_t v;
memcpy(&v, &f, sizeof v);       /* 正确：按字节复制对象表示 */
```

用 `int *` 去读一个 `float` 对象，编译器有权假设两者不重叠。需要看位模式时用 `memcpy` 或 `unsigned char *`，后者可以合法访问任何对象的字节。

**3. 整数提升与有符号溢出**

```c
uint8_t a = 200, b = 100;
int     s = a + b;        /* 提升为 int，结果 300，安全 */
uint8_t c = (uint8_t)(a + b);  /* 截断为 44，需明确说明 */

int max = INT_MAX;
max + 1;                  /* 有符号溢出，UB，不是「变成负数」 */
```

无符号运算按 2 的幂回绕，有符号溢出是 UB。嵌入式里做时间差、计数器比较时，优先用无符号减法。

**4. 指针算术只在同一数组内合法**

```c
int a[4];
int *p = a + 4;      /* 指向末尾后一个位置，合法但不能解引用 */
int *q = a + 5;      /* UB，即使不解引用 */
```

跨对象比较指针大小、对空指针做算术、越界一字节取地址，都不是「差不多能用」，而是标准意义上的未定义。

**5. 求值顺序与序列点**

```c
int i = 0;
i = i++ + ++i;       /* 未定义：同一对象被多次无序列修改 */

int x = f() + g();   /* 两个函数谁先调用未指定，但都不算 UB */
```

「未指定」允许编译器任选一种，「未定义」则什么都不保证。面试里常把两者混为一谈。

写嵌入式代码时，还有两类高频 UB：一是解引用未对齐指针，二是把 `volatile` 当成原子或屏障。前者在 Cortex-M0 上直接 HardFault，后者在优化等级变化时随机翻车。

## 学习材料

| 材料 | 类型 | 说明 |
| --- | --- | --- |
| 《C 程序设计语言》K&R | 📕 | 薄，但指针那几章值得反复读 |
| 《深入理解计算机系统》CSAPP 第 2、3 章 | 📕 | 补内存布局和汇编视角 |
| 《嵌入式 C 语言编程实践》 | 📕 | 偏工程写法，讲 MISRA 和常见坑 |
| [cppreference C 语言部分](https://en.cppreference.com/w/c) | 🌐 | 查语法细节最准 |
| [Embedded Artistry · C 系列](https://embeddedartistry.com/blog/) | 🟡 | 讲 `volatile`、位域、链接期问题，工程视角 |

## 验收项目

不看任何教程，手写以下内容并解释每一行：

1. 一个 `struct` 表示 GPIO 寄存器组，用位域访问单个位
2. 一个环形缓冲区（UART 接收用），支持中断里写、主循环里读
3. 用函数指针实现一个简单的命令分发表
4. 画出上面程序的 map 文件，指出每个变量在哪个段

做不出来就回到上面材料对应章节，不要往下走。

## 往下深入

对齐规则、未定义行为、编译链接、`memcpy` 与环形缓冲的手写实现，集中在 [C 语言细节与陷阱](./c-detail)。
