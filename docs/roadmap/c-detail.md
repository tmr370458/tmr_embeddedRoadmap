---
title: C 语言细节与陷阱
description: "嵌入式 C 语言的 50 个关键细节：内存布局、指针与数组、关键字、结构体对齐、位运算、编译链接与未定义行为，附代码和验证方法。"
type: knowledge
stage: 0
level: 2
tags: [C语言, 内存, 指针, 编译]
---
# C 语言细节与陷阱

写嵌入式 C，语法只占很小一部分。真正决定代码能不能跑、跑多久不崩的，是**你对内存布局的理解**。

这一页把 50 个最容易出问题的点集中起来，每个都给出代码和验证方式。建议边读边在板子上跑一遍，比看十遍书管用。

## 一、内存与对象模型

### 1. 程序的内存分区

| 段 | 存放 | 位置 | 特点 |
| --- | --- | --- | --- |
| `.text` | 代码、字符串常量 | Flash / 只读 | 只读 |
| `.rodata` | `const` 全局、常量 | Flash / 只读 | 只读 |
| `.data` | 已初始化的全局、静态变量 | Flash 初值 → RAM 运行 | 启动时从 Flash 拷贝 |
| `.bss` | 未初始化或初始化为 0 的全局、静态 | RAM | 启动时清零，不占 Flash |
| 栈 | 局部变量、返回地址 | RAM | 向下生长 |
| 堆 | `malloc` | RAM | 向上生长 |

**延伸**：为什么 `.bss` 不占 Flash？因为它全是 0，启动时清零即可，不需要存初值。

**延伸**：局部变量一定在栈上吗？不一定，`static` 局部在 `.data` / `.bss`，编译器优化后可能只在寄存器里。

### 2. 栈和堆的区别

| | 栈 | 堆 |
| --- | --- | --- |
| 分配方式 | 编译器自动 | `malloc` / `free` |
| 速度 | 快，只移动栈指针 | 慢，要查找空闲块 |
| 大小 | 小（KB 级） | 大（剩余 RAM） |
| 碎片 | 无 | 有 |
| 失败后果 | 栈溢出，直接跑飞 | 返回 NULL，可处理 |

**要点**：嵌入式中尽量不用堆，量产项目基本禁用动态分配，全部静态创建。

### 3. 栈溢出怎么发现

三种方法：

1. 启动时把栈区填魔数（如 `0xDEADBEEF`），定期检查尾部是否被改写
2. 在任务栈底放哨兵，`uxTaskGetStackHighWaterMark()` 看余量
3. 用 MPU 把栈底设为不可访问，溢出立刻触发异常

**延伸**：为什么会栈溢出？递归太深、大数组放局部变量、中断嵌套过深。

### 4. 全局变量和静态变量的区别

```c
int a;              /* 全局：外部可链接，.bss */
static int b;       /* 文件内可见，.bss */

void f(void) {
    static int c;   /* 函数内可见，只初始化一次，.bss */
    int d;          /* 每次调用重新创建，栈 */
}
```

**延伸**：`static` 函数呢？只在当前文件可见，避免符号冲突。

### 5. 局部变量能返回吗

```c
char *bad(void) {
    char buf[16] = "hello";
    return buf;        /* 错：函数返回后栈帧失效 */
}
```

改成 `static char buf[16]`、`malloc`，或由调用方传入缓冲区。

**延伸**：`static` 版本的问题？不可重入，多线程 / 中断里会互相覆盖。

## 二、指针与数组

### 6. 指针和数组的区别

```c
char s[] = "abc";   /* 数组：4 字节（含 '\0'），可修改 */
char *p  = "abc";   /* 指针：指向只读区，修改是 UB */

sizeof(s) == 4;     /* 整个数组，含结尾 '\0' */
strlen(s) == 3;     /* 不含 '\0' */
sizeof(p) == sizeof(char *);  /* 指针本身，大小取决于目标 ABI */
```

数组名在多数表达式里退化为指向首元素的指针，但 `sizeof`、`&`、`sizeof` 之外的初始化不会。

