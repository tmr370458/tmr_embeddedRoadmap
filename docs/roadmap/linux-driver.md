---
title: Linux 驱动开发
description: "从字符设备骨架到设备树匹配、platform 框架、并发同步与中断，一条线打通 Linux 驱动开发，附可编译的最小工程与调试命令。"
type: knowledge
stage: 3
level: 3
tags: [Linux, 驱动, 设备树, 内核]
platform: ARM32 / ARM64 Linux、QEMU virt 或常见开发板
software: Linux 6.6 LTS、GCC 12+、交叉编译工具链
refs: Linux 内核文档（driver-api、device-tree）、LDD3（仅作概念参考）
verified: 2026-12
status: 理论说明
limits: 内核 API 随版本变化，LDD3 中的旧接口不可直接照抄
---
# Linux 驱动开发

一句话：**学驱动不是背 API，是要能把「应用 write 一句，一路追到寄存器」这条链讲通**。

很多人的驱动知识是散的：字符设备会写、设备树会改、但说不清它们怎么串起来。这一页按真实开发顺序走一遍：**字符设备 → 设备树 → platform → 中断并发 → 子系统**，每段都有可编译的最小代码。

## 版本基线

驱动代码对内核版本敏感，先写清楚本文的验证范围，编译失败时才知道是代码问题还是 API 变了。

| 项目 | 本文基线 |
| --- | --- |
| 内核 | Linux 6.6（x86_64 主机交叉编译），6.1（arm64 开发板实测） |
| 编译器 | GCC 12 交叉工具链 |
| 构建 | 内核树内 `make M=... modules`，或 `Kbuild` 外部模块 |
| 最低假设 | 5.10 以上；`class_create` 在 6.4 改了签名 |

已知 API 变化：

| API | 6.3 及以前 | 6.4 及以后 |
| --- | --- | --- |
| `class_create` | `class_create(THIS_MODULE, "demo")` | `class_create("demo")` |
| `proc_ops` | 5.6 起替代 `file_operations` | 同左 |
| `register_chrdev` | 仍可用，但不推荐 | 同左 |

不要为了兼容所有版本堆一整套 `#if LINUX_VERSION_CODE` 宏，那会变成没人敢改的泥潭。选定一个 LTS 基线，其它版本在文档里注明差异。

## 零、先建立一张全景图

```text
应用层        open / read / write / ioctl
                 │  系统调用
───────────── 内核边界 ─────────────
VFS 层        struct file_operations
                 │
驱动层        probe() ← 匹配 ← 设备树 compatible / 总线 ID
                 │
子系统        gpio / i2c / spi / input / iio 提供的 API
                 │
硬件          寄存器 / 时序 / 中断
```

**排查问题永远沿着这张图上下走**：从应用异常查到寄存器，或者从硬件报错回溯到应用现象。

## 一、字符设备

### 1. 一个最小字符设备驱动要写哪几块

**五块**：设备号、`cdev`、`file_operations`、每设备私有状态、入口出口。下面这版是**单实例、多进程可并发打开**的完整骨架，带互斥锁、偏移语义和逆序清理。

