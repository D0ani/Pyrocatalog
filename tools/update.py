#!/usr/bin/env python3
"""PyroCatalog – Daten und Bilder aktualisieren.

Ablauf:
  1. Produkte und Märkte von discounterfeuerwerk.de holen (Cache in tools/cache/)
  2. Fehlende/geänderte Produktbilder laden (langsam, um den Server zu schonen)
  3. Fehlende Bilder von Herstellerseiten ergänzen (tools/hersteller_bilder.py)
  4. daten/maerkte.js und daten/<markt>.js erzeugen

Aufruf (aus dem Projektordner):
  python tools/update.py                 # alles
  python tools/update.py --offline       # nur aus dem Cache neu erzeugen
  python tools/update.py --no-images     # ohne Bilder-Download
  python tools/update.py --max-images 300
"""
from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "tools" / "cache"
DATA_DIR = ROOT / "daten"
IMG_DIR = ROOT / "bilder"
MANIFEST = IMG_DIR / "manifest.json"          # id -> Bildversion bzw. Quelle
EXTRAS = ROOT / "tools" / "extras.json"       # eigene Prospekt-Einträge
AKTIONEN = ROOT / "tools" / "aktionen.json"   # Prospekt-/App-/Kartenpreise und Einkaufsrabatte

# Bezeichnung für app_price aus der API je Markt
APP_LABELS = {"lidl": "mit Lidl Plus", "penny": "mit Penny App", "kaufland": "mit Kaufland Card"}

API = "https://discounterfeuerwerk.de/api"
UA = {"User-Agent": "PyroCatalog-Updater/1.0 (+https://github.com/D0ani/Pyrocatalog)"}

# Anzeigenamen für Märkte (Rest: Name aus der API)
DISPLAY_NAMES = {
    "aldi-sud": "Aldi Süd", "aldi-nord": "Aldi Nord", "rewe": "REWE", "muller": "Müller",
    "posten-boerse": "Posten Börse", "sonder-preis": "Sonderpreis Baumarkt",
}
CATEGORIES = {
    "cakes": "Batterie", "compounds": "Verbund", "vuurpijlen": "Raketen", "fonteinen": "Fontäne",
    "pakketten": "Sortiment", "knalvuurwerk": "Knallkörper", "single-shots": "Bombenrohr", "overig": "Sonstiges",
}


def log(*a):
    print(*a, flush=True)


def http_get(url: str, timeout: int = 30) -> bytes:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def season_start(today: dt.date | None = None) -> int:
    """Silvester-Saison: ab Juli gilt das laufende Jahr (2026 -> Saison 2026/27)."""
    today = today or dt.date.today()
    return today.year if today.month >= 7 else today.year - 1


def shop_key(name: str) -> str:
    return name.lower().replace(" ", "-")


def num(v):
    try:
        return round(float(v), 2)
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------- 1. Daten holen
def get_json(url: str):
    raw = http_get(url)
    if raw.lstrip()[:1] not in (b"[", b"{"):
        title = re.search(rb"<title>(.*?)</title>", raw, re.S)
        raise ValueError("HTML statt JSON – vermutlich Bot-Schutz der Seite"
                         + (f" ({title.group(1).decode(errors='replace').strip()})" if title else ""))
    return json.loads(raw)


def fetch_products() -> list:
    """Alle Produkte holen. Die API liefert seit 12/2026 Seiten à 100 ({items, total, page, limit})."""
    base = f"{API}/products?active=1&country=DE&shop="
    first = get_json(base)
    if isinstance(first, list):  # altes Format: alles auf einmal
        return first
    items, total, page = list(first["items"]), int(first["total"]), 1
    while len(items) < total:
        page += 1
        time.sleep(1)
        batch = get_json(f"{base}&page={page}")["items"]
        if not batch:
            break
        items.extend(batch)
    if len(items) < total:
        raise ValueError(f"nur {len(items)} von {total} Produkten geladen")
    return items


