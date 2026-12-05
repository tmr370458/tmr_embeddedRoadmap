"""把中文段落里成对的半角双引号 "..." 换成 “...”。

跳过 frontmatter、代码块、行内代码、HTML 标签、链接目标。
只处理一行内引号数量为偶数的情况，跨行引号留给人工判断。

用法：
    python tools/fix_quotes.py          # 预览
    python tools/fix_quotes.py --write  # 写入
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
CJK = r"\u4e00-\u9fa5"


def convert(line: str) -> tuple[str, int]:
    protected: list[str] = []

    def stash(match: re.Match[str]) -> str:
        protected.append(match.group(0))
        return f"\x00{len(protected) - 1}\x00"

    work = re.sub(r"`[^`]*`", stash, line)
    work = re.sub(r"\]\([^)]*\)", stash, work)
    work = re.sub(r"https?://\S+", stash, work)
    work = re.sub(r"<[^>\n]*>", stash, work)

    if '"' not in work or not re.search(rf"[{CJK}]", work):
        return line, 0

    # 按粗体边界切分，逐段判断：只有某段里引号成对才替换，
    # 这样 **加粗** 与 "引号" 交错时不会错位。
    out = []
    pairs = 0
    for part in re.split(r"(\*\*)", work):
        if part == "**" or '"' not in part or part.count('"') % 2 != 0:
            out.append(part)
            continue
        open_quote = True
        for ch in part:
            if ch == '"':
                out.append("“" if open_quote else "”")
                if not open_quote:
                    pairs += 1
                open_quote = not open_quote
            else:
                out.append(ch)

    result = "".join(out)
    if pairs == 0:
        return line, 0
    result = re.sub(
        r"\x00(\d+)\x00",
        lambda m: protected[int(m.group(1))],
        result,
    )
    return result, pairs


def main() -> None:
    write = "--write" in sys.argv
    total_files = 0
    total_pairs = 0
    for path in sorted(DOCS.rglob("*.md")):
        if "dist" in path.parts:
            continue
        lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
        in_fence = False
        in_frontmatter = False
        changed = 0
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
            new, pairs = convert(line)
            if pairs:
                lines[i] = new
                changed += pairs
        if changed:
            total_files += 1
            total_pairs += changed
            rel = path.relative_to(ROOT)
            if not write:
                print(f"{rel}: {changed} 对")
            if write:
                with path.open("w", encoding="utf-8", newline="") as f:
                    f.write("".join(lines))

    mode = "已写入" if write else "预览（加 --write 生效）"
    print(f"\n合计 {total_files} 个文件，{total_pairs} 对引号；{mode}")


if __name__ == "__main__":
    main()
