"""构建前的静态检查：内部链接、侧边栏入口、标点、页面描述。

用法：python tools/check_docs.py
退出码非 0 表示有问题，CI 会拦住构建。
"""

import pathlib
import re
import sys
import urllib.parse

ROOT = pathlib.Path("docs")
CFG = ROOT / ".vitepress" / "config.mts"
problems: list[str] = []


def md_files() -> set[str]:
    return {p.relative_to(ROOT).as_posix() for p in ROOT.rglob("*.md")}


def resolve(src: pathlib.Path, link: str, files: set[str]) -> str | None:
    link = link.split("#")[0].split("?")[0]
    if not link or link.startswith(("http", "mailto:", "/")):
        return None
    target = (src.parent / urllib.parse.unquote(link)).resolve()
    try:
        rel = target.relative_to(ROOT.resolve()).as_posix()
    except ValueError:
        return None
    for cand in (rel, f"{rel}.md", f"{rel}/index.md"):
        if cand in files:
            return cand
    return rel


def check_links(files: set[str]) -> None:
    for rel in sorted(files):
        path = ROOT / rel
        raw = path.read_text(encoding="utf-8")
        # 代码块里的 [x](y) 是语法示例，不是链接，先整体替换掉但保留行数。
        text = re.sub(
            r"(?ms)^```.*?^```",
            lambda m: "\n" * m.group(0).count("\n"),
            raw,
        )
        for m in re.finditer(r"\]\(([^)\s]+)\)", text):
            resolved = resolve(path, m.group(1), files)
            if resolved and resolved not in files:
                line = text[: m.start()].count("\n") + 1
                problems.append(f"{rel}:{line} 断链 -> {m.group(1)}")


def check_nav(files: set[str]) -> None:
    cfg = CFG.read_text(encoding="utf-8")
    for link in re.findall(r"link:\s*'([^']+)'", cfg):
        p = link.split("#", 1)[0].strip("/")
        cands = ["index.md"] if not p else [f"{p}.md", f"{p}/index.md"]
        if not any(c in files for c in cands):
            problems.append(f"侧边栏入口无对应页面 -> {link}")


def check_description(files: set[str]) -> None:
    for rel in sorted(files):
        text = (ROOT / rel).read_text(encoding="utf-8")
        if not text.startswith("---"):
            continue
        end = text.find("\n---", 3)
        if end < 0:
            continue
        front = text[3:end]
        if "layout: home" in front:
            continue
        if not re.search(r"(?m)^description:\s*\S", front):
            problems.append(f"{rel} 缺 description（影响搜索摘要与分享卡片）")


ALLOWED_TYPE = {
    "knowledge",
    "guide",
    "index",
    "case",
    "module",
    "drill",
    "reference",
    "checklist",
}
ALLOWED_FREQ = {"high", "medium", "low"}
MIN_WORDS = 300


def frontmatter_of(text: str) -> dict[str, str]:
    if not text.startswith("---"):
        return {}
    end = text.find("\n---", 3)
    if end < 0:
        return {}
    out: dict[str, str] = {}
    for line in text[3:end].splitlines():
        m = re.match(r"^([A-Za-z_][\w-]*):\s*(.*)$", line)
        if m:
            out[m.group(1)] = m.group(2).strip()
    return out


def check_frontmatter(files: set[str]) -> None:
    """字段完整性 + 取值合法性，防止新页漏标导致筛选和索引失效。"""
    for rel in sorted(files):
        path = ROOT / rel
        text = path.read_text(encoding="utf-8")
        front = frontmatter_of(text)
        if "layout: home" in text[:400] or "layout: page" in text[:400]:
            continue
        if not front:
            problems.append(f"{rel} 缺 frontmatter")
            continue

        typ = front.get("type", "").strip("\"'")
        if typ and typ not in ALLOWED_TYPE:
            problems.append(f"{rel} type 取值非法：{typ}")

        stage = front.get("stage", "").strip("\"'")
        if stage and not re.fullmatch(r"[0-3]", stage):
            problems.append(f"{rel} stage 应为 0-3：{stage}")

        # 训练页用「基础 / 进阶 / 综合」，其余页面用 1-3，两种都合法。
        level = front.get("level", "").strip("\"'")
        if level and not re.fullmatch(r"[1-3]|基础|进阶|综合", level):
            problems.append(f"{rel} level 取值非法：{level}")

        freq = front.get("frequency", "").strip("\"'")
        if freq and freq not in ALLOWED_FREQ:
            problems.append(f"{rel} frequency 取值非法：{freq}")

        tags = front.get("tags", "")
        if typ and typ not in {"index"} and not tags.strip():
            problems.append(f"{rel} 缺 tags")

        body = text.split("\n---", 1)[1] if "\n---" in text else ""
        body = re.sub(r"(?ms)^```.*?^```", "", body)
        body = re.sub(r"(?s)<svg.*?</svg>", "", body)
        cjk = len(re.findall(r"[\u4e00-\u9fa5]", body))
        # 索引页与被引用的小工具页允许短，其余页面防止空壳。
        if typ not in {"index", "reference"} and cjk < MIN_WORDS:
            problems.append(f"{rel} 正文过短（{cjk} 字，下限 {MIN_WORDS}），可能是空壳页")


def check_code_fence(files: set[str]) -> None:
    """代码块必须标语言，否则不会有高亮，也看不出是什么语言。"""
    for rel in sorted(files):
        in_fence = False
        fence = "```"
        for lineno, line in enumerate((ROOT / rel).read_text(encoding="utf-8").splitlines(), 1):
            if line.lstrip().startswith("```"):
                stripped = line.strip()
                if not in_fence:
                    lang = stripped[3:].strip()
                    if not lang:
                        problems.append(f"{rel}:{lineno} 代码块缺语言标注")
                    in_fence = True
                    fence = stripped.split(" ")[0].rstrip("abcdefghijklmnopqrstuvwxyz-+#")
                else:
                    # 结束围栏必须与开始围栏长度一致且不带语言，
                    # 否则后面的正文会被整个吞进代码块。
                    if stripped != fence:
                        problems.append(f"{rel}:{lineno} 结束围栏必须写成裸的 ```")
                    in_fence = False


def main() -> int:
    files = md_files()
    check_links(files)
    check_nav(files)
    check_description(files)
    check_frontmatter(files)
    check_code_fence(files)
    for p in problems:
        print(p)
    print(f"{'FAIL' if problems else 'OK'} · {len(files)} 页 · {len(problems)} 个问题")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
