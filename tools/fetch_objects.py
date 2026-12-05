"""补齐本地缺失的 git 对象（blob / tree），用于 API 提交后的 SHA 对齐。

用法：python tools/fetch_objects.py <tree sha>
"""

import base64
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
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.load(resp)


def git(*args, data=None):
    return subprocess.run(["git", *args], input=data, capture_output=True)


def exists(sha):
    return git("cat-file", "-e", sha).returncode == 0


def main(argv):
    root_sha = argv[0]
    # 传 commit sha 时先解析到 tree
    meta = api(f"/git/commits/{root_sha}")
    if "tree" in meta:
        root_sha = meta["tree"]["sha"]
    tree = api(f"/git/trees/{root_sha}?recursive=1")

    blobs = [e for e in tree["tree"] if e["type"] == "blob" and not exists(e["sha"])]
    for i, entry in enumerate(blobs, 1):
        data = api(f"/git/blobs/{entry['sha']}")
        content = base64.b64decode(data["content"])
        raw = b"blob %d\0" % len(content) + content
        res = git("hash-object", "-w", "-t", "blob", "--stdin", data=content)
        got = res.stdout.decode().strip()
        if got != entry["sha"]:
            raise SystemExit(f"blob mismatch {entry['path']}: {got} != {entry['sha']}")
        print(f"[{i}/{len(blobs)}] blob {entry['path']}")

    # 用临时 index 重建：update-index 会自动生成各级 subtree，最后 write-tree 出根树
    import os
    import tempfile

    index = tempfile.NamedTemporaryFile(delete=False, suffix=".index")
    index.close()
    os.unlink(index.name)
    env = dict(os.environ, GIT_INDEX_FILE=index.name)

    blobs_only = [e for e in tree["tree"] if e["type"] == "blob"]
    for entry in blobs_only:
        res = subprocess.run(
            ["git", "update-index", "--add", "--cacheinfo",
             f"{entry['mode']},{entry['sha']},{entry['path']}"],
            capture_output=True,
            env=env,
        )
        if res.returncode != 0:
            raise SystemExit(res.stderr.decode())

    got = subprocess.run(
        ["git", "write-tree"], capture_output=True, env=env, check=True
    ).stdout.decode().strip()
    os.unlink(index.name)
    print("rebuilt tree", got, "expected", root_sha)
    return 0 if got == root_sha else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
