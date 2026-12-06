---
title: 手撕与笔试
description: "嵌入式现场编码 12 道高频题与限时训练方法：字符串、内存、位操作、链表、环形缓冲、状态机。"
type: guide
stage: 3
direction: shared
level: 2
frequency: high
tags: [面试, 手撕, C语言]
---
# 手撕代码

嵌入式的手撕和互联网不同：**不考算法竞赛题，考你会不会写正确的 C**。

重点在边界、溢出、内存、可读性，而不是时间复杂度。

## 现场编码的评分点

面试官看四件事，按重要性排序：

1. **边界处理**：空指针、长度 0、溢出
2. **正确性**：能跑通，包括异常输入
3. **可读性**：命名、缩进、有没有注释
4. **效率**：最后才看

写完先自己报一遍边界情况，比等面试官指出来强得多。

## 1. 字符串反转

```c
void reverse(char *s)
{
    if (s == NULL) return;
    size_t n = strlen(s);
    for (size_t i = 0; i < n / 2; i++) {
        char t = s[i];
        s[i] = s[n - 1 - i];
        s[n - 1 - i] = t;
    }
}
```

**考点**：空指针、`n == 0`、`n` 为奇数时中间元素不动。

**追问**：不能申请额外空间？上面的写法就是原地交换。

## 2. 实现 memcpy

```c
void *my_memcpy(void *dst, const void *src, size_t n)
{
    if (dst == NULL || src == NULL) return NULL;
    unsigned char *d = dst;
    const unsigned char *s = src;
    while (n--) *d++ = *s++;
    return dst;
}
```

**追问一**：和 `memmove` 的区别？`memcpy` 不处理重叠，`memmove` 会判断方向。

**追问二**：为什么用 `unsigned char *`？按字节拷贝，且避免符号扩展。

**追问三**：怎么优化？按字对齐后一次拷 4/8 字节，尾部再按字节处理。

## 3. 判断大小端

```c
int is_little_endian(void)
{
    const uint16_t v = 0x0102;
    return *(const uint8_t *)&v == 0x02;
}
```

**考点**：不能假设 `int` 是 4 字节，用定长类型。

**追问**：怎么转换？逐字节反转，或用 `__builtin_bswap32`。

## 4. 统计二进制中 1 的个数

```c
int popcount(uint32_t x)
{
    int n = 0;
    while (x) {
        x &= x - 1;      /* 每次消掉最低位的 1 */
        n++;
    }
    return n;
}
```

**追问**：为什么 `x & (x-1)` 能消掉最低位 1？因为减 1 会把最低位的 1 变 0，后面的 0 变 1。

**追问**：有更快的吗？查表法或 `__builtin_popcount`。

## 5. 位操作三件套

```c
#define BIT(n)          (1UL << (n))
#define SET_BIT(x, n)   ((x) |=  BIT(n))
#define CLR_BIT(x, n)   ((x) &= ~BIT(n))
#define TGL_BIT(x, n)   ((x) ^=  BIT(n))
#define GET_BIT(x, n)   (((x) >> (n)) & 1U)
```

**考点**：宏要加括号，否则 `SET_BIT(a | b, 3)` 会出错。

**追问**：怎么一次改多个位？先清掩码再或上新值：

```c
reg = (reg & ~MASK) | (value << SHIFT);
```

## 6. 环形缓冲区

```c
#define RB_SIZE 64

typedef struct {
    uint8_t buf[RB_SIZE];
    volatile uint32_t head;   /* 写 */
    volatile uint32_t tail;   /* 读 */
} ringbuf_t;

int rb_put(ringbuf_t *rb, uint8_t v)
{
    uint32_t next = (rb->head + 1) % RB_SIZE;
    if (next == rb->tail) return -1;    /* 满 */
    rb->buf[rb->head] = v;
    rb->head = next;
    return 0;
}

int rb_get(ringbuf_t *rb, uint8_t *v)
{
    if (rb->head == rb->tail) return -1;  /* 空 */
    *v = rb->buf[rb->tail];
    rb->tail = (rb->tail + 1) % RB_SIZE;
    return 0;
}
```

**考点**：牺牲一个槽位区分空和满；`head` / `tail` 要 `volatile`（中断与主循环共享）。

**追问**：单生产者单消费者怎么免锁？只要各自只写自己的下标，天然无竞争。

