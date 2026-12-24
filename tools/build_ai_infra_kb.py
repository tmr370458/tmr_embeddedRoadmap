"""Build the VitePress knowledge base from the AI Infra book PDF.

Usage:
    python tools/build_ai_infra_kb.py [path/to/AI-Infra-Book.pdf]

The generated pages live under docs/ai-infra/book and the extracted figures
and tables live under docs/public/ai-infra-book.
"""

from __future__ import annotations

import argparse
import html
import json
import math
import pathlib
import re
import shutil
import sys
from dataclasses import dataclass, field
from typing import Any

import fitz


ROOT = pathlib.Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
BOOK_ROOT = DOCS / "ai-infra" / "book"
ASSET_ROOT = DOCS / "public" / "ai-infra-book"
META_PATH = DOCS / ".vitepress" / "data" / "ai-infra-book.mts"
LIBRARY_INDEX_TEMPLATE = ROOT / "tools" / "templates" / "ai_infra_book_index.md"
DEFAULT_PDF = pathlib.Path.home() / "Downloads" / "AI-Infra-Book.pdf"

ASSET_URL = "/ai-infra-book"
BOOK_TITLE = "深入理解 AI Infra：量化分析与系统设计"
BOOK_AUTHOR = "李博杰"

CAPTION_RE = re.compile(r"^([图表])[ \t]*(\d+[-—–]\d+)[ \t]*[：　]")
CHAPTER_RE = re.compile(r"^第\s*(\d+)\s*章\s*(.+)$")
SECTION_RE = re.compile(r"^(\d+\.\d+)\s+(.+)$")
SUBHEADING_RE = re.compile(r"^(\d+\.\d+\.\d+)\s+(.+)$")
CJK_RE = re.compile(r"[\u3400-\u9fff]")


@dataclass
class Block:
    page: int
    bbox: tuple[float, float, float, float]
    text: str
    plain_text: str
    max_size: float
    min_size: float
    fonts: set[str]
    spans: list[dict[str, Any]]
    kind: str = "small"
    menlo_ratio: float = 0.0


@dataclass
class Item:
    page: int
    y0: float
    x0: float
    y1: float
    kind: str
    text: str = ""
    bbox: tuple[float, float, float, float] | None = None
    blocks: list[Block] = field(default_factory=list)
    meta: dict[str, Any] = field(default_factory=dict)


@dataclass
class Chapter:
    number: int
    title: str
    dirname: str
    overview: "Document"
    sections: list["Document"] = field(default_factory=list)


@dataclass
class Document:
    title: str
    dirname: str
    filename: str
    kind: str
    chapter: Chapter | None = None
    section_no: str = ""
    items: list[Item] = field(default_factory=list)


def clean_line(text: str) -> str:
    return re.sub(r"\s+", " ", text.replace("\u00ad", "")).strip()


def caption_match(block: "Block") -> re.Match[str] | None:
    raw = " ".join(block.text.splitlines())
    return CAPTION_RE.match(raw)


def block_text_from_dict(block: dict[str, Any]) -> tuple[str, str, list[dict[str, Any]]]:
    lines: list[str] = []
    spans: list[dict[str, Any]] = []
    block_lines = block.get("lines", [])
    for line_index, line in enumerate(block_lines):
        line_parts: list[str] = []
        for span in line.get("spans", []):
            text = span.get("text", "")
            if text:
                line_parts.append(text)
                spans.append(
                    {
                        "text": text,
                        "font": span.get("font", ""),
                        "size": float(span.get("size", 0)),
                        "flags": int(span.get("flags", 0)),
                    }
                )
        lines.append("".join(line_parts))
        if line_index < len(block_lines) - 1:
            spans.append({"text": "\n", "font": "", "size": 0.0, "flags": 0})
    text = "\n".join(lines).strip()
    plain = clean_line("".join(lines))
    return text, plain, spans


