---
title: 嵌入式 Linux
description: "不是所有嵌入式岗位都需要，但会 Linux 的 MCU 工程师溢价明显。这一阶段可以作为可选项，按目标岗位决定投入。"
type: knowledge
stage: 3
tags: [Linux, 设备树, 驱动]
---
# 嵌入式 Linux

## 要解决的问题

不是所有嵌入式岗位都需要，但**会 Linux 的 MCU 工程师溢价明显**。这一阶段可以作为可选项，按目标岗位决定投入。

## 前置知识

C 语言扎实 + 阶段 2 完成 + 基本命令行操作。

## 必须掌握

- Linux 基础：文件系统、权限、进程、shell 脚本
- 交叉编译：工具链、sysroot、动态库依赖
- 构建系统：Buildroot 或 Yocto（先 Buildroot）
- 设备树：节点、属性、`compatible` 匹配
- 内核模块：字符设备驱动、`ioctl`、中断与并发
- 常用总线子系统：I2C / SPI 驱动模型
- 调试：`dmesg`、`strace`、`gdbserver`

## 核心知识

### 交叉编译为什么容易出问题

在 x86 上给 ARM 编程序，涉及三套路径：

```text
宿主机           工具链                 目标机
x86_64   ──►  arm-linux-gnueabihf-gcc  ──►  ARM 板子
              附带 sysroot(目标机的头文件和库)
```

最常见的错误：**编出来的程序在板子上跑不起来，提示 “No such file or directory”**。

这通常不是文件不存在，而是**解释器路径不存在**。用 `readelf` 查：

```bash
readelf -l hello | grep interpreter
# [Requesting program interpreter: /lib/ld-linux-armhf.so.3]
```

板子上如果没有这个动态链接器，程序就起不来。解决方法：静态编译，或者确保 sysroot 和板子上的库版本一致。

```bash
arm-linux-gnueabihf-gcc -static hello.c -o hello   # 静态链接
```

### Buildroot vs Yocto

| | Buildroot | Yocto |
| --- | --- | --- |
| 上手难度 | 低 | 高 |
| 构建时间 | 10–40 分钟 | 2–8 小时 |
| 定制能力 | 够用 | 极强 |
| 适合场景 | 产品单一、快速验证 | 多产品线、长期维护 |

**先用 Buildroot**。它的 `make menuconfig` 和内核配置几乎一样，半小时能做出一个能启动的镜像。Yocto 的概念层(elaboratedlayer、recipe、bbappend)需要时间消化，等 Buildroot 不够用了再上。

### 设备树

内核不再硬编码硬件信息，而是从设备树读取：

```text
/ {
    model = "My Board";

    leds {
        compatible = "gpio-leds";

        led0: led {
            label = "status";
            gpios = <&gpio1 18 GPIO_ACTIVE_HIGH>;
            linux,default-trigger = "heartbeat";
        };
    };
};

&i2c1 {
    status = "okay";
    clock-frequency = <400000>;

    sensor@48 {
        compatible = "ti,tmp102";
        reg = <0x48>;
    };
};
```

三个关键概念：

- **`compatible`** 是匹配字符串，驱动靠它找到设备
- **`reg`** 是 I2C 从机地址 / 寄存器地址
- **`status = "okay"`** 才会真正启用节点

调试命令：

```bash
ls /proc/device-tree/          # 看编译后的设备树
cat /sys/firmware/devicetree/base/model
```

### 字符设备驱动骨架

```c
#include <linux/module.h>
#include <linux/fs.h>
#include <linux/cdev.h>

static dev_t devno;
static struct cdev my_cdev;

static int my_open(struct inode *inode, struct file *filp)
{
    return 0;
}

static ssize_t my_read(struct file *filp, char __user *buf,
                       size_t len, loff_t *off)
{
    static const char msg[] = "hello from kernel\n";
    return simple_read_from_buffer(buf, len, off, msg, sizeof(msg) - 1);
}

static const struct file_operations my_fops = {
    .owner = THIS_MODULE,
    .open  = my_open,
    .read  = my_read,
};

static int __init my_init(void)
{
    alloc_chrdev_region(&devno, 0, 1, "mydev");
    cdev_init(&my_cdev, &my_fops);
    cdev_add(&my_cdev, devno, 1);
    return 0;
}

static void __exit my_exit(void)
{
    cdev_del(&my_cdev);
    unregister_chrdev_region(devno, 1);
}

module_init(my_init);
module_exit(my_exit);
MODULE_LICENSE("GPL");
```