def fetch(offline: bool):
    CACHE.mkdir(parents=True, exist_ok=True)
    pf, sf = CACHE / "products.json", CACHE / "shops.json"
    api_ok = offline
    if not offline:
        try:
            products = fetch_products()
            shops = get_json(f"{API}/shops?active=true")
            if not isinstance(products, list) or len(products) < 100:
                raise ValueError(f"unerwartete Antwort ({type(products).__name__})")
            pf.write_text(json.dumps(products, ensure_ascii=False), encoding="utf-8")
            sf.write_text(json.dumps(shops, ensure_ascii=False), encoding="utf-8")
            log(f"API: {len(products)} Produkte, {len(shops)} Märkte geladen")
            api_ok = True
        except Exception as e:  # Cache weiterverwenden
            log(f"FEHLER: API nicht nutzbar ({e}) – nutze Cache")
    if not pf.exists() or not sf.exists():
        log("FEHLER: Keine Daten und kein Cache vorhanden – Abbruch.")
        sys.exit(1)  # Workflow soll rot werden statt still "erfolgreich" zu sein
    if not api_ok:
        log("WARNUNG: Daten stammen aus dem Cache, nicht aktuell von der API.")
    products = json.loads(pf.read_text(encoding="utf-8"))
    shops = json.loads(sf.read_text(encoding="utf-8"))
    products = [p for p in products if p.get("country") == "DE" and p.get("active")]
    shops = [s for s in shops if s.get("country") == "DE" and s.get("active")]
    return products, shops


# ---------------------------------------------------------------- 2. Bilder
def load_manifest() -> dict:
    return json.loads(MANIFEST.read_text(encoding="utf-8")) if MANIFEST.exists() else {}


def save_image(data: bytes, path: Path):
    from PIL import Image  # nur nötig, wenn Bilder geladen werden
    im = Image.open(io.BytesIO(data))
    im.load()
    if im.mode in ("RGBA", "LA", "P"):
        im = im.convert("RGBA")
        bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
        bg.alpha_composite(im)
        im = bg
    im = im.convert("RGB")
    im.thumbnail((260, 260))
    im.save(path, "WEBP", quality=72, method=6)


def download_images(products, max_images: int, delay: float):
    IMG_DIR.mkdir(exist_ok=True)
    manifest = load_manifest()
    todo = [p for p in products if p.get("has_image")
            and str(manifest.get(str(p["id"]))) != str(p.get("image_version"))]
    # zuerst komplett fehlende, dann veraltete Bilder
    todo.sort(key=lambda p: (IMG_DIR / f"{p['id']}.webp").exists())
    log(f"Bilder: {len(todo)} fehlen oder sind veraltet, lade höchstens {max_images}")
    ok = fails = 0
    for p in todo[:max_images]:
        url = f"{API}/products/{p['id']}/image?size=425&format=webp&v={p['image_version']}"
        try:
            save_image(http_get(url, timeout=25), IMG_DIR / f"{p['id']}.webp")
            manifest[str(p["id"])] = p["image_version"]
            ok += 1
            fails = 0
        except Exception as e:
            fails += 1
            log(f"  Bild {p['id']} fehlgeschlagen: {e}")
            if fails >= 5:
                log("  5 Fehler in Folge – Server blockt vermutlich, Abbruch")
                break
        time.sleep(delay)
    MANIFEST.write_text(json.dumps(manifest, indent=0, sort_keys=True), encoding="utf-8")
    log(f"Bilder: {ok} geladen")


def norm_name(s: str) -> str:
    s = s.lower()
    for a, b in (("ä", "a"), ("ö", "o"), ("ü", "u"), ("ß", "ss"), ("&", "und")):
        s = s.replace(a, b)
    return re.sub(r"[^a-z0-9]", "", s)


def reuse_images(products):
    """Gleiches Produkt (Name + Hersteller) in einem anderen Markt -> Bild übernehmen."""
    import shutil
    have = {}
    for p in products:
        f = IMG_DIR / f"{p['id']}.webp"
        if f.exists():
            have.setdefault((norm_name(p["name"]), (p.get("importeur") or "").lower()), f)
    n = 0
    for p in products:
        f = IMG_DIR / f"{p['id']}.webp"
        src = have.get((norm_name(p["name"]), (p.get("importeur") or "").lower()))
        if p.get("has_image") and not f.exists() and src:
            shutil.copyfile(src, f)
            n += 1
    log(f"Bilder: {n} von gleichen Produkten anderer Märkte übernommen")