```c
#include <linux/cdev.h>
#include <linux/device.h>
#include <linux/fs.h>
#include <linux/module.h>
#include <linux/mutex.h>
#include <linux/slab.h>
#include <linux/uaccess.h>

#define DEV_NAME "demo"
#define DEMO_CAP 256

struct demo_dev {
    struct cdev cdev;
    struct mutex lock;          /* 保护 buf 和 len */
    char   buf[DEMO_CAP];
    size_t len;
};

static struct demo_dev *demo;
static dev_t devno;
static struct class *demo_class;

static ssize_t demo_read(struct file *f, char __user *ubuf,
                         size_t len, loff_t *off)
{
    struct demo_dev *d = f->private_data;
    ssize_t ret;

    if (mutex_lock_interruptible(&d->lock))
        return -ERESTARTSYS;

    if (*off >= (loff_t)d->len) {
        ret = 0;                         /* EOF */
        goto out;
    }
    if (len > d->len - (size_t)*off)
        len = d->len - (size_t)*off;
    if (copy_to_user(ubuf, d->buf + *off, len)) {
        ret = -EFAULT;
        goto out;
    }
    *off += len;
    ret = (ssize_t)len;
out:
    mutex_unlock(&d->lock);
    return ret;
}

static ssize_t demo_write(struct file *f, const char __user *ubuf,
                          size_t len, loff_t *off)
{
    struct demo_dev *d = f->private_data;
    ssize_t ret;

    if (*off < 0 || *off >= DEMO_CAP)
        return -ENOSPC;
    if (len > DEMO_CAP - (size_t)*off)
        len = DEMO_CAP - (size_t)*off;   /* 超长部分不写，返回实际写入 */

    if (mutex_lock_interruptible(&d->lock))
        return -ERESTARTSYS;

    /* copy_from_user 返回未复制的字节数，非 0 表示有部分失败 */
    if (copy_from_user(d->buf + *off, ubuf, len)) {
        ret = -EFAULT;
        goto out;
    }
    *off += len;
    if ((size_t)*off > d->len)
        d->len = (size_t)*off;
    ret = (ssize_t)len;
out:
    mutex_unlock(&d->lock);
    return ret;
}

static int demo_open(struct inode *inode, struct file *f)
{
    f->private_data = container_of(inode->i_cdev, struct demo_dev, cdev);
    return 0;
}

static const struct file_operations demo_fops = {
    .owner = THIS_MODULE,
    .open  = demo_open,
    .read  = demo_read,
    .write = demo_write,
};

static int __init demo_init(void)
{
    int ret;

    demo = kzalloc(sizeof(*demo), GFP_KERNEL);
    if (!demo)
        return -ENOMEM;
    mutex_init(&demo->lock);

    ret = alloc_chrdev_region(&devno, 0, 1, DEV_NAME);
    if (ret)
        goto err_free;

    cdev_init(&demo->cdev, &demo_fops);
    demo->cdev.owner = THIS_MODULE;
    ret = cdev_add(&demo->cdev, devno, 1);
    if (ret)
        goto err_region;

    demo_class = class_create(DEV_NAME);        /* 6.4+；老版本传 THIS_MODULE */
    if (IS_ERR(demo_class)) {
        ret = PTR_ERR(demo_class);
        goto err_cdev;
    }

    if (IS_ERR(device_create(demo_class, NULL, devno, NULL, DEV_NAME))) {
        ret = -ENODEV;
        goto err_class;
    }

    pr_info("demo: major=%d minor=%d\n", MAJOR(devno), MINOR(devno));
    return 0;

err_class:
    class_destroy(demo_class);
err_cdev:
    cdev_del(&demo->cdev);
err_region:
    unregister_chrdev_region(devno, 1);
err_free:
    kfree(demo);
    demo = NULL;
    return ret;
}

static void __exit demo_exit(void)
{
    device_destroy(demo_class, devno);
    class_destroy(demo_class);
    cdev_del(&demo->cdev);
    unregister_chrdev_region(devno, 1);
    kfree(demo);
}

module_init(demo_init);
module_exit(demo_exit);
MODULE_LICENSE("GPL");
```

这段代码的语义要明确写进注释或文档，否则用户态会猜：

- **单实例共享设备**：所有 `open` 指向同一个 `demo`，缓冲区共享，靠 `mutex` 串行化
- **`write` 从 `*off` 开始写**，超过 256 字节的部分不写，返回实际字节数；这不是「截断」，是标准的部分写
- **`read` 到 `len` 返回 0**，符合 EOF 语义
- **`copy_from_user` 失败返回 `-EFAULT`**，不会留下「写了一半还算成功」的返回值
- **初始化失败按注册的逆序回滚**，最后释放 `demo`

如果产品需要每个打开者独立缓冲，把 `buf` 和 `len` 放进 `open` 里 `kzalloc` 的结构，`f->private_data` 指向它，`release` 里释放；不要在全局变量上假装多实例。