**延伸**：`&s` 和 `s` 的值一样吗？一样，但类型不同：`char (*)[4]` vs `char *`。指针大小在 32 位目标上是 4，在 64 位主机上是 8，不要写死。

### 7. 指针运算

```c
int a[4];
int *p = a;
p + 1;    /* 地址加 sizeof(int)，不是加 1 字节 */
```

**延伸**：`void *` 能运算吗？标准不允许，GCC 扩展按 1 字节处理。

### 8. 数组指针和指针数组

```c
int *a[4];      /* 指针数组：4 个 int 指针 */
int (*b)[4];    /* 数组指针：指向 4 个 int 的数组 */
```

**记忆法**：看 `[]` 和 `*` 谁先结合。

### 9. 函数指针

```c
typedef void (*handler_t)(int);
handler_t table[4] = { on_a, on_b, on_c, on_d };
table[2](42);
```

**用途**：回调、状态机、中断向量表、驱动 `file_operations`。

**延伸**：函数指针和 `void *` 能互转吗？标准不允许，POSIX 允许。

### 10. 二级指针

```c
void alloc(char **p) {
    *p = malloc(16);   /* 修改调用方的指针本身 */
}
```

**延伸**：什么时候需要二级指针？要修改指针的值（分配内存、链表头插入）时。

### 11. const 与指针的四种组合

```c
const char *p;         /* 指向的内容不可改 */
char * const p;        /* 指针本身不可改 */
const char * const p;  /* 都不可改 */
char const *p;         /* 同第一种 */
```

**记忆法**：`const` 在 `*` 左边修饰内容，在右边修饰指针。

### 12. 空指针与野指针

- 空指针：值为 `NULL`，解引用是 UB
- 野指针：未初始化或已释放，指向未知地址
- 悬垂指针：指向已释放的内存

**防御**：定义即初始化、`free` 后置 NULL、函数入口检查。

## 三、关键字

### 13. volatile

**答**：禁止编译器优化对该变量的访问，每次从内存读。

**三层追问**：

1. 什么时候必须用？被中断修改的变量、硬件寄存器、多线程共享标志
2. 它保证原子性吗？**不保证**，`i++` 仍是读-改-写
3. 它提供内存屏障吗？**不提供**，多核要用 `__DMB()` 或 `atomic_t`

**要点**：“加 volatile 不等于线程安全”。

### 14. const 的作用

- 修饰变量：只读，编译期可优化
- 修饰指针：见第 11 题
- 修饰函数参数：表明不修改入参，是接口契约
- 修饰函数返回值：防止 `if (f() = x)` 这类误写

**延伸**：`const` 变量真的不能改吗？能，通过强制类型转换或指针，但那是 UB。

### 15. static 的三种用法

| 位置 | 作用 |
| --- | --- |
| 全局变量 / 函数 | 文件内可见，避免符号冲突 |
| 局部变量 | 生命周期延长到程序结束，只初始化一次 |
| 函数内 | 同上，且不可重入 |

**延伸**：为什么嵌入式爱用 `static`？减少符号冲突、便于模块化、便于编译器优化。

### 16. extern

声明变量或函数在别处定义，告诉编译器“先别报错，链接时去找”。

**延伸**：`extern` 和 `#include` 的区别？前者是声明，后者是文本替换。

### 17. register

建议编译器把变量放寄存器。现代编译器基本忽略，不要用。

### 18. inline

建议内联展开，消除函数调用开销。**只是建议**，编译器可以不采纳。

**延伸**：`static inline` 在头文件里的作用？每个编译单元生成一份，避免多重定义。

### 19. typedef 与 #define 的区别

```c
typedef unsigned int uint32_t;   /* 类型别名，编译器处理 */
#define UINT32 unsigned int      /* 文本替换，预处理器处理 */
```

**延伸**：`typedef int *pint;` 和 `#define pint int *` 的区别？后者 `pint a, b;` 只有 `a` 是指针。

### 20. sizeof 与 strlen

