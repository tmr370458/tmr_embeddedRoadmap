"""检查中文正文里的半角标点，失败时以非零码退出，可挂到 CI。

用法：python tools/lint_punct.py
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
CJK = "[\u4e00-\u9fa5]"
BAD = re.compile(rf"{CJK}[,;:!?]|{CJK}\([^)]*{CJK}")


def main() -> int:
    issues = 0
    for path in sorted(DOCS.rglob("*.md")):
        if "dist" in path.parts:
            continue
        in_fence = False
        in_frontmatter = False
        for lineno, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):
            if lineno == 1 and line.strip() == "---":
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
            probe = re.sub(r"<[^>]+>", "", line)
            probe = re.sub(r"`[^`]*`", "", probe)
            probe = re.sub(r"\]\([^)]*\)", "]", probe)
            probe = re.sub(r"https?://\S+", "", probe)
            if BAD.search(probe):
                issues += 1
                print(f"{path.relative_to(ROOT)}:{lineno}  {line.strip()[:80]}")
    print(f"\n{issues} 处半角标点")
    return 1 if issues else 0


if __name__ == "__main__":
    sys.exit(main())
