"""
ehwiki.org tag page crawler. Two modes:

  all         (= collect + download) full crawl, cache to ~/eh-wiki-cache/.
              For initial bootstrap on a fresh machine. ~3 hours, ~120 MB cache.
  collect     phase 1 only: walk Category indices, write urls.txt
  download    phase 2 only: download HTML for URLs in urls.txt
  incremental query RecentChanges API → fetch only NEW / CHANGED pages, merge
              into existing JSON. `--walk-index` also walks the Category
              indices for pages RecentChanges does not show (renames, categories
              set by a template). Used by GHA daily. No persistent cache.
"""
from __future__ import annotations
import argparse
import http.client
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from wiki_extract import (  # noqa: E402
    CATEGORIES, CATEGORY_PATHS,
    extract_one, build_payload, write_json_gz, read_json_gz,
)

BASE = 'https://ehwiki.org'
CACHE = Path.home() / 'eh-wiki-cache'
USER_AGENT = 'eh-quick-tag-wiki-crawler/0.1 (https://github.com/Tsuyumi25/EhQuickTag)'

CONCURRENCY = 5
DELAY_SEC = 0.1
# ehwiki.org/robots.txt 的 Crawl-delay。走一次分類索引要 67 個請求，每秒兩個時會吃到 429
CRAWL_DELAY_SEC = 10
RETRIES = 3
RETRY_BACKOFF_SEC = 30
# wiki 要求等更久就放棄，留給下一次排程
MAX_RETRY_WAIT_SEC = 600


def fetch(url: str) -> str:
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode('utf-8')


_last_request_at = float('-inf')


def fetch_paced(url: str) -> str:
    """`fetch` spaced by CRAWL_DELAY_SEC, retrying 429, 5xx and network errors."""
    global _last_request_at
    attempt = 0
    while True:
        time.sleep(max(0.0, _last_request_at + CRAWL_DELAY_SEC - time.monotonic()))
        _last_request_at = time.monotonic()
        try:
            return fetch(url)
        except (OSError, http.client.HTTPException) as e:
            wait = RETRY_BACKOFF_SEC * 2 ** attempt
            if isinstance(e, urllib.error.HTTPError):
                if e.code != 429 and e.code < 500:
                    raise
                retry_after = e.headers.get('Retry-After') or ''
                if retry_after.isdigit():
                    wait = max(wait, int(retry_after))
            attempt += 1
            if attempt > RETRIES or wait > MAX_RETRY_WAIT_SEC:
                raise
            print(f'  {e}, retrying in {wait}s: {url}', file=sys.stderr)
            time.sleep(wait)


def collect_category_urls(category_path: str) -> list[str]:
    urls: list[str] = []
    url = f'{BASE}/wiki/{category_path}'
    page_n = 0
    while url:
        page_n += 1
        print(f'  fetching index page {page_n}: {url}', file=sys.stderr)
        html = fetch_paced(url)
        m = re.search(r'<div id="mw-pages">(.*?)<div class="printfooter"', html, re.DOTALL)
        if not m:
            break
        body = m.group(1)
        for href in re.findall(r'<li><a href="(/wiki/[^"]+)"', body):
            urls.append(href)
        nxt = re.search(
            r'<a href="/index\.php\?title=' + re.escape(category_path) + r'&amp;(pagefrom=[^"#]+)[^"]*"[^>]*>next page</a>',
            html,
        )
        if nxt:
            # 連結指向 /index.php，robots.txt 不讓爬；/wiki/ 底下帶同一個參數是同一頁
            url = f"{BASE}/wiki/{category_path}?{nxt.group(1).replace('&amp;', '&')}"
        else:
            url = None
    return urls


def slug_from_url(wiki_path: str) -> str:
    """`/wiki/big_breasts` → `big_breasts` (URL-decoded, filesystem-safe)."""
    name = wiki_path.removeprefix('/wiki/')
    name = urllib.parse.unquote(name)
    return name.replace('/', '__')


# ---------------- full-crawl mode (collect / download / all) ----------------


def phase1_collect() -> dict[str, list[str]]:
    CACHE.mkdir(parents=True, exist_ok=True)
    catalog: dict[str, list[str]] = {}
    for cat_key in CATEGORIES:
        cat_path = CATEGORY_PATHS[cat_key]
        print(f'[phase 1] {cat_key} ({cat_path})', file=sys.stderr)
        urls = collect_category_urls(cat_path)
        catalog[cat_key] = urls
        print(f'  → {len(urls)} URLs', file=sys.stderr)
    urls_file = CACHE / 'urls.txt'
    with urls_file.open('w') as f:
        for cat_key, urls in catalog.items():
            for u in urls:
                f.write(f'{cat_key}\t{u}\n')
    print(f'[phase 1 done] wrote {urls_file}', file=sys.stderr)
    return catalog