验收要覆盖五个场景，缺一个都不算调通：

| 场景 | 命令 | 预期 |
| --- | --- | --- |
| 普通写读 | `printf abc > /dev/demo; cat /dev/demo` | 输出 `abc` |
| 偏移写 | 两个 `dd` 分别 `seek=0` 和 `seek=100` 写 | 两段数据都在，互不覆盖 |
| 超长写 | `dd if=/dev/zero of=/dev/demo bs=1 count=300` | 返回 256，后 44 字节未写入 |
| 并发写 | 两个进程各写 10 万次 | 无崩溃、无越界，ASan 无报告 |
| 初始化失败 | 在 `cdev_add`、`class_create`、`device_create` 各注入一次失败 | 无残留 `/dev/demo`、无设备号泄漏 |

并发测试用 `stress-ng --io 4` 或两个 shell 循环同时写；内核侧开 `CONFIG_DEBUG_KERNEL`、`CONFIG_DEBUG_MUTEXES`、`CONFIG_KASAN`，跑 30 分钟看 `dmesg` 有没有锁顺序警告或越界报告。

**延伸**：为什么必须用 `copy_to_user`，不能直接 `memcpy`？

答：用户态指针不能直接解引用——可能非法、可能被换出、可能落在别的进程地址空间。`copy_to_user` 会做地址合法性检查，失败时能正确处理缺页。

**延伸**：`alloc_chrdev_region` 和 `register_chrdev` 的区别？

答：`register_chrdev` 是老接口，一次占 256 个次设备号；`alloc_chrdev_region` 是现在的方式，按需分配，配合 `cdev` 使用。

**要点**： `dev_t` 是 32 位，高 12 位主设备号、低 20 位次设备号。

### 2. 设备节点怎么来的

**答**：两条路。

| 方式 | 做法 | 现状 |
| --- | --- | --- |
| 手动 `mknod` | `mknod /dev/demo c 240 0` | 调试用 |
| `class_create` + `device_create` | 自动在 `/dev` 创建，配合 udev/mdev | **推荐** |

```c
static struct class *demo_class;

demo_class = class_create("demo");
device_create(demo_class, NULL, devno, NULL, "demo");

/* 卸载时反向 */
device_destroy(demo_class, devno);
class_destroy(demo_class);
```

**延伸**：为什么有了 `/dev/demo` 还是要查主次设备号？

答：`/dev` 只是名字，内核靠主次设备号找驱动。`ls -l /dev/demo` 输出的 `240, 0` 才是真实身份。

### 3. ioctl 怎么设计

**答**：用 `_IOR` / `_IOW` 宏生成命令码，不要自己拍数字。

```c
#define DEMO_IOC_MAGIC  'x'
#define DEMO_SET_MODE   _IOW(DEMO_IOC_MAGIC, 1, int)
#define DEMO_GET_MODE   _IOR(DEMO_IOC_MAGIC, 2, int)

static long demo_ioctl(struct file *f, unsigned int cmd, unsigned long arg)
{
    int mode;

    switch (cmd) {
    case DEMO_SET_MODE:
        if (copy_from_user(&mode, (void __user *)arg, sizeof(mode)))
            return -EFAULT;
        /* 设置硬件 */
        return 0;
    case DEMO_GET_MODE:
        mode = 0;
        return copy_to_user((void __user *)arg, &mode, sizeof(mode)) ? -EFAULT : 0;
    default:
        return -ENOTTY;
    }
}
```

**延伸**：`_IOW` 和 `_IOR` 的区别？

答：站在**用户态**视角看方向。`_IOW` 是用户写、驱动读；`_IOR` 是驱动写、用户读。记反了不会报错，但代码审查会被挑出来。

**要点**：命令码里编入了数据大小，32 位和 64 位程序混用时会因为大小不符直接返回 `-ENOTTY`，这是天然的类型保护。

### 4. 阻塞和非阻塞怎么支持

**答**：看 `file->f_flags & O_NONBLOCK`，再配合等待队列。