```c
char s[] = "abc";
sizeof(s) == 4;   /* 含 '\0'，编译期常量 */
strlen(s) == 3;   /* 不含 '\0'，运行期计算 */
```

**延伸**：`sizeof` 是函数吗？不是，是运算符，编译期求值（VLA 除外）。

## 四、结构体与对齐

### 21. 结构体对齐规则

1. 每个成员相对结构体起始地址的偏移，是自身对齐值的整数倍
2. 结构体总大小是其最大成员对齐值的整数倍

```c
struct A {
    char  a;    /* 0 */
    int   b;    /* 4–7 */
    char  c;    /* 8 */
    short d;    /* 10–11 */
};              /* sizeof = 12 */
```

### 22. 怎么优化结构体大小

按成员大小降序排列：

```c
struct B {
    int   b;    /* 0–3 */
    short d;    /* 4–5 */
    char  a;    /* 6 */
    char  c;    /* 7 */
};              /* sizeof = 8 */
```

### 23. #pragma pack(1) 的代价

取消填充，节省空间，但非对齐访问在部分架构触发异常，ARMv7-M 支持但更慢。

**延伸**：什么时候必须用？协议帧、Flash 存储结构、与硬件寄存器布局对齐。

### 24. 位域

```c
struct {
    unsigned flag  : 1;
    unsigned mode  : 3;
    unsigned value : 12;
} cfg;
```

**延伸**：位域的坑？布局依赖编译器、不能取地址、跨平台不可移植。寄存器操作建议用位运算而不是位域。

### 25. 结构体赋值与比较

```c
struct A x, y;
x = y;                    /* 可以，逐字节拷贝（含填充） */
if (x == y) { }           /* 错，结构体不能直接比较 */
memcmp(&x, &y, sizeof(x)); /* 有风险，填充字节内容不确定 */
```

## 五、位运算

### 26. 常用位操作

```c
#define BIT(n)        (1UL << (n))
#define SET(x, n)     ((x) |=  BIT(n))
#define CLR(x, n)     ((x) &= ~BIT(n))
#define TGL(x, n)     ((x) ^=  BIT(n))
#define GET(x, n)     (((x) >> (n)) & 1U)
```

**延伸**：宏为什么要加括号？`SET(a | b, 3)` 不加括号会算错。

### 27. 一次修改多个位

```c
reg = (reg & ~MASK) | (value << SHIFT);
```

先清掩码再或新值，避免影响其他位。

### 28. 判断 2 的幂

```c
int is_pow2(unsigned x) { return x && !(x & (x - 1)); }
```

### 29. 统计 1 的个数

```c
int popcount(uint32_t x) {
    int n = 0;
    while (x) { x &= x - 1; n++; }
    return n;
}
```

**延伸**：`x & (x-1)` 为什么能消掉最低位的 1？减 1 把最低位 1 变 0、后面的 0 变 1，与运算后只剩高位。

### 30. 大小端判断与转换

```c
int is_le(void) {
    const uint16_t v = 0x0102;
    return *(const uint8_t *)&v == 0x02;
}

uint32_t swap32(uint32_t x) {
    return ((x & 0xFF000000) >> 24) | ((x & 0x00FF0000) >> 8)
         | ((x & 0x0000FF00) << 8)  | ((x & 0x000000FF) << 24);
}
```

**延伸**：网络字节序是什么？大端。转换用 `htonl` / `ntohl`。

## 六、编译与链接

### 31. 从源码到可执行文件的四步

```text
预处理(.i) → 编译(.s) → 汇编(.o) → 链接(elf)
```

| 阶段 | 工具 | 做什么 |
| --- | --- | --- |
| 预处理 | `gcc -E` | 展开宏、包含头文件、条件编译 |
| 编译 | `gcc -S` | 生成汇编 |
| 汇编 | `gcc -c` | 生成目标文件 |
| 链接 | `ld` | 合并段、解析符号、重定位 |

### 32. 宏与函数的区别

