---
title: 工程化能力
description: "面试官区分“学生项目”和“能交付”的关键，往往不是技术深度，而是工程习惯：代码能不能被别人接手、问题能不能被复现。"
type: knowledge
stage: 3
tags: [Git, CMake, 单元测试, CI]
platform: 通用嵌入式主机与目标板
software: Git 2.40+、CMake 3.20+、GCC 12+、GitHub Actions
refs: Pro Git、CMake 官方教程、GitHub Actions 文档
verified: 2026-12
status: 理论说明
limits: CI 示例假设 Ubuntu runner，私有 runner 与交叉工具链需自行准备
---
# 工程化能力

## 要解决的问题

面试官区分“学生项目”和“能交付”的关键，往往不是技术深度，而是工程习惯：代码能不能被别人接手、问题能不能被复现。

## 前置知识

阶段 2 基本完成。

## 必须掌握

- Git：分支策略、提交粒度、rebase、冲突处理
- 构建系统：Makefile 原理、CMake 交叉编译
- 调试：GDB + OpenOCD、断点类型、watchpoint、core dump
- 日志与断言：分级日志、断言策略、崩溃现场保存
- 单元测试：在 PC 上测纯逻辑（Unity / CMock）
- 静态检查：`-Wall -Wextra`、cppcheck、MISRA 概念
- CI：GitHub Actions 自动构建和测试
- 文档：README、接口说明、版本记录

## 核心知识

### Git 提交粒度

嵌入式项目的提交应该**一次一个可编译的改动**：

```text
✗  "更新代码"            ← 无信息量
✗  "修复 bug"            ← 哪个 bug
✓  "uart: 修复 DMA 重装后计数器未复位"
✓  "adc: 增加 4 通道扫描模式"
```

分支策略对个人项目够用的简化版：

```text
main   ──●────●────●────●──►  始终可编译、可烧录
          \      /
feature    ●────●              单个功能或修复
```

**关键习惯**：提交前一定编译一遍。历史上“提交了编译不过的代码”浪费的时间远超想象。

### CMake 交叉编译

```cmake
cmake_minimum_required(VERSION 3.20)
project(firmware C ASM)

set(CMAKE_C_STANDARD 11)
set(CMAKE_C_STANDARD_REQUIRED ON)

# 工具链文件 toolchain-arm.cmake
# set(CMAKE_C_COMPILER arm-none-eabi-gcc)

add_executable(${PROJECT_NAME}.elf
    src/main.c
    src/uart.c
    startup/startup_stm32f103.s
)

target_compile_options(${PROJECT_NAME}.elf PRIVATE
    -Wall -Wextra -Werror
    -mcpu=cortex-m3 -mthumb
    -ffunction-sections -fdata-sections
)

target_link_options(${PROJECT_NAME}.elf PRIVATE
    -T${CMAKE_SOURCE_DIR}/linker/stm32f103.ld
    -Wl,--gc-sections
    -Wl,-Map=${PROJECT_NAME}.map
    -nostartfiles
)
```

`-ffunction-sections -fdata-sections` 配合 `--gc-sections` 能**删掉未使用的函数**，省 Flash 非常有效。

`-Werror` 会把警告变错误。刚开始很烦，但能挡住大量低级 bug,建议新项目就用。

### GDB + OpenOCD 调试

脱离 IDE 的调试流程：

```bash
# 终端 1:启动 OpenOCD
openocd -f interface/stlink.cfg -f target/stm32f1x.cfg

# 终端 2:连接 GDB
arm-none-eabi-gdb build/firmware.elf
(gdb) target remote :3333
(gdb) monitor reset halt
(gdb) load
(gdb) break main
(gdb) continue
```

常用命令：

| 命令 | 作用 |
| --- | --- |
| `info registers` | 看所有寄存器 |
| `x/16xw 0x20000000` | 看内存 |
| `p *((uint32_t*)0x40020014)` | 读外设寄存器 |
| `watch var` | 变量被改时断住 |
| `bt` | 调用栈 |
| `monitor reset halt` | 复位并停在复位向量 |

### 定位偶发死机

标准流程：

1. **抓现场**：HardFault 处理函数里把 `SCB->CFSR`、`HFSR`、栈里的 PC/LR 存到不掉的 Flash
2. **查 CFSR**：`IMPRECISERR` 通常是野指针写，`PRECISERR` 能定位到具体地址
3. **从栈回溯**：HardFault 时异常栈帧里保存着出错时的 PC
4. **复现**：加日志、缩短复现时间

```c
void HardFault_Handler(void)
{
    __asm volatile (
        "tst lr, #4      \n"
        "ite eq          \n"
        "mrseq r0, msp   \n"
        "mrsne r0, psp   \n"
        "ldr r1, =hardfault_log  \n"
        "b hardfault_dump\n"
    );
}
```

`CFSR` 的每一位都对应具体原因，查手册 RM 的“Fault 状态寄存器”章节。

### 单元测试

把**纯逻辑**和**硬件操作**分离，逻辑部分才能在 PC 上测：

```c
/* 依赖注入:硬件操作通过函数指针传入 */
typedef struct {
    int  (*read_adc)(uint8_t ch);
    void (*set_pwm)(uint8_t duty);
} hal_t;

int control_step(const hal_t *hal, int target, int current)
{
    int err = target - current;
    int out = err * 2;               /* P */
    if (out > 100) out = 100;
    if (out < 0)   out = 0;
    hal->set_pwm((uint8_t)out);
    return out;
}
```

PC 上测的时候传一个假 `hal_t`,验证控制逻辑，不用上板子。

