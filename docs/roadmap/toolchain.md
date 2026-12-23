---
title: 交叉编译与工具链
description: "交叉工具链从哪来、sysroot 为什么是所有诡异问题的根源、静态与动态链接怎么选，以及 Buildroot 与 Yocto 的实际取舍。"
type: knowledge
stage: 3
level: 3
tags: [交叉编译, 工具链, sysroot, Buildroot]
---
# 交叉编译与工具链

## 要解决的问题

在 x86 上给 ARM 编程序，中间隔着一整套工具链、一份目标机的头文件和库、一个动态链接器路径。这三样任何一处错位，报错都不会告诉你“错在哪”，只会给你一句 `No such file or directory`。

这一页把这条链拆开：工具链从哪来、sysroot 是什么、静态和动态怎么选、构建系统怎么搭。

## 前置知识

[嵌入式 Linux](./embedded-linux) 的基本概念，以及能独立写 Makefile。

## 必须掌握

- 工具链的三元组命名规则（`arm-linux-gnueabihf-` 每一段是什么意思）
- sysroot 的作用，以及它和板子根文件系统的关系
- 静态链接、动态链接、`-Wl,-rpath` 各自的适用场景
- `readelf` / `objdump` / `nm` / `ldd` 的分工
- Buildroot 与 Yocto 的取舍
- 交叉编译第三方库时的标准流程（configure 的 host / build / target）

## 一、三元组命名

```text
arm-linux-gnueabihf-gcc
 │    │      │   │
 │    │      │   └── 浮点约定：hf = hard-float（寄存器传浮点参数）
 │    │      └────── ABI/libc 组合标签：gnu、eabi、musl 是命名约定，不等于完整契约
 │    └───────────── 目标操作系统：linux
 └────────────────── 目标架构：arm
```

注意：`gnu` 这一段只说明命名习惯，`eabi` 也不是「嵌入式 ABI」的意思（EABI 是 ARM 的调用规范，几乎所有现代 ARM Linux 工具链都遵守）。真正链接的 libc、动态加载器和 ABI 版本，要以工具链配置和产物 ELF 信息为准，见本节后面的「三元组只是标签，不是完整契约」。

常见几种，别用错：

| 三元组 | 目标 | 典型芯片 |
| --- | --- | --- |
| `arm-none-eabi-` | 裸机，无 OS | Cortex-M（STM32） |
| `arm-linux-gnueabi-` | ARM Linux，软件浮点调用约定，常见为 glibc 工具链 | 老 ARM9 / ARM11 |
| `arm-linux-gnueabihf-` | ARM Linux，硬件浮点调用约定，常见为 glibc 工具链 | Cortex-A7/A9（32 位） |
| `arm-linux-musleabihf-` | ARM Linux，musl libc + 硬浮点 | 小型 rootfs、容器 |
| `aarch64-linux-gnu-` | ARM64 Linux，常见为 glibc 工具链 | Cortex-A53/A72 |

**最容易踩的坑**：用 `arm-none-eabi-` 去编 Linux 程序，会报一堆 `undefined reference to _exit`，因为裸机工具链没有 libc 的 syscall 层。

**第二个坑**：软浮点和硬浮点的库不能混用。`gnueabi` 编出来的 `.so` 拿到 `gnueabihf` 的系统上，链接期就会报 ABI 不兼容。

### 三元组只是标签，不是完整契约

`arm-linux-gnueabihf` 这四段大致描述「架构、内核、ABI/libc 命名、浮点约定」；同一条三元组在不同发行版里仍可能对应不同的 libc 版本、不同的动态加载器路径和不同的默认 CPU 参数。**不能只凭工具链名字推断目标系统一定能跑。**

把下面五件事分开看：

| 概念 | 回答什么问题 | 怎么查 |
| --- | --- | --- |
| target tuple | 编译器面向哪个架构和 OS | `gcc -dumpmachine` |
| ABI | 寄存器怎么传参、结构体怎么布局、浮点怎么传 | `readelf -h` 看 flags，`readelf -A` 看属性 |
| libc | 链接的是 glibc、musl 还是 uClibc | `readelf -d` 看 `NEEDED`，或 `ldd` |
| 动态加载器 | 程序启动时由谁加载 | `readelf -l` 看 `interpreter` |
| sysroot | 编译时去哪找头和库 | `gcc -print-sysroot`，`-v` 看搜索路径 |

三个命令要成为习惯：

```bash
# 1. 工具链自称面向谁
arm-linux-gnueabihf-gcc -dumpmachine

# 2. 产物到底是什么架构、什么解释器、依赖哪些库
file hello
readelf -h hello | grep -E 'Class|Machine|Flags'
readelf -l hello | grep interpreter
readelf -d hello | grep NEEDED

# 3. 编译时实际用了哪个 sysroot
arm-linux-gnueabihf-gcc -print-sysroot
arm-linux-gnueabihf-gcc -v -E -x c /dev/null 2>&1 | sed -n '/search starts here/,/End of search list/p'
```

