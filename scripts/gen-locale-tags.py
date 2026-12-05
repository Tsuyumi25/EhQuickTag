#!/usr/bin/env python3
"""Build Japanese / Korean tag names from EhPanda-Team/ehpanda-tag-database and EHWiki.

輸出 `{namespace: {raw: name}}`，每個語言一個 `<locale>.json.gz`。譯名跟 raw 只差
大小寫、空白或標點的條目丟掉——顯示端沒譯名時本來就退回 raw。

ja 的 character / parody 改用 EHWiki 頁面上的 Japanese 欄位。EhPanda 的 ja seed 來自
Nu 的 userscript，那份表沒有 namespace，只用註解分作者、同人グループ等段落，而且沒有
角色段、作品段只有一條；seed 把同名 key 塞進每個 namespace，於是 EhPanda 的
character / parody / temp 裡幾乎都是作者或社團名。

授權：EhPanda 的 ja 是 CC BY 4.0（e-hentaidb.com、Nu 的 userscript），ko 是
Unlicense（project-violet/tag-info）；EHWiki 是 GFDL 1.2+。
"""
import gzip
import html
import json
import re
import sys
import urllib.request
from pathlib import Path

RELEASE = "https://github.com/EhPanda-Team/ehpanda-tag-database/releases/latest/download/"
SEPARATORS = re.compile(r"[\s\-_.]")
MISFILED = {"character", "parody", "temp"}
KEEP = {("parody", "original")}
WIKI_CATEGORY_TO_NS = {"series": "parody", "character": "character"}
JAPANESE = re.compile(r"<dt>(?:Japanese|Chinese/Japanese|Japanese/Chinese)</dt><dd>(.*?)</dd>", re.S)
TAG = re.compile(r"<[^>]+>")
PLACEHOLDER = re.compile(r"[?？]+")


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "eh-quick-tag"})
    with urllib.request.urlopen(req) as res:
        return res.read()


def same_as_raw(name: str, raw: str) -> bool:
    return SEPARATORS.sub("", name.lower()) == SEPARATORS.sub("", raw.lower())


def ehpanda_names(locale: str) -> dict[str, dict[str, str]]:
    database = json.loads(fetch(RELEASE + f"{locale}.json"))
    return {
        section["namespace"]: {
            raw: entry["name"]
            for raw, entry in section["data"].items()
            if entry.get("name") and not same_as_raw(entry["name"], raw)
        }
        for section in database["data"]
    }


def wiki_japanese(variants: list[dict]) -> str | None:
    names: list[str] = []
    for variant in variants:
        for block in [variant["prelude"], *variant["blocks"]]:
            for m in JAPANESE.findall(block):
                name = html.unescape(TAG.sub("", m)).strip()
                if name and not PLACEHOLDER.fullmatch(name) and name not in names:
                    names.append(name)
    # 同一個 tag 的多個 variant 是同名的不同角色或作品，只挑一個日文名會標錯其他幾個
    return " / ".join(names) or None


def wiki_names(wiki_gz: Path) -> dict[str, dict[str, str]]:
    entries = json.loads(gzip.decompress(wiki_gz.read_bytes()))["entries"]
    result: dict[str, dict[str, str]] = {ns: {} for ns in WIKI_CATEGORY_TO_NS.values()}
    for key, variants in entries.items():
        category, _, slug = key.partition("/")
        ns = WIKI_CATEGORY_TO_NS.get(category)
        if ns is None:
            continue
        raw = slug.replace("_", " ")
        name = wiki_japanese(variants)
        if name and not same_as_raw(name, raw):
            result[ns][raw] = name
    return result


def japanese(wiki_gz: Path) -> dict[str, dict[str, str]]:
    names = ehpanda_names("ja")
    for ns in MISFILED:
        names[ns] = {raw: name for raw, name in names.get(ns, {}).items() if (ns, raw) in KEEP}
    for ns, wiki in wiki_names(wiki_gz).items():
        names[ns] = {**names[ns], **wiki}
    return names


def write(names: dict[str, dict[str, str]], out: Path) -> None:
    payload = {ns: dict(sorted(d.items())) for ns, d in sorted(names.items()) if d}
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n"
    out.write_bytes(gzip.compress(text.encode("utf-8"), compresslevel=9, mtime=0))
    print(f"{out}: {sum(len(d) for d in payload.values())} names")


def main(wiki_gz: Path, out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    write(japanese(wiki_gz), out_dir / "ja.json.gz")
    write(ehpanda_names("ko"), out_dir / "ko.json.gz")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        print(f"usage: {sys.argv[0]} <wiki.json.gz> <out_dir>", file=sys.stderr)
        sys.exit(1)
    main(Path(sys.argv[1]), Path(sys.argv[2]))