```c
void test_pid_saturates(void)
{
    hal_t fake = { .read_adc = NULL, .set_pwm = mock_set_pwm };
    int out = control_step(&fake, 1000, 0);
    TEST_ASSERT_EQUAL(100, out);     /* 必须限幅 */
}
```

### 端到端实验：一个项目跑通构建、调试、消毒器与 CI

目标不是背工具名，而是用一条命令完成「构建 → 测试 → 发现越界 → CI 拦截」。目录结构：

```text
mini/
├── CMakeLists.txt
├── include/ring.h
├── src/ring.c
├── tests/test_ring.c
└── .github/workflows/ci.yml
```

主 `CMakeLists.txt` 同时提供固件目标和主机测试目标：

```cmake
cmake_minimum_required(VERSION 3.20)
project(mini C)
set(CMAKE_C_STANDARD 11)

add_library(ring STATIC src/ring.c)
target_include_directories(ring PUBLIC include)
target_compile_options(ring PRIVATE -Wall -Wextra -Werror)

option(ENABLE_SANITIZERS "host sanitizers" OFF)
if (ENABLE_SANITIZERS)
    target_compile_options(ring PUBLIC -fsanitize=address,undefined -fno-omit-frame-pointer -g)
    target_link_options(ring PUBLIC -fsanitize=address,undefined)
endif()

enable_testing()
add_executable(test_ring tests/test_ring.c)
target_link_libraries(test_ring PRIVATE ring)
add_test(NAME ring COMMAND test_ring)
```

主机上跑带消毒器的测试：

```bash
cmake -S . -B build -DENABLE_SANITIZERS=ON -DCMAKE_BUILD_TYPE=Debug
cmake --build build
ctest --test-dir build --output-on-failure
```

故意在 `ring.c` 里写一个 `buf[cap]` 越界，ASan 会直接指出文件、行号和访问宽度；构造 `INT_MAX + 1`，UBSan 会报 signed integer overflow。两个都跑过，才算真的会用消毒器。

CI 只做三件事，但要求失败必须返回非零：

```yaml
name: ci
on: [push, pull_request]
jobs:
  host-test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: cmake -S . -B build -DENABLE_SANITIZERS=ON -DCMAKE_BUILD_TYPE=Debug
      - run: cmake --build build
      - run: ctest --test-dir build --output-on-failure
```

注意 `ctest` 默认会把测试失败变成非零退出码；如果你自己写脚本，别用 `|| true` 把它吞掉。固件目标再单独加交叉编译 job，并在产物名里带 commit 短哈希。

### CI 做什么

```yaml
- name: Build
  run: cmake --build build

- name: Check warnings
  run: |
    if grep -q "warning:" build.log; then exit 1; fi

- name: Unit tests
  run: ctest --test-dir build --output-on-failure

- name: Size
  run: arm-none-eabi-size build/firmware.elf
```

关键价值：**每次 push 都验证能编译**。固件项目的 CI 还要检查 Flash/RAM 占用有没有暴涨，防止某次提交悄悄把 RAM 撑爆。

## 学习材料

| 材料 | 类型 | 说明 |
| --- | --- | --- |
| [Embedded Artistry · 博客](https://www.embeddedartistry.com/blog/) | 🟡 | 构建系统、测试、架构，工程视角极强 |
| [Interrupt · 调试专题](https://interrupt.memfault.com/) | 🔴 | 真实调试案例 |
| 《Pro Git》 | 📕 | 前四章够用 |
| [CMake 官方教程](https://cmake.org/cmake/help/latest/guide/tutorial/) | 🟢 | 边做边查 |

## 验收项目

1. 把之前的一个项目改造成：独立仓库 + CMake 构建 + 单元测试 + CI 通过
2. 用 GDB 定位一个内存越界导致的偶发死机，写出分析过程
3. 给自己写的 Bootloader 配一份完整升级文档，让别人能照做

## 常见坑

| 现象 | 根因 | 处理 |
| --- | --- | --- |
| 提交后别人编不过 | 忘记提交新文件 / 只提交了部分改动 | 提交前 `git status`，CI 兜底 |
| 改动互相覆盖 | 长分支没合并，冲突手工解错 | 小步提交，频繁 rebase |
| CMake 改一行就全量重编 | 头文件依赖没配 | 用 `target_include_directories` 精确依赖 |
| 交叉编译链选错 | 缓存了主机编译器 | 删 `build/` 后重新配置 |
| 单元测试只能上板跑 | 业务逻辑和 HAL 耦合 | 抽接口，PC 上用 mock 测纯逻辑 |
| CI 通过但上板挂 | CI 只编译不测硬件 | 加静态检查 + 关键路径仿真 |
| 调试断点打不上 | 优化等级太高 | 调试构建用 `-O0 -g3` |
| 日志太多拖慢系统 | 同步打印阻塞 | 分级 + 缓冲 + DMA 输出 |
| 崩溃后没有现场 | 没存 core / 没存 fault 信息 | 加 assert 钩子和 Flash 黑匣子 |

## 往下延伸

工程化是“把活干完”，后面三块是“把活干对”：

- [交叉编译与工具链](./toolchain)：工具链、sysroot、Buildroot 与 Yocto
- [Linux 系统编程](./system-programming)：进程线程、IPC、epoll
- [性能分析](./profiling)：perf、ftrace、内存问题定位
- [CI/CD 与硬件在环](./ci-testing)：把单测、交叉编译和板卡测试接成流水线
- [系统架构与可测试性](./architecture)：分层、HAL 与接口替身
- [故障排查专题](./troubleshooting)：把“能复现、能定位、能验证”写进工程习惯