def phase2_download(catalog: dict[str, list[str]]) -> None:
    total = sum(len(v) for v in catalog.values())
    print(f'[phase 2] downloading {total} pages with {CONCURRENCY} threads', file=sys.stderr)
    done = 0
    skipped = 0

    def task(cat_key: str, wiki_path: str) -> tuple[str, bool]:
        out_dir = CACHE / cat_key
        out_dir.mkdir(parents=True, exist_ok=True)
        out_path = out_dir / f'{slug_from_url(wiki_path)}.html'
        if out_path.exists() and out_path.stat().st_size > 100:
            return wiki_path, True
        try:
            html = fetch(BASE + wiki_path)
            out_path.write_text(html)
        except Exception as e:
            print(f'  ERR {wiki_path}: {e}', file=sys.stderr)
        finally:
            # Always sleep so a failing server doesn't get 5 threads × 0 delay burst
            time.sleep(DELAY_SEC)
        return wiki_path, False

    with ThreadPoolExecutor(max_workers=CONCURRENCY) as ex:
        futures = [ex.submit(task, cat, url) for cat, urls in catalog.items() for url in urls]
        for fut in as_completed(futures):
            _, was_skipped = fut.result()
            done += 1
            if was_skipped:
                skipped += 1
            if done % 100 == 0:
                print(f'  {done}/{total} ({skipped} cached)', file=sys.stderr)
    print(f'[phase 2 done] {done} processed, {skipped} from cache', file=sys.stderr)


def load_catalog() -> dict[str, list[str]]:
    urls_file = CACHE / 'urls.txt'
    if not urls_file.exists():
        return {}
    catalog: dict[str, list[str]] = {}
    for line in urls_file.read_text().splitlines():
        if '\t' not in line:
            continue
        cat, url = line.split('\t', 1)
        catalog.setdefault(cat, []).append(url)
    return catalog


# ---------------- incremental mode ----------------


def query_changed_pages(since: str) -> dict[str, str]:
    """Tag pages edited or created since the ISO timestamp → `{cat/lower-slug: wiki_path}`.
    The query returns each page's categories too, so a new page needs no index walk."""
    cat_of_title = {path.replace('_', ' '): cat for cat, path in CATEGORY_PATHS.items()}
    params = {
        'action': 'query', 'format': 'json', 'formatversion': '2',
        'generator': 'recentchanges', 'grcnamespace': '0', 'grclimit': '500', 'grcend': since,
        'prop': 'categories', 'clcategories': '|'.join(cat_of_title), 'cllimit': '500',
    }
    changed: dict[str, str] = {}
    cont: dict[str, str] = {}
    while True:
        resp = json.loads(fetch_paced(f'{BASE}/api.php?{urllib.parse.urlencode(params | cont)}'))
        # API 的錯誤也是 HTTP 200，當成沒有變化的話這段時間的修改就永遠漏掉
        if 'error' in resp:
            raise SystemExit(f'[fatal] recentchanges query failed: {resp["error"]}')
        for page in resp.get('query', {}).get('pages', []):
            wiki_path = '/wiki/' + urllib.parse.quote(page['title'].replace(' ', '_'))
            for category in page.get('categories', []):
                changed[f'{cat_of_title[category["title"]]}/{slug_from_url(wiki_path).lower()}'] = wiki_path
        cont = resp.get('continue', {})
        if not cont:
            return changed


def collect_live_catalog() -> dict[str, str]:
    """Category indices → `{cat/lower-slug: wiki_path}` for every main-namespace page."""
    live: dict[str, str] = {}
    for cat in CATEGORIES:
        print(f'[catalog] {cat}', file=sys.stderr)
        urls = collect_category_urls(CATEGORY_PATHS[cat])
        # index HTML 結構一變 collect_category_urls 會安靜回空 list，新頁面就再也補不進來
        if not urls:
            raise SystemExit(f'[fatal] category {cat} listed no pages')
        for wiki_path in urls:
            slug = slug_from_url(wiki_path)
            # 分類頁也會列出 User talk: 之類其他 namespace 的頁面
            if ':' in slug:
                continue
            live.setdefault(f'{cat}/{slug.lower()}', wiki_path)
        print(f'  → {len(urls)} pages', file=sys.stderr)
    return live