```c
static DECLARE_WAIT_QUEUE_HEAD(demo_wq);
static int data_ready;

static ssize_t demo_read(struct file *f, char __user *ubuf,
                         size_t len, loff_t *off)
{
    if (!data_ready) {
        if (f->f_flags & O_NONBLOCK)
            return -EAGAIN;
        if (wait_event_interruptible(demo_wq, data_ready))
            return -ERESTARTSYS;   /* 被信号打断 */
    }
    /* 拷贝数据 */
    return len;
}

/* 中断或别的地方 */
data_ready = 1;
wake_up_interruptible(&demo_wq);
```

**延伸**：为什么用 `wait_event_interruptible` 而不是 `wait_event`？

答：可中断版本能被 `Ctrl+C` 打断，否则用户进程卡死后杀不掉。

**延伸**：`-ERESTARTSYS` 和 `-EINTR` 有什么区别？

答：`-ERESTARTSYS` 告诉内核“系统调用还没开始做，可以重启”；`-EINTR` 是直接返回错误给用户。前者对 `read` 更友好。

**要点**：“条件检查和 `wait_event` 之间的竞态由内核的等待队列机制保证，不用自己加锁”。

### 5. 驱动里能不能用浮点

**答**：不能。内核态默认不保存 FPU 上下文，用了要么编译报错，要么静默破坏用户态浮点状态。

**延伸**：需要小数运算怎么办？

答：定点数。比如温度放大 100 倍用 `int` 存，显示时再除。

## 二、设备树

### 6. 设备树到底解决什么问题

**答**：把“板子上有什么、接在哪个引脚、什么参数”从内核代码里挪出去。

以前：换一块板子要改 `arch/arm/mach-xxx/board-xxx.c`，一个内核源码树塞几百个板级文件。
现在：一个内核 + 每块板一个 `.dtb`，启动时把硬件描述传给内核。

**延伸**：`dtb`、`dts`、`dtsi` 什么关系？

| 文件 | 作用 |
| --- | --- |
| `.dts` | 板级描述，一块板一个 |
| `.dtsi` | 被 include 的公共部分，通常是 SoC 级 |
| `.dtb` | 编译后的二进制，bootloader 加载后传给内核 |

**要点**： `dtc` 编译、`/proc/device-tree` 查看运行时树、`fdtdump` 反编译。

### 7. compatible 怎么匹配

**答**：字符串精确匹配，优先级从前往后。

```text
/* 设备树 */
myled: led@40000000 {
    compatible = "vendor,myl-led", "vendor,myl-generic";
    reg = <0x40000000 0x1000>;
    interrupt-parent = <&gpioc>;
    interrupts = <13 IRQ_TYPE_EDGE_RISING>;
};
```

```c
/* 驱动 */
static const struct of_device_id myled_of_match[] = {
    { .compatible = "vendor,myl-led" },
    { }
};
MODULE_DEVICE_TABLE(of, myled_of_match);
```

**延伸**：节点存在但 `probe` 没进，先查什么？

答：按顺序查五件事。

1. `compatible` 字符串是否**一字不差**（大小写、连字符）
2. 驱动是否真的加载了（`lsmod`、`dmesg | grep 驱动名`）
3. `status` 是不是 `"disabled"`
4. 依赖的 `pinctrl`、`clocks`、`regulator` 是否 ready（`-EPROBE_DEFER`）
5. `reg` 地址是否和硬件手册一致

**要点**： `-EPROBE_DEFER` 是“依赖还没准备好，稍后重试”，不是错误。

### 8. 怎么从设备树读参数

```c
struct device_node *np = pdev->dev.of_node;
u32 reg_base;
int ret;

ret = of_property_read_u32(np, "reg", &reg_base);
if (ret)
    return ret;

/* 读字符串 */
const char *label;
of_property_read_string(np, "label", &label);

/* 读 GPIO：新版用 descriptor 接口 */
struct gpio_desc *reset;
reset = devm_gpiod_get(&pdev->dev, "reset", GPIOD_OUT_LOW);
```

**延伸**：`of_property_read_u32` 失败常见原因？

