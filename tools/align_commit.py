"""git push/fetch 被 TLS 阻断时，把本地 HEAD 对齐到远程提交 SHA。

前提：本地 HEAD 与远程提交内容一致（由 api_commit.ps1 推上去的那次）。
做法：拉远程提交对象，按原字节重建 commit，再重指 refs/heads/master。

用法：python tools/align_commit.py <远程 SHA>
"""

import datetime
import hashlib
import json
import subprocess
import sys
import urllib.request

REPO = "tmr370458/tmr_embeddedRoadmap"


def api(path):
    req = urllib.request.Request(
        f"https://api.github.com/repos/{REPO}{path}",
        headers={"User-Agent": "codex", "Accept": "application/vnd.github+json"},
    )
    with urllib.request.urlopen(req, timeout=40) as resp:
        return json.load(resp)


def git(*args, data=None):
    return subprocess.run(
        ["git", *args], input=data, capture_output=True, check=True
    ).stdout


def unix(text):
    dt = datetime.datetime.strptime(text, "%Y-%m-%dT%H:%M:%SZ")
    return int(dt.replace(tzinfo=datetime.timezone.utc).timestamp())


def main(sha_args):
    sha = sha_args[0]
    commit = api(f"/git/commits/{sha}")
    author_ts = unix(commit["author"]["date"])
    committer_ts = unix(commit["committer"]["date"])
    message = commit["message"]

    def build(name, ts, cts, offset, tail):
        lines = [
            f"tree {commit['tree']['sha']}",
            f"parent {commit['parents'][0]['sha']}",
            f"author {name} <{commit['author']['email']}> {ts} {offset}",
            f"committer {name} <{commit['committer']['email']}> {cts} {offset}",
            "",
            message,
        ]
        return ("\n".join(lines) + tail).encode("utf-8")

    # API 不返回时区偏移，所以在 ±1 天窗口内暴力对齐字节。
    for name in ("TMR", "tmr"):
        for offset in ("+0000", "+0800"):
            for tail in ("\n", ""):
                for delta in range(-86400, 86401):
                    body = build(name, author_ts + delta, committer_ts + delta, offset, tail)
                    got = hashlib.sha1(b"commit %d\0" % len(body) + body).hexdigest()
                    if got == sha:
                        git("hash-object", "-w", "-t", "commit", "--stdin", data=body)
                        git("update-ref", "refs/heads/master", sha)
                        print("aligned to", sha)
                        return 0
    print("could not reconstruct commit", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