def cmd_incremental(existing_json: Path, out_path: Path, since: str, walk_index: bool) -> None:
    """Incremental update: fetch pages touched since the last run.
    Never drops entries: collect_category_urls can stop early on an unexpected index
    page, and a partial catalog must not read as deletions."""
    try:
        existing = read_json_gz(existing_json)
        # Schema version guard——existing payload 是 v1/v2 shape (KV variants + shared
        # dict) 時直接跟新 extract_one() 產的 v3 shape ({prelude, blocks[]} list) 混
        # 寫進 payload 會靜默炸掉 client 端 (v-for(block in variant.blocks) 拿到
        # undefined、wiki panel 對未 refresh 的 entry 全空白)。碰到就 raise 強制走
        # `all` + extract-wiki-tags.py full rebuild path
        version = existing.get('version', 1)
        if version < 3:
            raise SystemExit(
                f'[fatal] existing payload is v{version}, incompatible with current v3 '
                'extractor shape. Run `fetch-wiki-tags.py all` + `extract-wiki-tags.py` '
                'to do a full rebuild first.'
            )
        entries: dict[str, list] = existing.get('entries', {})
        print(f'[read] existing entries: {len(entries)} (payload v{version})', file=sys.stderr)
    except FileNotFoundError:
        print(f'[read] {existing_json} not found, starting empty', file=sys.stderr)
        entries = {}

    print(f'[recentchanges] since {since}', file=sys.stderr)
    hits = query_changed_pages(since)
    print(f'  changed tag pages: {len(hits)}', file=sys.stderr)

    if walk_index:
        live = collect_live_catalog()
        missing = {key: path for key, path in live.items() if key not in entries}
        print(f'[catalog] {len(live)} live pages, {len(missing)} missing', file=sys.stderr)
        hits = missing | hits

    # 抓不到或抽不出內文就讓整次失敗：下次從上一次成功的時間查起，這一頁才不會漏掉
    refetched = popped = kept_on_error = 0
    changed = False
    for key, wiki_path in hits.items():
        try:
            html = fetch_paced(BASE + wiki_path)
        except urllib.error.HTTPError as e:
            if e.code not in (404, 410):
                raise
            print(f'  ERR fetch {key}: {e}, keeping existing', file=sys.stderr)
            kept_on_error += 1
            continue
        data = extract_one(html)
        if data is None:
            # Body exists but no parseable fields — DNP-like, safe to remove
            changed |= entries.pop(key, None) is not None
            popped += 1
        else:
            # entry is list[dict] — {prelude, blocks[]} per variant
            changed |= entries.get(key) != data
            entries[key] = data
            refetched += 1

    print(
        f'[done] refetched={refetched} popped={popped} kept_on_error={kept_on_error} '
        f'→ {len(entries)} entries',
        file=sys.stderr,
    )
    # payload 帶產生時間，每次寫出來的檔案都不同，data 分支會多一個沒有內容的 commit
    if not changed and out_path == existing_json:
        print('no change, leaving the file alone', file=sys.stderr)
        return
    raw_size = write_json_gz(build_payload(entries), out_path)
    print(
        f'wrote {out_path} ({out_path.stat().st_size:,} gzipped, {raw_size:,} raw)',
        file=sys.stderr,
    )


# ---------------- CLI ----------------


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest='cmd', required=True)
    sub.add_parser('collect', help='phase 1 only')
    sub.add_parser('download', help='phase 2 only (needs prior collect)')
    sub.add_parser('all', help='collect + download (full crawl to ~/eh-wiki-cache)')
    inc = sub.add_parser('incremental', help='diff against existing JSON, fetch only changes')
    inc.add_argument('--existing-json', type=Path, required=True, help='input wiki.json.gz')
    inc.add_argument('--out', type=Path, required=True, help='output wiki.json.gz')
    inc.add_argument('--since', required=True, help='ISO timestamp of the last successful run')
    inc.add_argument('--walk-index', action='store_true', help='also look for pages missing from the JSON')
    args = p.parse_args()

    if args.cmd == 'collect':
        phase1_collect()
    elif args.cmd == 'download':
        catalog = load_catalog()
        if not catalog:
            print('no urls.txt; run `collect` first', file=sys.stderr)
            sys.exit(1)
        phase2_download(catalog)
    elif args.cmd == 'all':
        catalog = phase1_collect()
        phase2_download(catalog)
    elif args.cmd == 'incremental':
        cmd_incremental(args.existing_json, args.out, args.since, args.walk_index)


if __name__ == '__main__':
    main()