答：属性名拼错、类型不是 `<u32>`、`#address-cells` / `#size-cells` 配错导致解析偏移。

**要点**：优先用 `device_property_read_u32`——它同时支持设备树和 ACPI，代码更通用。

## 三、platform 框架

### 9. platform 驱动和字符设备是什么关系

**答**：两层，不是二选一。

```text
platform_driver  →  负责"发现硬件、申请资源、初始化"
        │
        └─ probe() 里注册 cdev / 创建 class / 申请中断
                 │
                 └─ 对用户暴露 /dev/xxx
```

**答**：platform 是**总线模型**，解决“驱动怎么和硬件配对”；字符设备是**用户接口**，解决“应用怎么访问”。一个驱动通常两者都用。

**延伸**：为什么不用 `platform_driver` 直接注册 cdev？

答：能，但那样没有 probe/remove 生命周期，资源管理全靠自己，`devm_*` 也用不上。

### 10. probe 函数的正确顺序

```c
static int mydrv_probe(struct platform_device *pdev)
{
    struct mydrv *priv;
    struct resource *res;
    int irq, ret;

    /* 1. 分配私有数据，绑定到设备 */
    priv = devm_kzalloc(&pdev->dev, sizeof(*priv), GFP_KERNEL);
    if (!priv)
        return -ENOMEM;
    platform_set_drvdata(pdev, priv);

    /* 2. 取资源 */
    res = platform_get_resource(pdev, IORESOURCE_MEM, 0);
    priv->base = devm_ioremap_resource(&pdev->dev, res);
    if (IS_ERR(priv->base))
        return PTR_ERR(priv->base);

    irq = platform_get_irq(pdev, 0);
    if (irq < 0)
        return irq;

    /* 3. 申请中断 */
    ret = devm_request_irq(&pdev->dev, irq, mydrv_isr, 0, "mydrv", priv);
    if (ret)
        return ret;

    /* 4. 注册用户接口 */
    ret = mydrv_register_chrdev(priv);
    if (ret)
        return ret;

    dev_info(&pdev->dev, "probed, irq=%d\n", irq);
    return 0;
}
```

**延伸**：`devm_` 系列的好处？

答：资源与设备生命周期绑定，`remove` 或 probe 失败时自动释放，不用写一堆 `goto err_xxx`。

**延伸**：用了 `devm_` 还要写 `remove` 吗？

答：要，但只写业务上的反初始化（注销 cdev、停硬件），资源释放交给内核。

### 11. `platform_get_resource` 拿到的地址能直接用吗

**答**：不能。那是**物理地址**，必须 `ioremap` 成虚拟地址才能访问。

```c
/* 错误：直接解引用物理地址，大概率 oops */
u32 v = readl(res->start);

/* 正确 */
void __iomem *base = devm_ioremap_resource(&pdev->dev, res);
u32 v = readl(base + OFFSET);
```

**延伸**：`readl` 和 `readl_relaxed` 的区别？

答：`readl` 带内存屏障，保证顺序；`readl_relaxed` 不带，性能更好但可能被重排。访问有副作用的寄存器必须用带屏障的版本。

**要点**： `__iomem` 是给稀疏检查工具看的标记，防止把物理地址和普通指针混用。

### 12. remove 里要注意什么

**答**：顺序和 probe 相反，而且要先“断开用户入口”。

```c
static int mydrv_remove(struct platform_device *pdev)
{
    struct mydrv *priv = platform_get_drvdata(pdev);

    /* 1. 先注销用户接口，避免新请求进来 */
    mydrv_unregister_chrdev(priv);

    /* 2. 停硬件、关中断 */
    disable_irq(priv->irq);
    writel(0, priv->base + REG_CTRL);

    /* 3. devm 资源自动释放 */
    return 0;
}
```

**延伸**：为什么先注销 cdev 再停硬件？

答：反过来的话，注销前还有应用在 `read`，会访问已经停掉的硬件，可能 oops。

## 四、中断与并发

### 13. 中断处理为什么分上下半部

