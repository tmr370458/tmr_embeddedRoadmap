---
title: 工程化能力
description: "面试看重的工程习惯：Git 工作流、Makefile 与 CMake、代码规范、单元测试、日志与版本管理。"
type: guide
stage: 3
direction: shared
level: 2
frequency: medium
tags: [求职, 工程化, Git, CMake]
---
# 工程化能力

面试官区分“学生项目”和“能交付”的关键，往往不是技术深度，而是**工程习惯**。

## 面试会怎么问

| 主题 | 频率 | 典型问法 |
| --- | --- | --- |
| Git | ★★★ | 分支怎么管、冲突怎么解、rebase 和 merge 区别 |
| 构建 | ★★★ | Makefile 怎么写、CMake 怎么组织 |
| 代码规范 | ★★ | 命名、分层、错误处理 |
| 测试 | ★★ | 怎么测硬件相关代码 |
| 版本与发布 | ★★ | 固件版本怎么管、怎么回滚 |

## 一、Git

### 必会命令

| 命令 | 用途 |
| --- | --- |
| `git status` / `git diff` | 看改动 |
| `git add -p` | 分批提交 |
| `git commit --amend` | 改最后一次提交 |
| `git rebase -i` | 整理提交历史 |
| `git cherry-pick` | 摘一个提交到当前分支 |
| `git stash` | 临时存改动 |
| `git bisect` | 二分找引入 bug 的提交 |

### 分支模型

```text
main        ●────●────●────●
             \        /
feature       ●──●──●
```

- `main` 永远可发布
- 功能分支短生命周期，一两天就合
- 发布打 tag（`v1.2.0`）

**追问**：rebase 和 merge 的区别？

| | merge | rebase |
| --- | --- | --- |
| 历史 | 保留分叉，有 merge commit | 线性、干净 |
| 安全性 | 不改写历史 | 改写历史，公共分支禁用 |

### 冲突怎么解

1. `git status` 看哪些文件冲突
2. 打开文件，找 `<<<<<<<` / `=======` / `>>>>>>>`
3. 决定保留哪边，删掉标记
4. `git add` 后继续 `merge` / `rebase`

**加分**：能说出“解冲突前先看清两边各自的意图，不要无脑选 ours”。

## 二、Makefile

### 最小可用模板

```makefile
CC      = arm-none-eabi-gcc
CFLAGS  = -mcpu=cortex-m4 -O2 -Wall -Wextra -MMD
SRCS    = $(wildcard src/*.c)
OBJS    = $(SRCS:.c=.o)
TARGET  = firmware.elf

$(TARGET): $(OBJS)
	$(CC) $^ -T linker.ld -o $@

%.o: %.c
	$(CC) $(CFLAGS) -c $< -o $@

-include $(OBJS:.o=.d)

clean:
	rm -f $(OBJS) $(TARGET)
```

### 必须能讲清

- `$@`、`$<`、`$^` 分别指什么
- 为什么用 `-MMD` 生成依赖（头文件改了要重编）
- `-Wall -Wextra` 为什么必须开
- `make -j8` 为什么快，有什么风险

**追问**：增量编译不生效怎么办？检查时间戳、依赖文件、是不是改了头文件但没重新编译。

## 三、CMake

### 最小模板

```cmake
cmake_minimum_required(VERSION 3.20)
project(firmware C ASM)

set(CMAKE_C_STANDARD 11)

add_executable(${PROJECT_NAME}
    src/main.c
    src/driver/uart.c
    src/app/task.c
)

target_include_directories(${PROJECT_NAME} PRIVATE include)
target_compile_options(${PROJECT_NAME} PRIVATE -Wall -Wextra)
```

### 关键概念

| 概念 | 作用 |
| --- | --- |
| target | 编译单元，所有配置挂在 target 上 |
| PUBLIC / PRIVATE | 依赖是否传递给使用者 |
| toolchain 文件 | 交叉编译配置 |

**追问**：为什么现代项目用 CMake 不用 Makefile？跨平台、依赖管理、IDE 支持、可组合。

**加分**：能说出 `PRIVATE` 和 `PUBLIC` 的区别：前者只自己用，后者会传递给依赖它的 target。

## 四、代码规范

### 四条硬规则

1. **一个函数只做一件事**，超过 50 行就该拆
2. **错误必须处理**，不允许 `/* ignore */`
3. **魔法数字要有名字**，`if (x > 85)` → `if (x > TEMP_MAX)`
4. **头文件只放声明**，不放定义

### 分层

```text
app/        业务逻辑，不直接碰寄存器
driver/     外设驱动，封装 HAL
bsp/        板级初始化
hal/        芯片厂商库
```

**追问**：为什么要分层？换芯片只改 driver 层，业务逻辑不动。

### 错误处理

```c
typedef enum {
    OK = 0,
    ERR_PARAM,
    ERR_TIMEOUT,
    ERR_BUSY,
} err_t;

err_t uart_send(const uint8_t *buf, size_t n);
```

**不要**用 `-1` 表示所有错误，调用方无法区分。

## 五、单元测试

### 硬件相关怎么测

| 层 | 测法 |
| --- | --- |
| 纯算法 | 在 PC 上跑，用 Ceedling / Unity |
| 驱动 | 用 mock 的 HAL，验证调用序列 |
| 硬件 | 上板测试，写自动化脚本 |

**追问**：为什么要 mock HAL？可以脱离硬件测逻辑，也能测异常路径（超时、错误码）。

### 最小实践

```c
void test_crc16(void)
{
    uint8_t data[] = { 0x01, 0x02, 0x03 };
    TEST_ASSERT_EQUAL_HEX16(0x6161, crc16(data, 3));
}
```

哪怕只有一个测试，也比没有强。

## 六、版本与发布

### 固件版本号

```c
#define FW_VERSION_MAJOR 1
#define FW_VERSION_MINOR 2
#define FW_VERSION_PATCH 0
```

**规则**：不兼容改动升 MAJOR，加功能升 MINOR，修 bug 升 PATCH。

### 发布检查

- [ ] 版本号和 Git tag 一致
- [ ] 编译警告清零
- [ ] 看 map 确认 Flash / RAM 有余量
- [ ] 记录变更日志
- [ ] 保留上一版固件，可回滚

## 七、日志

前面 [调试](./debug) 里讲过设计，这里只补工程视角：

- 日志级别可编译期开关，量产版关掉 DEBUG
- 日志格式统一，方便脚本解析
- 关键路径必须有日志，且不能影响时序

## 最小验证

- [ ] 用 Git 管过一个项目，有分支和 tag
- [ ] 手写过一个能编译项目的 Makefile
- [ ] 用 CMake 组织过一个多目录项目
- [ ] 代码有分层，app 层不直接写寄存器
- [ ] 写过至少一个单元测试
- [ ] 固件有版本号，能说清怎么回滚

## 常见坑

| 坑 | 后果 |
| --- | --- |
| 提交信息写“update” | 半年后看不懂改了什么 |
| 一个提交改十个文件 | 出问题无法定位 |
| 不开编译警告 | 大量隐患被忽略 |
| 错误码全返回 -1 | 调用方无法处理 |
| 没有版本号 | 现场无法确认跑的是哪版 |
| 只在本地备份 | 硬盘坏了全没 |