**内核空间不能直接用 `memcpy` 访问用户指针**，必须用 `copy_to_user` / `copy_from_user`。这是驱动里最常见的安全问题。

### 并发：内核里的三种锁

| 机制 | 场景 | 能否睡眠 |
| --- | --- | --- |
| 自旋锁 `spinlock` | 中断上下文、极短临界区 | 否 |
| 互斥量 `mutex` | 进程上下文、可能长时间等待 | 是 |
| 信号量 `semaphore` | 计数型资源 | 是 |

**中断里只能用自旋锁**，因为中断上下文不能睡眠。用了 mutex 会直接 oops。

### 调试三板斧

```bash
dmesg -w                        # 实时看内核日志
cat /proc/interrupts            # 看中断是否触发
ls /sys/kernel/debug/           # debugfs
trace-cmd record -e irq:softirq_entry
```

用户态：

```bash
strace -tt -T ./app             # 系统调用和耗时
ltrace ./app                    # 库调用
perf top                        # 热点
```

**`dmesg` 是嵌入式 Linux 调试的第一入口**，驱动里 `printk` 的输出都在这。

## 学习材料

| 材料 | 类型 | 说明 |
| --- | --- | --- |
| [Bootlin 培训资料](https://bootlin.com/docs/) | 🔴 | 免费公开，Embedded Linux / 内核 / 驱动全套 |
| 《Linux 设备驱动开发详解》 | 📕 | 中文，适合入门驱动 |
| [LWN.net](https://lwn.net/) | 🔴 | 内核社区动态，进阶必读 |
| [100ask 嵌入式 Linux](https://100ask.net/) | 🎬 | 中文视频，配套开发板 |

## 验收项目

1. 用 Buildroot 给一块板子做完整镜像，能启动、能联网
2. 写一个字符设备驱动，通过设备树配置 GPIO，实现 LED 控制
3. 用 `strace` 定位一个用户态程序的性能问题

## 常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 程序在板子上提示 No such file | 动态链接器路径不存在 | `readelf -l` 查 interpreter，静态编译或对齐 sysroot |
| 交叉编译找不到头文件 | sysroot 没配 | 用工具链自带的 sysroot，别混用主机库 |
| Buildroot 构建失败 | 版本组合不兼容 | 用官方 defconfig 起步，别一开始全开 |
| 内核起来但没控制台 | 设备树没配串口 | 检查 chosen/stdout-path |
| 驱动 probe 不进 | compatible 不匹配 | 设备树字符串必须和驱动完全一致 |
| 模块加载报版本不符 | 内核与模块不是同一次编译 | 用同一个 build 目录编译模块 |
| GPIO 申请失败 | 被别的驱动占用 | `cat /sys/kernel/debug/gpio` 查占用 |
| 系统启动慢 | 服务太多 / 根文件系统太大 | 裁剪 busybox，关掉无用服务 |

## 往下深入

字符设备、设备树匹配、platform 框架、自旋锁与中断上下半部，这些驱动细节单独成页：[Linux 驱动开发](./linux-driver)。

工具链与 sysroot 的细节见 [交叉编译与工具链](./toolchain)，用户态程序的写法见 [Linux 系统编程](./system-programming)。

想按周系统学一遍，用 [Linux 系统课](../courses/linux)：16 讲，从命令行到驱动，每讲附主教材章节与验收标准。

内核把控制权交给 PID 1 之后，服务怎么按依赖顺序起来、开机时间怎么压下去，见 [初始化系统与启动优化](./systemd)；设备要联网上报，见 [网络与物联网接入](./network)。