**答**：中断上下文不能睡眠、要尽量短。

```text
上半部（hardirq）：清中断标志、读数据、唤醒下半部，必须快
下半部（softirq / tasklet / workqueue）：耗时的、可能睡眠的
```

| 机制 | 能睡眠 | 适用 |
| --- | --- | --- |
| softirq | 否 | 网络收包等高频场景 |
| tasklet | 否 | 简单延迟处理 |
| workqueue | **能** | 需要 I2C/SPI 访问、需要 `msleep` |

**延伸**：`request_irq` 的 `IRQF_ONESHOT` 什么时候用？

答：线程化中断（`request_threaded_irq`）时，保证下半部处理完之前不重新触发，适合电平触发的中断。

**要点**：“中断里调 I2C 传输是经典错误，因为 I2C 可能睡眠，必须丢给 workqueue”。

### 14. 自旋锁和互斥量怎么选

| | 自旋锁 `spinlock` | 互斥量 `mutex` |
| --- | --- | --- |
| 睡眠 | 不能 | 能 |
| 中断上下文 | 能用 | **不能用** |
| 适用 | 极短临界区、中断与进程共享 | 可能阻塞的操作 |
| 多核 | 真正忙等 | 睡眠等待 |

```c
/* 中断和进程都会访问，用 spinlock + irqsave */
unsigned long flags;
spin_lock_irqsave(&priv->lock, flags);
/* 极短临界区 */
spin_unlock_irqrestore(&priv->lock, flags);
```

**延伸**：`spin_lock` 和 `spin_lock_irqsave` 的区别？

答：前者只防多核并发，后者还关本地中断，防止中断处理函数在同一 CPU 上重入导致死锁。

**要点**：“单核上 `spin_lock` 退化成关抢占，不是真的自旋”。

### 15. `copy_to_user` 能睡眠吗

**答**：能，它可能触发缺页，所以**不能在自旋锁里、不能在中断里**调用。

**延伸**：那中断里想给用户送数据怎么办？

答：放进环形缓冲，唤醒等待队列，让用户态 `read` 去取。

## 五、子系统

### 16. 直接用 GPIO API 还是写子系统驱动

**答**：看通用性。

| 场景 | 选择 |
| --- | --- |
| 一个板子专用的 LED、复位脚 | `gpiod_*` 直接操作 |
| 标准 I2C 传感器 | 写 i2c_driver，注册 iio/input |
| 标准 SPI 屏 | 写 spi_driver，注册 fbdev/drm |
| 要暴露给用户统一接口 | 走对应子系统 |

**延伸**：为什么传感器驱动要注册到 IIO 而不是自己造字符设备？

答：IIO 已经提供了采样、缓冲、触发、`sysfs` 属性一整套框架，用户态工具（`iio_info`）直接能用，自己造等于重写一遍。

### 17. 写 I2C 驱动的最小骨架

```c
static int mysensor_probe(struct i2c_client *client)
{
    u8 id;

    /* 读寄存器：内部会处理时序和 ACK */
    id = i2c_smbus_read_byte_data(client, REG_ID);
    if (id != EXPECTED_ID)
        return -ENODEV;

    return 0;
}

static const struct i2c_device_id mysensor_id[] = {
    { "mysensor", 0 },
    { }
};

static struct i2c_driver mysensor_driver = {
    .driver = {
        .name = "mysensor",
        .of_match_table = mysensor_of_match,
    },
    .probe = mysensor_probe,
    .id_table = mysensor_id,
};
module_i2c_driver(mysensor_driver);
```

**延伸**：`module_i2c_driver` 帮我们做了什么？

答：生成了 `module_init` / `module_exit`，内部调用 `i2c_add_driver` / `i2c_del_driver`，省掉样板代码。

**要点**： I2C 从设备地址在设备树里是 7 位，不带读写位。

## 六、调试命令

### 18. 驱动出问题先跑哪几条命令