典型反例：`arm-linux-musleabihf` 和 `arm-linux-gnueabihf` 架构相同、浮点约定相同，但 libc 不同，动态加载器也不同。把 musl 产物丢到 glibc 根文件系统里，现象就是 `No such file or directory`，因为 `/lib/ld-musl-armhf.so.1` 不存在。

结论：**三元组用来选工具链，ELF 信息用来验证产物，sysroot 用来保证编译期一致，目标 rootfs 用来保证运行期一致。** 四件事都对齐，才算交叉编译成功。

## 二、sysroot

### 它是什么

sysroot 是“目标机根文件系统的副本”，里面放着头文件和库：

```text
/opt/toolchain/arm-linux-gnueabihf/sysroot/
├── usr/include/          ← 编译时找头文件
├── usr/lib/              ← 链接时找 .so / .a
└── lib/ld-linux-armhf.so.3   ← 运行时解释器
```

编译器默认会去 sysroot 里找 `#include <stdio.h>` 和 `-lpthread`。**如果 sysroot 里的 glibc 版本和板子上不一致，就会出现“编译通过、运行崩”**。

### 三种 sysroot 来源

| 来源 | 优点 | 问题 |
| --- | --- | --- |
| 工具链自带 | 开箱即用，版本自洽 | 和板子实际版本可能不一致 |
| 从板子上打包 | 一定一致 | 需要板子能跑起来、能打包 |
| Buildroot 产物 | 和镜像同源，最一致 | 必须先构建一次 |

**推荐第三种**：Buildroot 构建完成后，`output/host/` 就是完整的工具链，`output/staging/` 就是 sysroot。用这套编出来的程序，和镜像里的库保证同版本。

### 最典型的报错

```bash
./hello
-sh: ./hello: No such file or directory
```

文件明明在，为什么说“不存在”？因为它指的是**解释器不存在**：

```bash
readelf -l hello | grep interpreter
# [Requesting program interpreter: /lib/ld-linux-armhf.so.3]
```

板子上没有这个路径，或者这个文件是坏的（比如从别处拷来的软链接指向不存在的版本），就会出现这个误导性极强的报错。

**排查顺序**：

```text
1. file hello                    → 确认架构对不对
2. readelf -l hello | grep inter → 看解释器路径
3. 在板子上 ls 这个路径           → 确认存在且不是断链
4. readelf -d hello | grep NEEDED → 看依赖的库
5. 在板子上逐个确认这些 .so       → 缺哪个补哪个
```

## 三、静态与动态

| 方式 | 命令 | 体积 | 部署 | 适用 |
| --- | --- | --- | --- | --- |
| 静态 | `-static` | 大（几 MB） | 单文件拷过去就能跑 | 调试工具、busybox |
| 动态 | 默认 | 小 | 要保证板子上有对应 .so | 产品主程序 |
| 动态 + rpath | `-Wl,-rpath,/opt/app/lib` | 小 | 库跟着 app 一起放 | 私有库 |

```bash
# 静态：省心，但 glibc 静态链接后 getaddrinfo 会告警，且体积大
arm-linux-gnueabihf-gcc -static -O2 app.c -o app

# 动态 + 指定运行时库路径
arm-linux-gnueabihf-gcc -O2 app.c -o app -L./lib -lfoo \
    -Wl,-rpath,'$ORIGIN/lib'
```

`$ORIGIN` 表示“可执行文件所在目录”，这样整个 app 目录可以放在任何位置，不用改 `LD_LIBRARY_PATH`。

**什么时候必须静态**：设备上跑一个独立的诊断工具，不想动系统库；或者板子上的库版本太乱，动态链接风险高。

**什么时候不能静态**：用了 `dlopen`、NSS（`getpwnam` 之类）、或者需要 glibc 的完整功能。

## 四、编译第三方库

一个库能不能交叉编译，看它有没有 `configure` 或 CMake 的交叉编译支持。

### autotools

```bash
./configure \
    --host=arm-linux-gnueabihf \
    --build=x86_64-pc-linux-gnu \
    --prefix=/usr \
    --disable-shared --enable-static

make -j$(nproc)
make DESTDIR=$PWD/install install
```

三个参数缺一不可：

- `--host`：目标平台，决定用哪个编译器
- `--build`：构建平台，不写有时会猜错
- `--prefix` + `DESTDIR`：安装路径的“前缀 + 暂存目录”，避免污染主机

**最常见的失败**：configure 阶段检测出一堆 “yes”，但都是按 x86 检测的。解决办法是在 `config.site` 里预先写死这些检测结果：

```bash
cat > arm.cache <<'EOF'
ac_cv_func_malloc_0_nonnull=yes
ac_cv_func_realloc_0_nonnull=yes
EOF
./configure --host=arm-linux-gnueabihf --cache-file=arm.cache
```

### CMake