MANUAL_SOURCES = ROOT / "tools" / "bild_quellen.json"   # Produkt-ID -> Bild-URL


def manual_images(products):
    """Bilder aus tools/bild_quellen.json und imageUrl-Angaben in tools/extras.json laden."""
    sources = {}
    if MANUAL_SOURCES.exists():
        sources = {k: v for k, v in json.loads(MANUAL_SOURCES.read_text(encoding="utf-8")).items()
                   if not k.startswith("_")}
    if EXTRAS.exists():
        for e in json.loads(EXTRAS.read_text(encoding="utf-8")):
            if e.get("imageUrl"):
                sources[str(e["id"])] = e["imageUrl"]
    ok = 0
    for pid, url in sources.items():
        target = IMG_DIR / f"{pid}.webp"
        if target.exists():
            continue
        try:
            save_image(http_get(url), target)
            ok += 1
        except Exception as e:
            log(f"  manuelles Bild {pid}: {e}")
        time.sleep(1)
    log(f"Bilder: {ok} aus manuellen Quellen geladen")


def extra_image_path(e: dict):
    """Bild für einen Prospekt-Eintrag: eigenes Bild oder das eines baugleichen Produkts."""
    for pid in (e.get("id"), e.get("imageFrom")):
        if pid is not None and (IMG_DIR / f"{pid}.webp").exists():
            return f"bilder/{pid}.webp"
    return None


# ---------------------------------------------------------------- 4. Daten erzeugen
def write_if_changed(path: Path, text: str) -> bool:
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return False
    path.write_text(text, encoding="utf-8", newline="\n")
    return True


def build_record(p, current_season: bool) -> dict:
    price, old = num(p.get("price")), num(p.get("old_price"))
    if current_season:
        new_price, old_price = price, (old if old is not None and old != price else None)
    else:  # Sortiment der Vorsaison: Preis ist ein alter Preis
        new_price, old_price = None, price
    r = {
        "id": p["id"],
        "name": p["name"].strip(),
        "category": CATEGORIES.get(p.get("category"), "Sonstiges"),
        "class": "F1" if str(p.get("klasse", "")).lower() == "cat 1" else "F2",
        "maker": (p.get("importeur") or "").strip().capitalize(),
        "price": new_price,
        "oldPrice": old_price,
        "currentSeason": current_season,
    }
    if p.get("schoten"):
        r["shots"] = p["schoten"]
    for src, dst in (("kaliber", "caliber"), ("brandduur", "duration")):
        v = str(p.get(src) or "").strip()
        if v and v not in ("0", "-"):
            r[dst] = v
    if p.get("is_new"):
        r["isNew"] = True
    if p.get("local"):
        r["regional"] = True
    app = num(p.get("app_price"))
    if current_season and app is not None and (new_price is None or app < new_price):
        r["deals"] = [{"price": app, "label": APP_LABELS.get(p.get("shop"), "App-Preis")}]
    if p.get("has_image"):
        r["imageVersion"] = p.get("image_version")
    if (IMG_DIR / f"{p['id']}.webp").exists():
        r["image"] = f"bilder/{p['id']}.webp"
    return r


def rule_matches(rule: dict, item: dict) -> bool:
    """Aktion aus tools/aktionen.json passt auf einen Artikel (Name genau, Kategorie, Namensteil)."""
    if "name" in rule and norm_name(rule["name"]) != norm_name(item["name"]):
        return False
    if "category" in rule and rule["category"] != item["category"]:
        return False
    if "nameContains" in rule and norm_name(rule["nameContains"]) not in norm_name(item["name"]):
        return False
    return any(k in rule for k in ("name", "category", "nameContains"))