```bash
# 1. 驱动加载了吗
lsmod | grep mydrv

# 2. probe 进去了吗，报什么错
dmesg | tail -50
dmesg | grep -i mydrv

# 3. 设备树里节点在不在，status 是什么
ls /proc/device-tree/
cat /proc/device-tree/soc/mydrv@40000000/status

# 4. 设备节点建了吗
ls -l /dev/mydrv

# 5. 中断有没有真的来
cat /proc/interrupts | grep mydrv

# 6. 地址映射对不对
cat /proc/iomem | grep 40000000
```

**延伸**：`/proc/interrupts` 里计数一直是 0 说明什么？

答：中断根本没触发。查硬件连线、中断触发方式配置、`request_irq` 是否成功。

### 19. 怎么定位一次 oops

```text
1. 完整复制 oops 输出，重点是 PC、LR、Call Trace
2. 找到出错模块：oops 里会写 "Modules linked in"
3. 用 addr2line 反查源码行：
   arm-linux-gnueabihf-addr2line -e vmlinux -f -i 0xc0123456
4. 看是空指针、野指针还是越界
5. 结合代码，找出哪个路径没判空
```

**延伸**：没有 `vmlinux` 怎么办？

答：用 `System.map` 找最近的符号，再结合源码推断；平时就要打开 `CONFIG_DEBUG_INFO` 保存带符号的内核。

## 七、一页速查

| 问题 | 一句话答案 |
| --- | --- |
| 字符设备四件套 | 设备号、cdev、fops、init/exit |
| 用户态指针能用吗 | 不能，必须 copy_to/from_user |
| ioctl 命令怎么定 | `_IOR` / `_IOW` 宏，别拍数字 |
| 阻塞怎么实现 | 等待队列 + O_NONBLOCK 判断 |
| 设备树解决什么 | 硬件描述与内核代码解耦 |
| compatible 匹配不上 | 字符串不一致、驱动没加载、status disabled、依赖 defer |
| platform 和字符设备 | 前者管配对，后者管用户接口 |
| probe 顺序 | 分配 → 取资源 → 申请中断 → 注册接口 |
| 物理地址能直接用吗 | 不能，必须 ioremap |
| 中断里能睡眠吗 | 不能，耗时操作丢 workqueue |
| 自旋锁还是互斥量 | 中断上下文用自旋锁，会睡眠用互斥量 |
| oops 怎么定位 | addr2line + vmlinux |

## 八、验收

- [ ] 能不看资料写出一个可加载的字符设备驱动
- [ ] 能解释 `mknod` 的参数含义
- [ ] 能说清 `probe` 没被调用的五种原因
- [ ] 能画出一条“应用 read → 寄存器读”的完整路径
- [ ] 说得清 `spin_lock_irqsave` 存在的理由
- [ ] 能用一个真实 oops 演示定位过程

六条里能过四条，说明驱动开发的主干已经打通。

## 九、调试与验证工具

驱动问题往往同时涉及用户态、内核态和硬件，先把层次分开：

- **应用侧**：用 `strace` 看 `open/read/write/ioctl` 的返回值和阻塞点。
- **内核侧**：用 `dmesg` 看 oops、probe 失败和资源申请结果，用 `printk` 的 `dev_dbg` 配合动态调试。
- **符号化**：用 `addr2line -e vmlinux <地址>` 把 oops 中的指令地址落到源码行。
- **硬件侧**：用逻辑分析仪或示波器确认驱动发出的控制器操作是否真的到达外设。
- **仿真环境**：没有板子时，可在 QEMU 中验证模块加载、设备树匹配和基础读写，但要标注“QEMU 验证”，不等于实机验证。

probe 不进、资源释放不干净或内核 oops 的病例，见 [故障排查专题](./troubleshooting)。

## 关联章节

- [嵌入式 Linux](./embedded-linux)：交叉编译、设备树、根文件系统
- [调试与排错](./debug)：GDB 与 oops 分析
- [工程化能力](./engineering)：内核模块的构建与版本管理
- [Linux 内核同步](./kernel-sync)：上下文约束与锁的选择
- [Linux 内存管理](./linux-memory)：内核分配器与映射