def classify_block(block: Block, page_height: float) -> str:
    x0, y0, x1, y1 = block.bbox
    if y0 < 65 or y1 > 787:
        return "chrome"
    if caption_match(block):
        return "caption"
    if block.max_size < 8.4:
        return "footnote"
    if block.menlo_ratio >= 0.72 and block.max_size <= 9.7 and x0 >= 64:
        return "code"
    if block.max_size >= 16:
        return "h1"
    if block.max_size >= 13.5:
        return "h2"
    if block.max_size >= 11.5:
        return "h3"
    has_cjk = bool(CJK_RE.search(block.plain_text))
    has_math_font = any("Math" in f for f in block.fonts)
    if (
        not has_cjk
        and has_math_font
        and block.max_size <= 10.6
        and x0 >= 95
        and x1 <= 505
        and len(block.plain_text) <= 180
    ):
        return "math"
    if block.max_size <= 9.5 and 48 <= x0 <= 74 and x1 >= 170:
        return "table_row"
    if 45 <= x0 <= 80 and 9.8 <= block.max_size <= 10.9:
        return "body"
    if block.max_size >= 9.8 and block.fonts <= {"SourceHanSansCN-Bold"}:
        return "h4"
    return "graphic"


def read_blocks(doc: fitz.Document) -> list[list[Block]]:
    pages: list[list[Block]] = []
    for page_index, page in enumerate(doc):
        blocks: list[Block] = []
        data = page.get_text("dict")
        for raw in data.get("blocks", []):
            if raw.get("type") != 0:
                continue
            text, plain, spans = block_text_from_dict(raw)
            if not plain:
                continue
            sizes = [float(s["size"]) for s in spans] or [0.0]
            fonts = {s["font"] for s in spans}
            menlo_chars = sum(len(s["text"]) for s in spans if s["font"].startswith("Menlo"))
            all_chars = max(1, sum(len(s["text"]) for s in spans))
            block = Block(
                page=page_index + 1,
                bbox=tuple(round(v, 2) for v in raw["bbox"]),
                text=text,
                plain_text=plain,
                max_size=max(sizes),
                min_size=min(sizes),
                fonts=fonts,
                spans=spans,
                menlo_ratio=menlo_chars / all_chars,
            )
            block.kind = classify_block(block, float(page.rect.height))
            if block.kind not in {"chrome", "footnote"}:
                blocks.append(block)
        blocks.sort(key=lambda b: (round(b.bbox[1], 1), round(b.bbox[0], 1)))
        pages.append(blocks)
    return pages


def intersect_y(bbox: tuple[float, float, float, float], y0: float, y1: float) -> bool:
    return min(bbox[3], y1) - max(bbox[1], y0) > 1.0


def union_boxes(boxes: list[tuple[float, float, float, float]]) -> tuple[float, float, float, float] | None:
    if not boxes:
        return None
    return (
        min(b[0] for b in boxes),
        min(b[1] for b in boxes),
        max(b[2] for b in boxes),
        max(b[3] for b in boxes),
    )


def visual_union(
    page: fitz.Page,
    blocks: list[Block],
    y0: float,
    y1: float,
    include_math: bool = True,
) -> tuple[float, float, float, float] | None:
    boxes: list[tuple[float, float, float, float]] = []
    for drawing in page.get_drawings():
        rect = drawing.get("rect")
        if rect is None:
            continue
        bbox = (float(rect.x0), float(rect.y0), float(rect.x1), float(rect.y1))
        if intersect_y(bbox, y0, y1):
            boxes.append(bbox)
    for image in page.get_images(full=True):
        xref = image[0]
        for rect in page.get_image_rects(xref):
            bbox = (float(rect.x0), float(rect.y0), float(rect.x1), float(rect.y1))
            if intersect_y(bbox, y0, y1):
                boxes.append(bbox)
    for block in blocks:
        if block.kind in {"body", "h1", "h2", "h3", "caption", "code"}:
            continue
        if not include_math and block.kind == "math":
            continue
        if intersect_y(block.bbox, y0, y1):
            if block.max_size >= 6.0:
                boxes.append(block.bbox)
    return union_boxes(boxes)


def span_style(span: dict[str, Any]) -> str:
    font = span["font"]
    if font.startswith("Menlo"):
        return "code"
    if any(token in font for token in ("Demi", "Bold", "Medium")):
        return "bold"
    return "plain"