| | 宏 | 函数 |
| --- | --- | --- |
| 时机 | 预处理，文本替换 | 运行期调用 |
| 开销 | 无调用开销，但代码膨胀 | 有调用开销 |
| 调试 | 难，看不到 | 容易 |
| 类型检查 | 无 | 有 |

### 33. 头文件为什么要有守卫

```c
#ifndef XXX_H
#define XXX_H
/* 内容 */
#endif
```

或者 `#pragma once`。防止重复包含导致重定义。

### 34. 声明与定义的区别

- 声明：告诉编译器有这个东西（`extern int a;`）
- 定义：真正分配空间或给出实现（`int a;`）

**延伸**：头文件里能定义变量吗？不能，会被多个编译单元重复定义（C99 的 `inline` 除外）。

### 35. 链接错误怎么排查

| 错误 | 原因 |
| --- | --- |
| `undefined reference` | 函数声明了但没定义，或没链接对应库 |
| `multiple definition` | 变量定义写在头文件里 |
| `cannot find -lxxx` | 库路径不对，用 `-L` 指定 |

**方法**：`nm` 看符号，`ldd` 看依赖，`-Wl,--trace-symbol` 追踪。

### 36. map 文件看什么

- 各段的大小和地址，判断 RAM / Flash 是否够用
- 符号地址，定位死机时的函数
- 哪些库被链接进来，找体积异常的原因

**要点**：“`.bss` 突然变大，通常是加了个大数组”。

## 七、未定义行为

### 37. 常见 UB

| 行为 | 例子 |
| --- | --- |
| 有符号整数溢出 | `INT_MAX + 1` |
| 数组越界 | `a[10]`（长度 10） |
| 空指针解引用 | `*p`，`p == NULL` |
| 未初始化变量读取 | `int x; return x;` |
| 同一表达式多次修改 | `i = i++ + 1` |
| 释放后使用 | `free(p); *p = 1;` |
| 严格别名违规 | 用 `int *` 读 `float` 的内存 |

**要点**：UB 不是“结果不确定”，而是“编译器可以做任何事”，包括删掉你的检查。

### 38. 有符号溢出为什么危险

编译器可以假设有符号溢出不发生，从而优化掉溢出检查：

```c
if (x + 1 < x) { /* 处理溢出 */ }   /* 可能被优化掉 */
```

**对策**：用无符号数做溢出检查，或用 `__builtin_add_overflow`。

### 39. 严格别名

不同类型的指针指向同一块内存，编译器可能假设它们不重叠，从而重排读写顺序。

**对策**：用 `memcpy`、`union`（GCC 扩展）、或加 `-fno-strict-aliasing`。

## 八、手撕常考

### 40. 实现 memcpy

```c
void *my_memcpy(void *dst, const void *src, size_t n) {
    if (!dst || !src) return NULL;
    unsigned char *d = dst;
    const unsigned char *s = src;
    while (n--) *d++ = *s++;
    return dst;
}
```

**延伸**：和 `memmove` 的区别？后者处理重叠。

### 41. 环形缓冲区

```c
#define N 64
typedef struct { uint8_t buf[N]; volatile uint32_t h, t; } rb_t;

int rb_put(rb_t *r, uint8_t v) {
    uint32_t n = (r->h + 1) % N;
    if (n == r->t) return -1;
    r->buf[r->h] = v; r->h = n; return 0;
}
```

**考点**：牺牲一个槽位区分空满；单生产者单消费者可以无锁，但需要索引访问确实原子（查目标内核手册，不能只看对齐），并用 release/acquire 或 `__DMB()` 保证数据先于索引可见。`volatile` 只阻止编译器优化，不提供原子性和内存序，不能单独作为同步手段；做不到无锁条件时，用关中断临界区最稳。

### 42. CRC16

```c
uint16_t crc16(const uint8_t *d, size_t n) {
    uint16_t crc = 0xFFFF;
    while (n--) {
        crc ^= *d++;
        for (int i = 0; i < 8; i++)
            crc = (crc & 1) ? (crc >> 1) ^ 0xA001 : crc >> 1;
    }
    return crc;
}
```

**延伸**：为什么用 CRC 不用校验和？CRC 对突发错误检测能力更强。

