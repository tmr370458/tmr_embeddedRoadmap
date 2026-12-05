"""Add YAML frontmatter to docs/roadmap pages that lack it."""

import io
import os
import re

ROOT = os.path.join(os.path.dirname(__file__), "..", "docs", "roadmap")

META = {
    "index.md": ("index", ["tags: [路线图]"]),
    "c-language.md": ("knowledge", ["stage: 0", "tags: [C语言, 指针, 内存]"]),
    "circuit.md": ("knowledge", ["stage: 0", "tags: [电路, 数电, 电平]"]),
    "8051.md": ("knowledge", ["stage: 1", "tags: [51, 寄存器, 定时器]"]),
    "stm32.md": ("knowledge", ["stage: 1", "tags: [STM32, 外设, DMA, 中断]"]),
    "project.md": ("practice", ["stage: 1", "tags: [项目, 集成]"]),
    "protocols.md": ("knowledge", ["stage: 2", "tags: [UART, I2C, SPI, CAN]"]),
    "rtos.md": ("knowledge", ["stage: 2", "tags: [RTOS, 调度, 同步]"]),
    "low-level.md": ("knowledge", ["stage: 2", "tags: [启动流程, 链接脚本, Bootloader]"]),
    "debug.md": ("knowledge", ["stage: 2", "tags: [调试, HardFault, GDB]"]),
    "engineering.md": ("knowledge", ["stage: 3", "tags: [Git, CMake, 单元测试, CI]"]),
    "embedded-linux.md": ("knowledge", ["stage: 3", "tags: [Linux, 设备树, 驱动]"]),
    "interview.md": ("guide", ["stage: 3", "tags: [面试, 岗位]"]),
}


def first_h1(text: str) -> str:
    m = re.search(r"^#\s+(.+)$", text, re.M)
    return m.group(1).strip() if m else "未命名"


added = 0
for name, (ptype, extra) in META.items():
    path = os.path.join(ROOT, name)
    if not os.path.exists(path):
        print("missing", name)
        continue

    with io.open(path, encoding="utf-8") as f:
        text = f.read()

    if text.lstrip().startswith("---"):
        continue

    block = "\n".join(
        ["---", f"title: {first_h1(text)}", f"type: {ptype}"] + extra + ["---", ""]
    )
    with io.open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(block + text)
    added += 1

print("roadmap frontmatter added:", added)