def escape_markdown_text(text: str) -> str:
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def format_markdown_fragment(text: str, style: str) -> str:
    if not text:
        return ""
    if style == "code":
        stripped = text.strip()
        left = text[: len(text) - len(text.lstrip())]
        right = text[len(text.rstrip()) :]
        return f"{left}<code>{escape_markdown_text(stripped)}</code>{right}"
    escaped = escape_markdown_text(text)
    if style == "bold":
        stripped = escaped.strip()
        if not stripped:
            return escaped
        left = escaped[: len(escaped) - len(escaped.lstrip())]
        right = escaped[len(escaped.rstrip()) :]
        return f"{left}<strong>{stripped}</strong>{right}"
    return escaped


def join_fragments(previous: str, current: str) -> str:
    if not previous:
        return current
    if not current:
        return previous
    left = previous.rstrip()
    right = current.lstrip()
    if left.endswith("-") and right and right[0].isascii() and right[0].isalpha():
        return left[:-1] + right
    if left and right and left[-1].isascii() and right[0].isascii():
        if left[-1].isalnum() and right[0].isalnum():
            return left + " " + right
    return left + right


def format_block(block: Block) -> str:
    if "\n" not in block.text:
        runs: list[tuple[str, str]] = []
        for span in block.spans:
            style = span_style(span)
            if runs and runs[-1][0] == style:
                runs[-1] = (style, runs[-1][1] + span["text"])
            else:
                runs.append((style, span["text"]))
        return "".join(format_markdown_fragment(text, style) for style, text in runs).strip()

    line_runs: list[list[tuple[str, str]]] = []
    offset = 0
    lines = block.text.splitlines()
    line_lengths = [len(line) for line in lines]
    span_positions: list[tuple[int, int, dict[str, Any]]] = []
    for span in block.spans:
        span_positions.append((offset, offset + len(span["text"]), span))
        offset += len(span["text"])
    newline_offsets: list[int] = []
    cursor = 0
    for length in line_lengths[:-1]:
        cursor += length
        newline_offsets.append(cursor)
        cursor += 1
    start = 0
    for nl in newline_offsets + [sum(line_lengths) + len(newline_offsets)]:
        runs: list[tuple[str, str]] = []
        for s_start, s_end, span in span_positions:
            lo = max(start, s_start)
            hi = min(nl, s_end)
            if hi <= lo:
                continue
            style = span_style(span)
            fragment = span["text"][lo - s_start : hi - s_start]
            if runs and runs[-1][0] == style:
                runs[-1] = (style, runs[-1][1] + fragment)
            else:
                runs.append((style, fragment))
        line_runs.append(runs)
        start = nl + 1
    out = ""
    for runs in line_runs:
        line_md = "".join(format_markdown_fragment(text, style) for style, text in runs).strip()
        out = join_fragments(out, line_md)
    return out.strip()


def paragraph_join(previous: str, current: str) -> str:
    if not previous:
        return current
    if not current:
        return previous
    left = previous.rstrip()
    right = current.lstrip()
    if left.endswith("**") or "`" in left or "`" in right:
        return left + right
    if left and right and left[-1].isascii() and right[0].isascii():
        if left[-1].isalnum() and right[0].isalnum():
            return left + " " + right
    return left + right


def is_unfinished(text: str) -> bool:
    stripped = strip_markdown(text).rstrip()
    return bool(stripped) and stripped[-1] not in "。！？.!?）)】」』”’"


def strip_markdown(text: str) -> str:
    text = re.sub(r"<[^>]+>", "", text)
    text = text.replace("`", "").replace("**", "")
    text = html.unescape(text)
    return re.sub(r"\s+", " ", text).strip()


def make_description(items: list[Item], fallback: str) -> str:
    for item in items:
        if item.kind not in {"para", "callout"}:
            continue
        plain = strip_markdown(item.text)
        if len(plain) >= 20:
            limit = 78
            if len(plain) > limit:
                cut = plain[:limit]
                candidates = [cut.rfind(mark) for mark in "。；，："]
                end = max(candidates)
                if end >= 45:
                    cut = cut[:end]
                return cut + ("" if end >= 45 else "…")
            return plain
    return fallback