### 43. 字符串反转

```c
void reverse(char *s) {
    if (!s) return;
    size_t n = strlen(s);
    for (size_t i = 0; i < n / 2; i++) {
        char t = s[i]; s[i] = s[n-1-i]; s[n-1-i] = t;
    }
}
```

### 44. atoi

```c
int my_atoi(const char *s) {
    if (!s) return 0;
    while (*s == ' ') s++;
    int sign = 1;
    if (*s == '+' || *s == '-') sign = (*s++ == '-') ? -1 : 1;
    long v = 0;
    while (*s >= '0' && *s <= '9') {
        v = v * 10 + (*s++ - '0');
        if (v > INT_MAX) return sign > 0 ? INT_MAX : INT_MIN;
    }
    return (int)(sign * v);
}
```

**考点**：空格、符号、溢出、非法字符。

### 45. 链表反转

```c
node_t *rev(node_t *h) {
    node_t *p = NULL;
    while (h) { node_t *n = h->next; h->next = p; p = h; h = n; }
    return p;
}
```

### 46. 状态机

```c
typedef enum { IDLE, RUN, ERR } st_t;
st_t step(st_t s, int e) {
    switch (s) {
    case IDLE: return e == 1 ? RUN : IDLE;
    case RUN:  return e == 2 ? ERR : RUN;
    case ERR:  return e == 0 ? IDLE : ERR;
    default:   return IDLE;
    }
}
```

**延伸**：状态多了怎么办？表驱动 `{状态, 事件} → {下一状态, 动作}`。

### 47. 内存对齐分配

```c
void *align_alloc(size_t size, size_t align) {
    void *p = malloc(size + align - 1 + sizeof(void *));
    if (!p) return NULL;
    uintptr_t raw = (uintptr_t)p + sizeof(void *);
    uintptr_t a = (raw + align - 1) & ~(align - 1);
    ((void **)a)[-1] = p;
    return (void *)a;
}
```

### 48. 二分查找

```c
int bsearch_int(const int *a, int n, int key) {
    int lo = 0, hi = n - 1;
    while (lo <= hi) {
        int mid = lo + (hi - lo) / 2;
        if (a[mid] == key) return mid;
        if (a[mid] < key) lo = mid + 1; else hi = mid - 1;
    }
    return -1;
}
```

**考点**：`lo + (hi - lo) / 2` 防溢出。

### 49. 字节序转换

```c
uint32_t be32(uint32_t x) {
    return (x >> 24) | ((x >> 8) & 0xFF00)
         | ((x << 8) & 0xFF0000) | (x << 24);
}
```

### 50. 位图

```c
void bitmap_set(uint8_t *m, int i) { m[i >> 3] |=  (1u << (i & 7)); }
void bitmap_clr(uint8_t *m, int i) { m[i >> 3] &= ~(1u << (i & 7)); }
int  bitmap_get(const uint8_t *m, int i) { return (m[i >> 3] >> (i & 7)) & 1; }
```

**用途**：任务就绪表、中断标志、大块状态标记。

## 怎么练

1. 每个知识点都在板子上写一个最小验证程序，别只看
2. 讲不顺的标红，第二天只补红的
3. 每个知识点对应一个**自己踩过的坑**，比记结论有用
4. 手撕题（`memcpy`、环形缓冲、CRC）在纸上写一遍，不查资料

**判断标准**：能连续讲 3 分钟，且能回答两层延伸问题，才算真的掌握了。

## 常见错误

| 错误 | 例子 |
| --- | --- |
| 不检查空指针 | `strlen(NULL)` |
| 无符号数减到负数 | `for (size_t i = n-1; i >= 0; i--)` 死循环 |
| 宏不加括号 | `#define SQ(x) x*x` |
| 用 `int` 存长度 | 大缓冲区溢出 |
| 拷贝重叠内存 | 该用 `memmove` 用了 `memcpy` |
| 中断里用 `malloc` | 不可重入 |
| 变量名 `a` `b` `c` | 可读性差 |