```bash
cmake -B build \
    -DCMAKE_SYSTEM_NAME=Linux \
    -DCMAKE_SYSTEM_PROCESSOR=arm \
    -DCMAKE_C_COMPILER=arm-linux-gnueabihf-gcc \
    -DCMAKE_CXX_COMPILER=arm-linux-gnueabihf-g++ \
    -DCMAKE_SYSROOT=/opt/toolchain/arm-linux-gnueabihf/sysroot \
    -DCMAKE_FIND_ROOT_PATH_MODE_PROGRAM=NEVER \
    -DCMAKE_FIND_ROOT_PATH_MODE_LIBRARY=ONLY \
    -DCMAKE_FIND_ROOT_PATH_MODE_INCLUDE=ONLY
cmake --build build -j
```

更规范的做法是写一个 `toolchain.cmake`，之后每个项目 `-DCMAKE_TOOLCHAIN_FILE=toolchain.cmake` 就行。

**`FIND_ROOT_PATH_MODE_PROGRAM=NEVER` 很重要**：它保证 `find_program` 找的是主机的工具（比如 `protoc`、`python`），而不是目标机的。写反了会出现“在 ARM 上跑 x86 工具”的诡异错误。

## 五、Buildroot 与 Yocto

### 分工

| | Buildroot | Yocto |
| --- | --- | --- |
| 本质 | 一堆 Makefile + Kconfig | 一套元构建系统（BitBake） |
| 首次构建 | 10–40 分钟 | 2–8 小时 |
| 增量构建 | 快 | 慢但可复用 sstate |
| 包管理 | 无，整体重刷 | 支持 rpm/deb/ipk |
| 多产品线 | 需要维护多份配置 | layer 机制天然支持 |
| 学习曲线 | 一天能用 | 两周才能顺手 |

**结论**：单产品、快速验证用 Buildroot；多产品、长期维护、需要包管理用 Yocto。

### Buildroot 最小流程

```bash
make qemu_aarch64_virt_defconfig
make menuconfig        # 选工具链、选包
make -j$(nproc)
```

产物在 `output/images/`（镜像）和 `output/host/`（交叉工具链）。

**Buildroot 的三个坑**：

1. 改了 `defconfig` 里的东西，忘记 `make savedefconfig`，下次构建又回去了
2. 包版本冲突时，先试官方推荐的组合，别自己乱升
3. `output/` 目录很大（几十 GB），别提交到 git，用 `make O=../build-x` 外置

### Yocto 的心智模型

```text
Layer（层）     →  按功能组织，比如 meta-<vendor>、meta-<board>
Recipe（.bb）   →  一个包的构建方法
bbappend        →  在不改原 recipe 的前提下覆盖配置
Image           →  最终镜像，由一组包组成
```

关键命令：

```bash
source oe-init-build-env build
bitbake core-image-minimal
bitbake -c devshell <recipe>    # 进到该包的源码目录调
bitbake -e <recipe> | grep ^SRC_URI   # 看变量最终值
```

**`bitbake -e` 是排查 Yocto 问题的核心工具**，任何“为什么这个变量不是我设的值”的问题，都用它查最终的赋值链。

## 六、最小验证

```text
1. 用工具链编一个 hello world，file 确认架构正确
2. 在板子上跑起来，确认解释器路径存在
3. 故意删掉板子上的一个 .so，看报错长什么样 → 记住这个报错
4. 用 -static 重编一次，确认能跑 → 证明问题确实在动态库
5. 用 sysroot 编一个用到 pthread 的程序 → 验证库路径正确
6. 从零构建一次 Buildroot 镜像，用它的工具链重编 hello → 验证自洽
```

## 七、常见错误与排查

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| `No such file or directory` 但文件在 | 动态解释器路径不存在 | `readelf -l` 查 interpreter |
| `undefined reference to _exit` | 用了裸机工具链 | 换 `arm-linux-gnueabi(hf)-` |
| 链接报 ABI 不兼容 | 软硬浮点混用 | 工具链和库必须同为 hf |
| configure 检测全过但编不过 | 检测结果来自主机 | 用 `--cache-file` 写死结果 |
| 程序在板子上段错误 | sysroot 与板子库版本不一致 | 用 Buildroot 的 sysroot 重编 |
| `find_program` 找到 ARM 版本 | CMake 根路径模式配错 | `PROGRAM` 设 `NEVER` |
| 库找不到但 `-L` 路径对 | 链接器搜索顺序 / 静态库顺序 | 把库放在依赖它的目标文件之后 |
| Yocto 变量改了没生效 | 被 bbappend 或 layer 优先级覆盖 | `bitbake -e` 看最终值 |

## 八、验收

- [ ] 能解释三元组每一段的意思，并说出裸机与 Linux 工具链的区别
- [ ] 能说清 sysroot 是什么，以及它和板子根文件系统的关系
- [ ] 遇到 `No such file or directory` 能按五步定位
- [ ] 能交叉编译一个 autotools 库和一个 CMake 库
- [ ] 能说出 Buildroot 与 Yocto 各自的适用场景
- [ ] 能从零构建一个 Buildroot 镜像并用它的工具链编译程序

## 关联章节

- [嵌入式 Linux](./embedded-linux)：设备树、驱动、根文件系统
- [Linux 驱动开发](./linux-driver)：内核模块的编译与加载
- [工程化能力](./engineering)：CMake 与 CI 在交叉编译场景下的组织方式