def save_crop(page: fitz.Page, rect: tuple[float, float, float, float], path: pathlib.Path) -> None:
    x0, y0, x1, y1 = rect
    clip = fitz.Rect(
        max(42, x0),
        max(64, y0),
        min(float(page.rect.width) - 42, x1),
        min(float(page.rect.height) - 48, y1),
    )
    if clip.width < 20 or clip.height < 8:
        clip = fitz.Rect(48, max(64, y0), float(page.rect.width) - 48, min(float(page.rect.height) - 48, y1))
    pixmap = page.get_pixmap(matrix=fitz.Matrix(2.0, 2.0), clip=clip, alpha=False)
    pixmap.save(path)


def figure_html(asset_name: str, caption: str, number: str) -> str:
    alt = html.escape(caption, quote=True)
    caption_html = html.escape(caption)
    return (
        f'<figure class="book-figure" id="figure-{html.escape(number)}">'
        f'<img src="{ASSET_URL}/{asset_name}" alt="{alt}" loading="lazy">'
        f"<figcaption>{caption_html}</figcaption></figure>"
    )


def table_html(asset_name: str, caption: str, number: str, caption_above: bool = False) -> str:
    alt = html.escape(caption or f"表格 {number}", quote=True)
    caption_block = f"<figcaption>{html.escape(caption)}</figcaption>" if caption else ""
    image = f'<img src="{ASSET_URL}/{asset_name}" alt="{alt}" loading="lazy">'
    inside = f"{caption_block}{image}" if caption_above else f"{image}{caption_block}"
    return f'<figure class="book-table" id="table-{html.escape(number)}">{inside}</figure>'


def equation_html(asset_name: str) -> str:
    return (
        f'<div class="book-equation"><img src="{ASSET_URL}/{asset_name}" '
        'alt="原书显示公式" loading="lazy"></div>'
    )


