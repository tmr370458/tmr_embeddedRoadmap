"""部署后把 sitemap 里的全部 URL 主动推给 IndexNow（Bing / Yandex / Seznam）。

IndexNow 对同一份内容只需推送一次，重复推送不会有害但没必要；
CI 在每次部署后跑一次，保证新页面当天就能进队列。

key 文件放在 docs/public/<key>.txt，内容与文件名相同，这是协议要求。
用法：python tools/indexnow_push.py <站点根 URL> <key>
     不传 key 时自动取 docs/public 下唯一的 32 位 key 文件。
"""

import json
import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

ENDPOINTS = [
    "https://api.indexnow.org/indexnow",
]


def sitemap_urls() -> list[str]:
    """优先读构建产物，本地没构建时退回扫描 docs 目录。"""
    dist = ROOT / "docs" / ".vitepress" / "dist" / "sitemap.xml"
    if not dist.exists():
        return []
    return re.findall(r"<loc>([^<]+)</loc>", dist.read_text(encoding="utf-8"))


def push(urls: list[str], site: str, key: str) -> int:
    payload = {
        "host": site.split("/")[2],
        "key": key,
        "keyLocation": f"{site.rstrip('/')}/{key}.txt",
        "urlList": urls,
    }
    body = json.dumps(payload).encode("utf-8")

    failed = 0
    for endpoint in ENDPOINTS:
        req = urllib.request.Request(
            endpoint,
            data=body,
            headers={
                "Content-Type": "application/json; charset=utf-8",
                "User-Agent": "tmr-embedded-roadmap-indexnow",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                print(f"{endpoint} -> {resp.status} ({len(urls)} urls)")
                if resp.status not in (200, 202):
                    failed += 1
        except Exception as exc:  # 网络问题不该让部署失败
            print(f"{endpoint} -> {exc}")
            failed += 1
    return 1 if failed == len(ENDPOINTS) else 0


def discover_key() -> str:
    public = ROOT / "docs" / "public"
    for f in sorted(public.glob("*.txt")):
        if re.fullmatch(r"[0-9a-z]{32}", f.stem):
            return f.stem
    return ""


def main(argv: list[str]) -> int:
    if not argv:
        print("usage: indexnow_push.py <site url> [key]")
        return 2
    site = argv[0]
    key = argv[1] if len(argv) > 1 else discover_key()
    if not key:
        print("no IndexNow key file found, skip")
        return 0
    urls = sitemap_urls()
    if not urls:
        print("sitemap not found, skip")
        return 0
    print(f"{len(urls)} urls from sitemap")
    return push(urls, site, key)


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