def write_data(products, shops):
    season = season_start()
    DATA_DIR.mkdir(exist_ok=True)
    extras = json.loads(EXTRAS.read_text(encoding="utf-8")) if EXTRAS.exists() else []
    rules = [x for x in json.loads(AKTIONEN.read_text(encoding="utf-8"))
             if "store" in x] if AKTIONEN.exists() else []
    by_store: dict[str, list] = {}
    meta_stores = []
    for s in shops:
        key = shop_key(s["name"])
        current = int(s.get("year_start") or 0) >= season
        items = [build_record(p, current) for p in products if p.get("shop") == key]
        # Prospekt-Einträge ergänzen (nur wenn nicht schon vorhanden)
        names = {norm_name(i["name"].replace("Weco ", "")): i for i in items}
        for e in (x for x in extras if x["store"] == key):
            hit = names.get(norm_name(e["name"].replace("Weco ", "")))
            if hit:
                if hit["price"] is None and hit["currentSeason"]:
                    hit["price"] = e["price"]
                continue
            rec = {k: v for k, v in e.items() if k not in ("store", "imageFrom", "imageUrl")}
            rec |= {"currentSeason": True, "source": "Prospekt"}
            img = extra_image_path(e)
            if img:
                rec["image"] = img
            items.append(rec)
        if not items:
            continue
        for rule in (x for x in rules if x["store"] == key and "basket" not in x):
            hits = [i for i in items if rule_matches(rule, i)]
            if not hits:
                log(f"  Aktion ohne Treffer: {key} {rule.get('name') or rule.get('category')}")
            for i in hits:
                i.setdefault("deals", []).append({"price": rule["price"], "label": rule["label"]})
        items.sort(key=lambda r: r["name"].lower())
        by_store[key] = items
        meta_stores.append({
            "key": key,
            "name": DISPLAY_NAMES.get(key, s["name"]),
            "season": f"{s.get('year_start')}/{str(s.get('year_end'))[-2:]}",
            "currentSeason": current,
            "count": len(items),
        })
        basket = next((x for x in rules if x["store"] == key and "basket" in x), None)
        if basket:
            meta_stores[-1]["basket"] = {"label": basket["label"], "steps": basket["basket"]}

    # alte Marktdateien entfernen, die es nicht mehr gibt
    for f in DATA_DIR.glob("*.js"):
        if f.stem not in by_store and f.name != "maerkte.js":
            f.unlink()

    changed = False
    for key, items in by_store.items():
        body = json.dumps(items, ensure_ascii=False, indent=1)
        text = (f"// Automatisch erzeugt von tools/update.py – nicht von Hand bearbeiten.\n"
                f"(window.PYRO_DATA = window.PYRO_DATA || {{}})[{json.dumps(key)}] = {body};\n")
        changed |= write_if_changed(DATA_DIR / f"{key}.js", text)

    # Zeitstempel nur ändern, wenn sich wirklich etwas geändert hat (sonst täglicher Leer-Commit)
    meta_file = DATA_DIR / "maerkte.js"
    old_meta = {}
    if meta_file.exists():
        raw = meta_file.read_text(encoding="utf-8")
        old_meta = json.loads(raw[raw.index("=") + 1:].strip().rstrip(";"))
    if old_meta.get("stores") != meta_stores:
        changed = True
    meta = {
        "season": f"{season}/{str(season + 1)[-2:]}",
        "source": "https://discounterfeuerwerk.de/",
        "updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ") if changed or not old_meta
        else old_meta.get("updated"),
        "stores": meta_stores,
    }
    write_if_changed(meta_file,
                     "// Automatisch erzeugt von tools/update.py – nicht von Hand bearbeiten.\n"
                     f"window.PYRO_META = {json.dumps(meta, ensure_ascii=False, indent=1)};\n")
    log("Daten geändert" if changed else "Daten unverändert")
    total = sum(len(v) for v in by_store.values())
    with_img = sum(1 for v in by_store.values() for r in v if r.get("image"))
    log(f"Daten: {total} Produkte in {len(by_store)} Märkten, {with_img} mit Bild")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--offline", action="store_true", help="nur Cache verwenden, nichts herunterladen")
    ap.add_argument("--no-images", action="store_true", help="keine Bilder laden")
    ap.add_argument("--max-images", type=int, default=400)
    ap.add_argument("--delay", type=float, default=2.0, help="Pause zwischen Bild-Downloads (s)")
    args = ap.parse_args()

    products, shops = fetch(args.offline)
    if not args.offline and not args.no_images:
        download_images(products, args.max_images, args.delay)
        sys.path.insert(0, str(Path(__file__).parent))
        import hersteller_bilder
        hersteller_bilder.run(products, IMG_DIR, CACHE, log)
    if not args.offline:
        manual_images(products)
    reuse_images(products)
    write_data(products, shops)


if __name__ == "__main__":
    main()