def prepare_pages(
    pdf: fitz.Document,
    blocks_by_page: list[list[Block]],
) -> list[list[Item]]:
    prepared: list[list[Item]] = []
    asset_counter = 0

    for page_index, page in enumerate(pdf):
        if page_index + 1 in {1, 8, 9, 10}:
            prepared.append([])
            continue
        blocks = blocks_by_page[page_index]
        height = float(page.rect.height)
        captions = [b for b in blocks if b.kind == "caption"]
        consumed: set[int] = set()
        item_by_y: dict[tuple[float, float], Item] = {}
        structured = [b for b in blocks if b.kind in {"body", "heading", "h1", "h2", "h3", "caption"}]

        for caption in captions:
            match = caption_match(caption)
            if not match:
                continue
            label, number = match.groups()
            is_table = label == "表"
            if is_table:
                y0 = caption.bbox[3] + 2
                following = [
                    b
                    for b in structured
                    if (b.bbox[1], b.bbox[0]) > (caption.bbox[1], caption.bbox[0])
                    and (b.kind != "body" or len(b.plain_text) >= 70)
                ]
                y1 = min(following, key=lambda b: (b.bbox[1], b.bbox[0])).bbox[1] - 2 if following else height - 48
                y1 = min(height - 48, y1)
            else:
                y1 = caption.bbox[1] - 2
                preceding = [
                    b
                    for b in structured
                    if (b.bbox[1], b.bbox[0]) < (caption.bbox[1], caption.bbox[0])
                    and (b.kind != "body" or len(b.plain_text) >= 55)
                ]
                y0 = max(65, max(preceding, key=lambda b: (b.bbox[1], b.bbox[0])).bbox[3] + 2) if preceding else 65
            if y1 - y0 < 16:
                continue
            union = visual_union(page, blocks, y0, y1)
            if union is None:
                union = (48, y0, float(page.rect.width) - 48, y1)
            crop = (
                union[0] - 8,
                max(y0, union[1] - 6),
                union[2] + 8,
                min(y1, union[3] + 6),
            )
            asset_counter += 1
            prefix = "table" if is_table else "fig"
            asset_name = f"{prefix}-{number}-{asset_counter:04d}.png"
            save_crop(page, crop, ASSET_ROOT / asset_name)
            caption_text = caption.plain_text
            if is_table:
                rendered = table_html(asset_name, caption_text, number, caption_above=True)
                kind = "table"
            else:
                rendered = figure_html(asset_name, caption_text, number)
                kind = "figure"
            key = (round(caption.bbox[1], 1), round(caption.bbox[0], 1))
            item_by_y[key] = Item(
                page=page_index + 1,
                y0=caption.bbox[1],
                x0=caption.bbox[0],
                y1=caption.bbox[3],
                kind=kind,
                text=rendered,
                bbox=crop,
            )
            for index, block in enumerate(blocks):
                center_y = (block.bbox[1] + block.bbox[3]) / 2
                center_x = (block.bbox[0] + block.bbox[2]) / 2
                if crop[1] <= center_y <= crop[3] and crop[0] <= center_x <= crop[2]:
                    consumed.add(index)

        uncaptioned_rows: list[tuple[int, Block]] = []
        for index, block in enumerate(blocks):
            if index not in consumed and block.kind == "table_row":
                uncaptioned_rows.append((index, block))

        row_groups: list[list[tuple[int, Block]]] = []
        for row in uncaptioned_rows:
            if not row_groups:
                row_groups.append([row])
                continue
            previous = row_groups[-1][-1][1]
            if row[1].bbox[1] - previous.bbox[3] <= 18:
                row_groups[-1].append(row)
            else:
                row_groups.append([row])

        for group in row_groups:
            if len(group) < 2:
                continue
            y0 = min(b.bbox[1] for _, b in group) - 4
            y1 = max(b.bbox[3] for _, b in group) + 4
            union = visual_union(page, blocks, y0, y1, include_math=False)
            crop = (union[0] - 8, union[1] - 5, union[2] + 8, union[3] + 5) if union else (48, y0, float(page.rect.width) - 48, y1)
            asset_counter += 1
            asset_name = f"table-row-{page_index + 1:03d}-{asset_counter:04d}.png"
            save_crop(page, crop, ASSET_ROOT / asset_name)
            first = group[0][1]
            item_by_y[(round(first.bbox[1], 1), round(first.bbox[0], 1))] = Item(
                page=page_index + 1,
                y0=first.bbox[1],
                x0=first.bbox[0],
                y1=max(b.bbox[3] for _, b in group),
                kind="table",
                text=table_html(asset_name, "", f"p{page_index + 1}-{asset_counter}", False),
                bbox=crop,
            )
            for index, _ in group:
                consumed.add(index)

        for index, block in enumerate(blocks):
            if index in consumed:
                continue
            key = (round(block.bbox[1], 1), round(block.bbox[0], 1))
            if key in item_by_y:
                continue
            if block.kind in {"h1", "h2", "h3"}:
                item_by_y[key] = Item(
                    page=block.page,
                    y0=block.bbox[1],
                    x0=block.bbox[0],
                    y1=block.bbox[3],
                    kind=block.kind,
                    text=block.plain_text,
                    bbox=block.bbox,
                )
            elif block.kind == "code":
                item_by_y[key] = Item(
                    page=block.page,
                    y0=block.bbox[1],
                    x0=block.bbox[0],
                    y1=block.bbox[3],
                    kind="code",
                    text=block.text,
                    bbox=block.bbox,
                    blocks=[block],
                )
            elif block.kind == "math":
                item_by_y[key] = Item(
                    page=block.page,
                    y0=block.bbox[1],
                    x0=block.bbox[0],
                    y1=block.bbox[3],
                    kind="math",
                    text=block.plain_text,
                    bbox=block.bbox,
                    blocks=[block],
                )
            elif block.kind == "body":
                is_callout = 63 <= block.bbox[0] <= 71 and block.bbox[2] >= 480
                item_by_y[key] = Item(
                    page=block.page,
                    y0=block.bbox[1],
                    x0=block.bbox[0],
                    y1=block.bbox[3],
                    kind="callout" if is_callout else "para",
                    text=format_block(block),
                    bbox=block.bbox,
                    blocks=[block],
                )

        prepared.append(sorted(item_by_y.values(), key=lambda item: (item.page, round(item.y0, 1), round(item.x0, 1))))
    return prepared


