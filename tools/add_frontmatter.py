"""One-off: add YAML frontmatter (type/tags/year/platform) to contest pages."""

import io
import os
import re

ROOT = os.path.join(os.path.dirname(__file__), "..", "docs", "contest")

# path -> (type, extra lines)
META = {
    "glossary.md": ("reference", ["tags: [术语]"]),
    "faq.md": ("reference", ["tags: [FAQ]"]),
    "problems.md": ("index", ["tags: [真题, 题号]"]),
    "prepare.md": ("guide", ["tags: [备赛, 时间线, 验收]"]),
    "selection.md": ("reference", ["tags: [选型, 电源, 主控]"]),
    "modules.md": ("reference", ["tags: [器材, 采购]"]),
    "must-know.md": ("checklist", ["tags: [自查, 能力]"]),
    "control/index.md": ("index", ["tags: [知识地图]"]),
    "control/sensing.md": ("knowledge", ["tags: [感知, 传感器]"]),
    "control/decision.md": ("knowledge", ["tags: [决策, PID, 状态机]"]),
    "control/actuation.md": ("knowledge", ["tags: [执行, 电机, 舵机, 机械]"]),
    "control/debug.md": ("knowledge", ["tags: [调试, 观测]"]),
    "cases/index.md": ("index", ["tags: [案例]"]),
    "modules-code/index.md": ("index", ["tags: [模块, 代码]"]),
    "drills/index.md": ("index", ["tags: [训练]"]),
    "drills/record-template.md": ("reference", ["tags: [记录, 复盘]"]),
}

CASES = {
    "2015.md": (2015, 3, ["风力摆", "姿态", "风机"]),
    "2017.md": (2017, 3, ["滚球", "视觉", "平板"]),
    "2019.md": (2019, 3, ["巡线", "电磁炮", "视觉"]),
    "2020.md": (2020, 2, ["坡道", "位置伺服", "前馈"]),
    "2021.md": (2021, 3, ["送药", "循迹", "双车"]),
    "2022.md": (2022, 3, ["无线充电", "泊车", "跟随"]),
    "2023.md": (2023, 3, ["目标追踪", "云台", "激光"]),
    "2024.md": (2024, 3, ["自动行驶", "视觉", "多圈"]),
    "2025.md": (2025, 3, ["瞄准", "云台", "双MCU", "巡迹"]),
}

MODULES = {
    "motor.md": ["电机", "编码器", "差速"],
    "servo.md": ["舵机", "云台"],
    "imu.md": ["IMU", "姿态", "滤波"],
    "track.md": ["循迹", "灰度", "电磁"],
    "vision.md": ["视觉", "串口"],
    "aim.md": ["云台", "PID", "视觉"],
    "balance.md": ["平衡", "串级PID"],
    "motion.md": ["状态机", "路径规划"],
    "debug.md": ["调试", "串口", "波形"],
    "pid.md": ["PID", "整定"],
    "filter.md": ["滤波", "噪声"],
    "uart.md": ["串口", "协议", "CRC"],
    "host.md": ["上位机", "Python"],
    "ui.md": ["按键", "OLED", "菜单"],
    "power.md": ["电源", "ADC", "保护"],
}

DRILLS = {
    "speed-position.md": ("基础", ["定速", "定点"]),
    "angle.md": ("基础", ["定角", "云台"]),
    "path.md": ("进阶", ["轨迹", "路径"]),
    "mini-contest.md": ("综合", ["迷你赛", "复盘"]),
}


def h1_of(text: str) -> str:
    m = re.search(r"^#\s+(.+)$", text, re.M)
    return m.group(1).strip() if m else "未命名"


def yaml_block(title: str, fields: list) -> str:
    lines = ["---", f"title: {title}"] + fields + ["---", ""]
    return "\n".join(lines)


def process(rel: str) -> bool:
    path = os.path.join(ROOT, rel)
    if not os.path.exists(path):
        print("skip missing", rel)
        return False

    with io.open(path, encoding="utf-8") as f:
        text = f.read()

    if text.lstrip().startswith("---"):
        return False

    parts = rel.split("/")
    fields = []
    if parts[0] == "cases" and rel in ("cases/" + k for k in CASES):
        year, diff, tags = CASES[rel.split("/")[1]]
        fields = ["type: case", f"year: {year}", f"difficulty: {diff}",
                  f"tags: [{', '.join(tags)}]"]
    elif parts[0] == "cases":
        fields = ["type: index", "tags: [案例]"]
    elif parts[0] == "modules-code" and rel.split("/")[1] in MODULES:
        tags = MODULES[rel.split("/")[1]]
        fields = ["type: module", f"tags: [{', '.join(tags)}]"]
    elif parts[0] == "drills" and rel.split("/")[1] in DRILLS:
        level, tags = DRILLS[rel.split("/")[1]]
        fields = ["type: drill", f"level: {level}", f"tags: [{', '.join(tags)}]"]
    elif rel in META:
        t, extra = META[rel]
        fields = [f"type: {t}"] + extra
    else:
        fields = ["type: page"]

    block = yaml_block(h1_of(text), fields)
    with io.open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(block + text)
    return True


count = 0
for base, _, files in os.walk(ROOT):
    for name in files:
        if not name.endswith(".md"):
            continue
        rel = os.path.relpath(os.path.join(base, name), ROOT).replace(os.sep, "/")
        if process(rel):
            count += 1

print("frontmatter added:", count)
