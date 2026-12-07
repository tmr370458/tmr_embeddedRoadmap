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
```text

`volatile` 告诉编译器：**每次都要真的读写这块内存，不许缓存到寄存器、不许删掉“看起来没用”的访问**。

不加会出什么事：

```c
uint8_t flag = 0;

void EXTI_IRQHandler(void) { flag = 1; }   /* 在中断里改 */

int main(void) {
    while (flag == 0) { }   /* 编译器可能把 flag 读进寄存器,只读一次 */
    do_something();         /* 永远到不了这里 */
}
```text

开了 `-O2` 之后，`while (flag == 0)` 可能被编译成死循环。加 `volatile` 才对。

反过来，**乱加 `volatile` 也是错的**。它不保证原子性，不保证内存屏障，更不能替代临界区。下面这种写法依然有竞态：

```c
volatile uint32_t counter;
counter++;   /* 读-改-写三条指令,中断打断就丢数据 */
```text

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
```text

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
```text

### 结构体与对齐

```c
struct bad {
    uint8_t  a;   /* 偏移 0 */
    uint32_t b;   /* 偏移 4(中间补 3 字节) */
    uint8_t  c;   /* 偏移 8 */
};                 /* sizeof = 12,不是 6 */
```text

编译器为了访问效率会插入填充字节。两条实用规则：

- **结构体成员按大小从大到小排列**，能减少 padding
- 和外部设备/协议对接时，**必须用 `__attribute__((packed))`**，否则字节错位

```c
typedef struct __attribute__((packed)) {
    uint8_t  head;
    uint16_t len;
    uint8_t  payload[64];
} frame_t;
```text

`packed` 的代价是部分架构上访问非对齐地址会变慢甚至触发异常。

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
```text

这段代码后面会反复用到：串口命令、状态机、中断向量表本质上都是这个模式。

### 环形缓冲区

UART 收数据最典型的场景：中断里写、主循环里读。**不需要关中断就能安全实现**，前提是只有一个生产者、一个消费者：

```c
#define RING_SIZE 256   /* 必须是 2 的幂 */

typedef struct {
    uint8_t           buf[RING_SIZE];
    volatile uint16_t head;   /* 中断里推进 */
    volatile uint16_t tail;   /* 主循环里推进 */
} ring_t;

static inline bool ring_put(ring_t *r, uint8_t byte)
{
    uint16_t next = (uint16_t)((r->head + 1u) & (RING_SIZE - 1u));
    if (next == r->tail) {
        return false;          /* 满了 */
    }
    r->buf[r->head] = byte;
    r->head = next;            /* 最后更新 head,保证顺序 */
    return true;
}

static inline bool ring_get(ring_t *r, uint8_t *byte)
{
    if (r->head == r->tail) {
        return false;          /* 空了 */
    }
    *byte = r->buf[r->tail];
    r->tail = (uint16_t)((r->tail + 1u) & (RING_SIZE - 1u));
    return true;
}
```text

三个容易错的点：

1. **容量是 `RING_SIZE - 1`**，牺牲一个字节区分空和满
2. **先写数据再动 head**，否则消费者可能读到未写完的字节
3. `head`/`tail` 必须是 `volatile`,且最好 16 位对齐以保证单次读写原子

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