def make_equation_items(
    prepared: list[list[Item]],
    pdf: fitz.Document,
    blocks_by_page: list[list[Block]],
) -> list[list[Item]]:
    result: list[list[Item]] = []
    counter = 0
    for page_index, items in enumerate(prepared):
        output: list[Item] = []
        position = 0
        while position < len(items):
            item = items[position]
            if item.kind != "math":
                output.append(item)
                position += 1
                continue
            group = [item]
            position += 1
            while position < len(items) and items[position].kind == "math":
                previous = group[-1]
                current = items[position]
                if current.y0 - previous.y1 <= 20 or abs(current.y0 - previous.y0) <= 5:
                    group.append(current)
                    position += 1
                else:
                    break
            boxes = [g.bbox for g in group if g.bbox]
            union = union_boxes(boxes)
            if union is None:
                continue
            crop = (union[0] - 9, union[1] - 6, union[2] + 9, union[3] + 6)
            if crop[2] - crop[0] < 30 or crop[3] - crop[1] < 10:
                continue
            counter += 1
            asset_name = f"eq-{page_index + 1:03d}-{counter:04d}.png"
            save_crop(pdf[page_index], crop, ASSET_ROOT / asset_name)
            merged = Item(
                page=item.page,
                y0=min(g.y0 for g in group),
                x0=min(g.x0 for g in group),
                y1=max(g.y1 for g in group),
                kind="equation",
                text=equation_html(asset_name),
                bbox=crop,
            )
            output.append(merged)
        result.append(output)
    return result


def collect_documents(prepared: list[list[Item]]) -> tuple[Document, list[Chapter]]:
    preface = Document("前言", "preface", "index.md", "preface")
    chapters: list[Chapter] = []
    current_chapter: Chapter | None = None
    current_document: Document = preface

    for items in prepared:
        for item in items:
            if item.kind == "h1":
                match = CHAPTER_RE.match(item.text)
                if match:
                    number = int(match.group(1))
                    title = match.group(2).strip()
                    dirname = f"ch{number:02d}"
                    overview = Document(f"第 {number} 章 {title}", dirname, "index.md", "chapter")
                    current_chapter = Chapter(number, title, dirname, overview)
                    overview.chapter = current_chapter
                    chapters.append(current_chapter)
                    current_document = overview
                elif item.text.strip() == "前言":
                    current_chapter = None
                    current_document = preface
                continue
            if item.kind == "h2":
                if current_chapter is None:
                    current_document.items.append(
                        Item(item.page, item.y0, item.x0, item.y1, "h3", item.text, item.bbox)
                    )
                    continue
                number_match = SECTION_RE.match(item.text)
                section_no = number_match.group(1) if number_match else ""
                section_file = f"s{len(current_chapter.sections) + 1:02d}.md"
                document = Document(
                    item.text,
                    current_chapter.dirname,
                    section_file,
                    "section",
                    chapter=current_chapter,
                    section_no=section_no,
                )
                current_chapter.sections.append(document)
                current_document = document
                continue
            if item.kind == "h3":
                heading = item.text
                if current_chapter is None and "前言" not in heading:
                    item.kind = "h3"
                current_document.items.append(item)
                continue
            current_document.items.append(item)
    return preface, chapters


def render_code_group(group: list[Item]) -> str:
    blocks = [item.blocks[0] for item in group if item.blocks]
    base_x = min(block.bbox[0] for block in blocks)
    char_width = 4.3
    lines: list[str] = []
    for block in blocks:
        indent = max(0, int(round((block.bbox[0] - base_x) / char_width)))
        raw_lines = block.text.splitlines() or [""]
        for line_index, line in enumerate(raw_lines):
            prefix = " " * (indent if line_index == 0 else indent + 2)
            lines.append(prefix + line.rstrip())
    return "```text\n" + "\n".join(lines) + "\n```"


