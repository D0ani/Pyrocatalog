"""Fehlende Produktbilder direkt von Herstellerseiten holen.

Unterstützt:
  - Lesli  (lesli.de, WooCommerce Store-API)
  - Nico   (nico-feuerwerk.de, Shopware-Sitemap + og:image der Produktseite)

Weco und Comet führen die Discounter-Artikel nicht namentlich auf ihren Seiten;
deren Bilder kommen über tools/update.py von discounterfeuerwerk.de.
"""
from __future__ import annotations

import difflib
import gzip
import html
import json
import re
import time
import urllib.request
from pathlib import Path

UA = {"User-Agent": "PyroCatalog-Updater/1.0 (+https://github.com/D0ani/Pyrocatalog)"}
CACHE_MAX_AGE = 24 * 3600


def _get(url: str, timeout: int = 30) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
        return r.read()


def norm(s: str) -> str:
    s = s.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss").replace("&", "und")
    return re.sub(r"[^a-z0-9]", "", s)


def lookup(index: dict, name: str):
    """Exakter Treffer, sonst Umlaut-tolerant, sonst eindeutiger Präfix, sonst sehr ähnlicher Name."""
    k = norm(name)
    if k in index:
        return index[k]
    strip_e = lambda x: re.sub(r"(?<=[aou])e", "", x)   # roemisch == romisch
    for key, v in index.items():
        if strip_e(key) == strip_e(k):
            return v
    if len(k) >= 6:
        pre = [key for key in index if key.startswith(k)]
        if len(pre) == 1:
            return index[pre[0]]
    m = difflib.get_close_matches(k, list(index), n=1, cutoff=0.9)
    return index[m[0]] if m else None


def _cached_json(path: Path, loader):
    if path.exists() and time.time() - path.stat().st_mtime < CACHE_MAX_AGE:
        return json.loads(path.read_text(encoding="utf-8"))
    data = loader()
    path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    return data


# ------------------------------------------------------------------ Lesli
def lesli_index(cache: Path) -> dict:
    def load():
        items, page = [], 1
        while page <= 10:
            batch = json.loads(_get(f"https://lesli.de/wp-json/wc/store/v1/products?per_page=100&page={page}"))
            if not batch:
                break
            items += batch
            page += 1
            time.sleep(1)
        return items
    products = _cached_json(cache / "lesli_products.json", load)
    index = {}
    for p in products:
        name = re.sub(r"^\d+\s+", "", html.unescape(p["name"])).strip()   # "04769 Pyro Party" -> "Pyro Party"
        if p.get("images"):
            index.setdefault(norm(name), p["images"][0]["src"])
    return index


# ------------------------------------------------------------------ Nico
def nico_index(cache: Path) -> dict:
    def load():
        root = _get("https://www.nico-feuerwerk.de/sitemap.xml").decode("utf-8", "replace")
        urls = []
        for loc in re.findall(r"<loc>([^<]+)</loc>", root):
            raw = _get(html.unescape(loc))
            xml = gzip.decompress(raw) if loc.endswith(".gz") else raw
            urls += re.findall(r"<loc>([^<]+)</loc>", xml.decode("utf-8", "replace"))
        return [u for u in urls if re.search(r"/[^/]+/\d+$", u) and "/blog/" not in u]
    urls = _cached_json(cache / "nico_urls.json", load)
    index = {}
    for u in urls:
        slug = u.rstrip("/").split("/")[-2]
        # "Dragon-s-Breath-160-Schuss" -> "Dragon-s-Breath"
        name = re.split(r"-\d+(?:-Schuss|er-|-tlg|-St|-Stk|-Teile|-Btl)", slug, maxsplit=1)[0]
        index.setdefault(norm(name), u)
    return index


def nico_image(page_url: str):
    page = _get(page_url).decode("utf-8", "replace")
    m = re.search(r'<meta property="og:image" content="([^"]+)"', page)
    return html.unescape(m.group(1)) if m else None


# ------------------------------------------------------------------ Ablauf
def run(products, img_dir: Path, cache: Path, log=print, delay: float = 1.2):
    from update import save_image  # gleiche Bildaufbereitung wie update.py

    missing = [p for p in products if p.get("has_image") and not (img_dir / f"{p['id']}.webp").exists()]
    sources = {
        "lesli": (lesli_index, lambda v: v),
        "nico": (nico_index, nico_image),
    }
    for maker, (make_index, resolve) in sources.items():
        todo = [p for p in missing if (p.get("importeur") or "").lower() == maker]
        if not todo:
            continue
        try:
            index = make_index(cache)
        except Exception as e:
            log(f"Hersteller {maker}: Katalog nicht erreichbar ({e})")
            continue
        ok = 0
        for p in todo:
            hit = lookup(index, p["name"])
            if not hit:
                continue
            try:
                src = resolve(hit)
                if src:
                    save_image(_get(src), img_dir / f"{p['id']}.webp")
                    ok += 1
            except Exception as e:
                log(f"  {maker} {p['name']}: {e}")
            time.sleep(delay)
        log(f"Hersteller {maker}: {ok} von {len(todo)} fehlenden Bildern gefunden")
