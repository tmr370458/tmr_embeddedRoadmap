"""把中文句子里的半角标点改成全角。

只处理「汉字 + 半角 , ; : ? !」的情况，跳过：
- frontmatter
- 围栏代码块
- 行内代码 `...`
- 行内链接/URL

用法：
    python tools/fix_punct.py          # 预览改动
    python tools/fix_punct.py --write  # 实际写入
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"

# 中文正文里可能紧挨着半角标点的字符：汉字、中文引号、中文括号、书名号
CJK = r"\u4e00-\u9fa5"
LEFT = r"\u4e00-\u9fa5”’）】」』》"
RULE = re.compile(rf"([{LEFT}])([,;:?!])")
# 半角标点后面紧跟 Markdown 粗体，如 ,**注意**
RULE_BOLD_NEXT = re.compile(r"([,;:?!])(\*\*)")
# 含中文的粗体后紧跟的半角冒号，如 **注意**:xxx
BOLD_TAIL = re.compile(rf"(\*\*[^*\n]*[{CJK}][^*\n]*\*\*)([,;:?!])")
MAP = {",": "，", ";": "；", ":": "：", "?": "？", "!": "！"}

# 括号内是中文的半角括号，如 (国赛) → （国赛）
PAREN = re.compile(r"\(([^()\n]*)\)")
# 中文句子里夹在英文/数字之间的逗号、分号，如 "APB1 36MHz,APB2 72MHz"
RULE_INLINE = re.compile(r"([A-Za-z0-9)])([,;])(?=[A-Za-z0-9(])")


def fix_parens(line: str) -> str:
    def replace(match: re.Match[str]) -> str:
        inner = match.group(1)
        # 去掉占位符后再判断，避免把 `while(1)` 这类纯代码括号改掉
        plain = re.sub(r"\x00\d+\x00", "", inner)
        if not re.search(rf"[{CJK}]", plain):
            return match.group(0)
        return f"（{inner}）"

    return PAREN.sub(replace, line)


def fix_line(line: str) -> str:
    # 保护行内代码与链接目标，避免改动 `a,b` 或 URL
    protected: list[str] = []

    def stash(match: re.Match[str]) -> str:
        protected.append(match.group(0))
        return f"\x00{len(protected) - 1}\x00"

    line = re.sub(r"`[^`]*`", stash, line)
    line = re.sub(r"\]\([^)]*\)", stash, line)
    line = re.sub(r"https?://\S+", stash, line)

    line = RULE.sub(lambda m: m.group(1) + MAP[m.group(2)], line)
    line = RULE_BOLD_NEXT.sub(lambda m: MAP[m.group(1)] + m.group(2), line)
    line = BOLD_TAIL.sub(lambda m: m.group(1) + MAP[m.group(2)], line)
    if re.search(rf"[{CJK}]", line):
        line = RULE_INLINE.sub(lambda m: m.group(1) + MAP[m.group(2)], line)
    line = fix_parens(line)
    # 括号转全角后，紧跟的半角标点也要一起转
    line = RULE.sub(lambda m: m.group(1) + MAP[m.group(2)], line)

    def restore(match: re.Match[str]) -> str:
        return protected[int(match.group(1))]

    return re.sub(r"\x00(\d+)\x00", restore, line)


def process(path: Path) -> list[tuple[int, str, str]]:
    text = path.read_text(encoding="utf-8")
    lines = text.splitlines(keepends=True)
    changes: list[tuple[int, str, str]] = []
    in_fence = False
    in_frontmatter = False

    for i, line in enumerate(lines):
        if i == 0 and line.strip() == "---":
            in_frontmatter = True
            continue
        if in_frontmatter:
            if line.strip() == "---":
                in_frontmatter = False
            continue
        if line.lstrip().startswith("```"):
            in_fence = not in_fence
            continue
        if in_fence:
            continue
        new = fix_line(line)
        if new != line:
            changes.append((i + 1, line.rstrip("\n"), new.rstrip("\n")))
            lines[i] = new

    if changes and "--write" in sys.argv:
        # 用 newline="" 保持原有 LF，避免整文件被改写成 CRLF。
        with path.open("w", encoding="utf-8", newline="") as f:
            f.write("".join(lines))
    return changes


def main() -> None:
    write = "--write" in sys.argv
    total = 0
    files = 0
    for path in sorted(DOCS.rglob("*.md")):
        if "dist" in path.parts:
            continue
        changes = process(path)
        if not changes:
            continue
        files += 1
        total += len(changes)
        rel = path.relative_to(ROOT)
        print(f"\n{rel}  ({len(changes)} 处)")
        for lineno, old, new in changes[:6]:
            print(f"  L{lineno}: {old.strip()[:70]}")
            print(f"      -> {new.strip()[:70]}")
        if len(changes) > 6:
            print(f"  ... 另有 {len(changes) - 6} 处")

    mode = "已写入" if write else "预览（加 --write 生效）"
    print(f"\n合计 {files} 个文件，{total} 处；{mode}")


if __name__ == "__main__":
    main()