def render_items(items: list[Item]) -> str:
    chunks: list[str] = []
    index = 0
    while index < len(items):
        item = items[index]
        if item.kind in {"figure", "table", "equation"}:
            chunks.append(item.text)
            index += 1
            continue
        if item.kind in {"h3", "h4"}:
            level = 3 if item.kind == "h3" else 4
            chunks.append("#" * level + " " + escape_markdown_text(item.text))
            index += 1
            continue
        if item.kind == "code":
            group = [item]
            index += 1
            while index < len(items) and items[index].kind == "code":
                previous = group[-1]
                current = items[index]
                same_page_gap = current.page == previous.page and current.y0 - previous.y1 <= 14
                next_page_gap = current.page == previous.page + 1 and previous.y1 >= 735 and current.y0 <= 105
                if same_page_gap or next_page_gap:
                    group.append(current)
                    index += 1
                else:
                    break
            chunks.append(render_code_group(group))
            continue
        if item.kind in {"para", "callout"}:
            group = [item]
            index += 1
            while index < len(items) and items[index].kind == item.kind:
                previous = group[-1]
                current = items[index]
                same_page_gap = current.page == previous.page and current.y0 - previous.y1 <= 12
                next_page_gap = current.page == previous.page + 1 and previous.y1 >= 720 and current.y0 <= 110
                partial = "".join(part.text for part in group)
                if (same_page_gap or next_page_gap) and is_unfinished(partial):
                    group.append(current)
                    index += 1
                else:
                    break
            merged = ""
            for part in group:
                merged = paragraph_join(merged, part.text)
            merged = merged.replace("****", "")
            deferred: list[Item] = []
            if (
                item.kind == "para"
                and is_unfinished(merged)
                and index < len(items)
                and items[index].kind in {"figure", "table"}
            ):
                visual_end = index
                while visual_end < len(items) and items[visual_end].kind in {"figure", "table"}:
                    visual_end += 1
                if visual_end < len(items) and items[visual_end].kind == "para":
                    deferred = items[index:visual_end]
                    index = visual_end
                    merged = paragraph_join(merged, items[index].text)
                    previous = items[index]
                    index += 1
                    while index < len(items) and items[index].kind == "para":
                        current = items[index]
                        same_page_gap = current.page == previous.page and current.y0 - previous.y1 <= 12
                        next_page_gap = current.page == previous.page + 1 and previous.y1 >= 720 and current.y0 <= 110
                        if (same_page_gap or next_page_gap) and is_unfinished(merged):
                            merged = paragraph_join(merged, current.text)
                            previous = current
                            index += 1
                        else:
                            break
            if item.kind == "callout":
                chunks.append("> " + merged)
            else:
                chunks.append(merged)
                chunks.extend(visual.text for visual in deferred)
            continue
        chunks.append(escape_markdown_text(item.text))
        index += 1
    return "\n\n".join(chunk for chunk in chunks if chunk.strip())


def frontmatter(
    title: str,
    description: str,
    document: Document,
) -> str:
    tags = ["AI Infra", "知识库", "深入理解 AI Infra"]
    if document.chapter:
        tags.append(f"第{document.chapter.number}章")
    document_type = "index" if document.kind in {"chapter", "preface"} else "reference"
    lines = [
        "---",
        f"title: {json.dumps(title, ensure_ascii=False)}",
        f"description: {json.dumps(description, ensure_ascii=False)}",
        f"type: {document_type}",
        "stage: 3",
        "level: 3",
        f"tags: [{', '.join(tags)}]",
    ]
    if document.chapter:
        lines.append(f"chapter: {document.chapter.number}")
    if document.section_no:
        lines.append(f"section: {json.dumps(document.section_no)}")
    lines.extend(["---", ""])
    return "\n".join(lines)


def chapter_nav(chapter: Chapter) -> str:
    cards = []
    for index, section in enumerate(chapter.sections, 1):
        title = html.escape(section.title)
        slug = section.filename.removesuffix(".md")
        cards.append(
            f'<a class="entry-card" href="./{slug}"><span class="entry-num">'
            f'{index:02d}</span><span class="entry-title">{title}</span></a>'
        )
    return '<div class="book-section-grid">' + "".join(cards) + "</div>"


def write_document(document: Document) -> None:
    directory = BOOK_ROOT / document.dirname
    directory.mkdir(parents=True, exist_ok=True)
    description = make_description(document.items, f"{document.title}，来自《{BOOK_TITLE}》。")
    body = render_items(document.items).strip()
    parts = [frontmatter(document.title, description, document), f"# {document.title}", ""]
    if document.kind == "chapter" and document.chapter:
        parts.extend(
            [
                f"> 本章共 {len(document.chapter.sections)} 节，覆盖原书第 {document.chapter.number} 章正文、图示和练习。",
                "",
                '<div class="book-chapter-label">本章目录</div>',
                "",
                chapter_nav(document.chapter),
                "",
            ]
        )
    parts.extend([body, ""])
    (directory / document.filename).write_text("\n".join(parts), encoding="utf-8")