**追问**：为什么不直接用 `head == tail` 判满？因为空和满无法区分。

## 7. 单链表反转

```c
typedef struct node {
    int val;
    struct node *next;
} node_t;

node_t *reverse_list(node_t *head)
{
    node_t *prev = NULL;
    while (head) {
        node_t *next = head->next;
        head->next = prev;
        prev = head;
        head = next;
    }
    return prev;
}
```

**考点**：先存 `next` 再改指针，否则断链。

**追问**：怎么判断有环？快慢指针，相遇则有环。

## 8. 字符串转整数

```c
int my_atoi(const char *s)
{
    if (s == NULL) return 0;
    while (*s == ' ') s++;

    int sign = 1;
    if (*s == '+' || *s == '-') sign = (*s++ == '-') ? -1 : 1;

    long v = 0;
    while (*s >= '0' && *s <= '9') {
        v = v * 10 + (*s - '0');
        if (v > INT_MAX) return sign > 0 ? INT_MAX : INT_MIN;
        s++;
    }
    return (int)(sign * v);
}
```

**考点**：前导空格、正负号、溢出、非数字字符。

**追问**：为什么用 `long` 累加？防止中间结果溢出。

## 9. 二分查找

```c
int bsearch_int(const int *a, int n, int key)
{
    int lo = 0, hi = n - 1;
    while (lo <= hi) {
        int mid = lo + (hi - lo) / 2;   /* 防溢出 */
        if (a[mid] == key) return mid;
        if (a[mid] < key) lo = mid + 1;
        else hi = mid - 1;
    }
    return -1;
}
```

**考点**：`lo + (hi - lo) / 2` 而不是 `(lo + hi) / 2`；循环条件是 `<=`。

**追问**：有重复元素怎么找第一个？找到后继续往左收缩。

## 10. 简单状态机

```c
typedef enum { ST_IDLE, ST_RUN, ST_ERR } state_t;

state_t step(state_t s, int event)
{
    switch (s) {
    case ST_IDLE: return event == 1 ? ST_RUN : ST_IDLE;
    case ST_RUN:  return event == 2 ? ST_ERR : ST_RUN;
    case ST_ERR:  return event == 0 ? ST_IDLE : ST_ERR;
    default:      return ST_IDLE;
    }
}
```

**追问**：状态多了怎么办？用表驱动：`{当前状态, 事件} → {下一状态, 动作}`。

## 11. 交换两个数

```c
void swap(int *a, int *b)
{
    if (a == NULL || b == NULL) return;
    int t = *a;
    *a = *b;
    *b = t;
}
```

**追问**：不用临时变量？`a ^= b; b ^= a; a ^= b;`。但要说明：**同一个变量地址会清零**，所以不推荐。

## 12. 内存对齐分配

```c
void *align_alloc(size_t size, size_t align)
{
    void *p = malloc(size + align - 1 + sizeof(void *));
    if (!p) return NULL;

    uintptr_t raw = (uintptr_t)p + sizeof(void *);
    uintptr_t aligned = (raw + align - 1) & ~(align - 1);
    ((void **)aligned)[-1] = p;     /* 记录原始指针，free 时用 */
    return (void *)aligned;
}

void align_free(void *p)
{
    if (p) free(((void **)p)[-1]);
}
```

**考点**：多申请空间、保存原始指针、`align` 必须是 2 的幂。

**追问**：为什么不能直接 `free(aligned)`？因为不是 `malloc` 返回的地址。

## 现场技巧

1. **先问清输入范围**：长度上限、是否可能为 NULL
2. **先写函数签名和注释**，再写实现
3. **写边界检查**，哪怕面试官没要求
4. **写完主动报测试用例**：正常、空、边界、溢出
5. **卡住时说出思路**，别沉默

## 常见扣分点

| 扣分点 | 例子 |
| --- | --- |
| 不检查空指针 | `strlen(NULL)` |
| 无符号数减到负数 | `for (size_t i = n - 1; i >= 0; i--)` 死循环 |
| 宏不加括号 | `#define SQ(x) x*x` |
| 用 `int` 存长度 | 大缓冲区溢出 |
| 拷贝重叠内存 | 该用 `memmove` 用了 `memcpy` |
| 中断里用 `malloc` | 不可重入 |
| 变量名 `a` `b` `c` | 可读性差 |