def make_meta(preface: Document, chapters: list[Chapter]) -> str:
    data = {
        "title": BOOK_TITLE,
        "author": BOOK_AUTHOR,
        "preface": {"title": preface.title, "link": f"/ai-infra/book/{preface.dirname}/"},
        "chapters": [
            {
                "number": chapter.number,
                "title": chapter.title,
                "link": f"/ai-infra/book/{chapter.dirname}/",
                "sections": [
                    {
                        "title": section.title,
                        "link": f"/ai-infra/book/{chapter.dirname}/{section.filename.removesuffix('.md')}",
                    }
                    for section in chapter.sections
                ],
            }
            for chapter in chapters
        ],
    }
    sidebar = [
        {
            "text": "知识库导览",
            "items": [
                {"text": "学习路径与章节目录", "link": "/ai-infra/book/"},
                {"text": "前言：这本书怎么读", "link": data["preface"]["link"]},
            ],
        }
    ]
    part_labels = {
        1: "第一部分 · 模型与负载",
        2: "第一部分 · 模型与负载",
        3: "第一部分 · 模型与负载",
        4: "第二部分 · 芯片与系统",
        5: "第二部分 · 芯片与系统",
        6: "第二部分 · 芯片与系统",
        7: "第二部分 · 芯片与系统",
        8: "第三部分 · 推理与训练系统",
        9: "第三部分 · 推理与训练系统",
        10: "第三部分 · 推理与训练系统",
        11: "第三部分 · 推理与训练系统",
        12: "第三部分 · 推理与训练系统",
    }
    last_part = None
    for chapter in data["chapters"]:
        part = part_labels[chapter["number"]]
        if part != last_part:
            sidebar.append({"text": part, "items": []})
            last_part = part
        sidebar[-1]["items"].append(
            {
                "text": f'{chapter["number"]:02d} · {chapter["title"]}',
                "link": chapter["link"],
                "items": [
                    {"text": section["title"], "link": section["link"]}
                    for section in chapter["sections"]
                ],
            }
        )
    return (
        "// Generated by tools/build_ai_infra_kb.py. Do not edit by hand.\n"
        f"export const aiInfraBook = {json.dumps(data, ensure_ascii=False, indent=2)}\n\n"
        f"export const aiInfraBookSidebar = {json.dumps(sidebar, ensure_ascii=False, indent=2)}\n"
    )


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("pdf", nargs="?", default=str(DEFAULT_PDF))
    args = parser.parse_args()
    pdf_path = pathlib.Path(args.pdf)
    if not pdf_path.exists():
        print(f"PDF not found: {pdf_path}", file=sys.stderr)
        return 1

    for target in (BOOK_ROOT, ASSET_ROOT):
        resolved = target.resolve()
        allowed = ROOT.resolve()
        if allowed not in resolved.parents:
            raise RuntimeError(f"Refusing to clear path outside repository: {resolved}")
        if target.exists():
            shutil.rmtree(target)
    BOOK_ROOT.mkdir(parents=True, exist_ok=True)
    ASSET_ROOT.mkdir(parents=True, exist_ok=True)
    META_PATH.parent.mkdir(parents=True, exist_ok=True)

    pdf = fitz.open(pdf_path)
    blocks = read_blocks(pdf)
    prepared = prepare_pages(pdf, blocks)
    prepared = make_equation_items(prepared, pdf, blocks)
    preface, chapters = collect_documents(prepared)

    write_document(preface)
    for chapter in chapters:
        write_document(chapter.overview)
        for section in chapter.sections:
            write_document(section)

    META_PATH.write_text(make_meta(preface, chapters), encoding="utf-8")
    if LIBRARY_INDEX_TEMPLATE.exists():
        shutil.copyfile(LIBRARY_INDEX_TEMPLATE, BOOK_ROOT / "index.md")
    section_count = sum(len(chapter.sections) for chapter in chapters)
    image_count = len(list(ASSET_ROOT.glob("*.png")))
    print(
        json.dumps(
            {
                "chapters": len(chapters),
                "sections": section_count,
                "pages": len(chapters) + section_count + 1,
                "assets": image_count,
                "output": str(BOOK_ROOT),
            },
            ensure_ascii=False,
            indent=2,
        )
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
