/* PyroCatalog – Anwendung */
"use strict";

(() => {
  const CFG = window.PYRO_CONFIG;
  const META = window.PYRO_META || { stores: [] };
  const $ = (id) => document.getElementById(id);
  const fmt = (v) => new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(v);

  /* ---------- Märkte: Metadaten + Regionen zusammenführen ---------- */
  const regionsByKey = Object.fromEntries(CFG.STORES.map((s) => [s.key, s.regions]));
  const order = CFG.STORES.map((s) => s.key);
  const STORES = META.stores
    .map((s) => ({ ...s, regions: regionsByKey[s.key] || CFG.ALL }))
    .sort((a, b) => (order.indexOf(a.key) + 1 || 999) - (order.indexOf(b.key) + 1 || 999));
  const storeByKey = Object.fromEntries(STORES.map((s) => [s.key, s]));

  /* ---------- Zustand ---------- */
  const SK = CFG.STORAGE_KEYS;
  const state = {
    store: "", q: "", cat: "", klasse: "", sort: "store", onlyConfirmed: false,
    region: localStorage.getItem(SK.region) || "",
    plz: localStorage.getItem(SK.plz) || "",
    shown: CFG.PAGE_SIZE
  };
  let products = [];               // alle geladenen Produkte (mit .store)
  let byId = new Map();
  const cart = new Map(JSON.parse(localStorage.getItem(SK.cart) || "[]"));

  const isUnclear = (p) => !p.currentSeason || p.price == null;
  const inRegion = (key) => !state.region || (storeByKey[key]?.regions || CFG.ALL).includes(state.region);

  /* ---------- Daten nachladen (eine Datei pro Markt) ---------- */
  const loading = new Map();
  function loadStore(key) {
    if (window.PYRO_DATA?.[key]) return Promise.resolve();
    if (!loading.has(key)) {
      loading.set(key, new Promise((resolve) => {
        const s = document.createElement("script");
        s.src = `daten/${key}.js`;
        s.onload = resolve;
        s.onerror = () => { console.warn("Daten fehlen:", key); resolve(); };
        document.head.appendChild(s);
      }));
    }
    return loading.get(key);
  }
  async function ensureData() {
    const keys = STORES.filter((s) => inRegion(s.key)).map((s) => s.key);
    // Märkte aus der Einkaufsliste immer laden, auch außerhalb der Region
    for (const id of cart.keys()) {
      const k = cartStoreOf(id);
      if (k && !keys.includes(k)) keys.push(k);
    }
    await Promise.all(keys.map(loadStore));
    products = Object.entries(window.PYRO_DATA || {})
      .flatMap(([store, list]) => list.map((p) => (p.store = store, p)));
    byId = new Map(products.map((p) => [p.id, p]));
    // Einträge der Einkaufsliste merken sich Markt und Preise, damit sie auch nach einem
    // Daten-Update (Artikel nicht mehr gelistet) erhalten bleiben
    for (const [id, item] of cart) if (byId.has(id)) snapshot(item, byId.get(id));
    saveCart();
  }
  function snapshot(item, p) {
    item.store = p.store;
    item.price = p.price ?? null;
    item.oldPrice = p.oldPrice ?? null;
    item.deals = p.deals ?? null;
    item.title = p.name;
  }
  /* Produkt zu einem Listeneintrag – notfalls aus dem gespeicherten Stand */
  function cartProduct(id, item) {
    const p = byId.get(id);
    if (p) return p;
    if (!item.store || !storeByKey[item.store]) return null;
    return {
      id, name: item.title || item.name, store: item.store, price: item.price ?? null,
      oldPrice: item.oldPrice ?? null, deals: item.deals ?? null, currentSeason: false, delisted: true
    };
  }
  const cartStoreOf = (id) => cart.get(id)?.store;

  /* ---------- Markt-Leiste ---------- */
  function renderStores() {
    const box = $("storeScroller");
    box.replaceChildren();
    if (state.store && !inRegion(state.store)) state.store = "";
    const visible = STORES.filter((s) => inRegion(s.key));
    const total = visible.reduce((n, s) => n + s.count, 0);
    for (const s of [{ key: "", name: "Alle Märkte", count: total }, ...visible]) {
      const active = state.store === s.key;
      const b = document.createElement("button");
      b.type = "button";
      b.className = "btn btn-sm " + (active ? "btn-primary" : "btn-outline-secondary");
      b.setAttribute("aria-pressed", String(active));
      b.append(s.name + " ");
      const c = document.createElement("span");
      c.className = "badge rounded-pill " + (active ? "text-bg-light" : "text-bg-secondary");
      c.textContent = s.count;
      b.appendChild(c);
      b.addEventListener("click", () => { state.store = s.key; state.shown = CFG.PAGE_SIZE; renderStores(); renderGrid(); });
      box.appendChild(b);
    }
  }

  /* ---------- Produkte ---------- */
  function filtered() {
    const q = state.q.trim().toLowerCase();
    const list = products.filter((p) =>
      inRegion(p.store) &&
      (!state.store || p.store === state.store) &&
      (!state.cat || p.category === state.cat) &&
      (!state.klasse || p.class === state.klasse) &&
      (!state.onlyConfirmed || !isUnclear(p)) &&
      (!q || p.name.toLowerCase().includes(q) || (p.maker || "").toLowerCase().includes(q) ||
        storeByKey[p.store].name.toLowerCase().includes(q))
    );
    const pr = (p) => listPrice(p)?.value ?? null;
    const sorters = {
      store: (a, b) => order.indexOf(a.store) - order.indexOf(b.store) || a.name.localeCompare(b.name, "de"),
      name: (a, b) => a.name.localeCompare(b.name, "de"),
      priceAsc: (a, b) => (pr(a) ?? 1e9) - (pr(b) ?? 1e9),
      priceDesc: (a, b) => (pr(b) ?? -1) - (pr(a) ?? -1),
      shots: (a, b) => (b.shots || 0) - (a.shots || 0)
    };
    return list.sort(sorters[state.sort]);
  }

  function badge(cls, html, title) {
    const b = document.createElement("span");
    b.className = "badge " + cls;
    b.innerHTML = html;
    if (title) b.title = title;
    return b;
  }

  function imageEl(p) {
    const wrap = document.createElement("div");
    wrap.className = "img-wrap";
    const showIcon = () => {
      wrap.classList.add("no-img");
      wrap.querySelector("img")?.remove();
      const f = document.createElement("span");
      f.className = "fallback";
      f.textContent = CFG.CATEGORY_ICONS[p.category] || "🎆";
      wrap.prepend(f);
    };
    const remote = p.imageVersion ? CFG.IMAGE_FALLBACK_URL(p.id, p.imageVersion) : "";
    const src = p.image || remote;
    if (!src) { showIcon(); return wrap; }
    const img = document.createElement("img");
    img.loading = "lazy";
    img.alt = p.name;
    img.src = src;
    img.addEventListener("error", () => {
      if (remote && img.src !== remote) img.src = remote; else showIcon();
    });
    wrap.appendChild(img);
    return wrap;
  }

  function priceBlock(p) {
    const box = document.createElement("div");
    const now = document.createElement("div");
    now.className = "price-now" + (p.price == null ? " price-open" : "");
    now.textContent = p.price != null ? fmt(p.price) : "Preis folgt";
    box.appendChild(now);
    const lp = listPrice(p);
    if (lp?.label) {
      const deal = document.createElement("div");
      deal.className = "price-deal";
      deal.innerHTML = '<i class="bi bi-tag-fill"></i> ';
      deal.append(fmt(lp.value) + " " + lp.label);
      box.appendChild(deal);
    }
    if (p.oldPrice != null) {
      const old = document.createElement("div");
      old.className = "price-old";
      old.textContent = fmt(p.oldPrice) + " (alt)";
      box.appendChild(old);
    }
    return box;
  }

  function card(p) {
    const col = document.createElement("div");
    col.className = "col";
    const c = document.createElement("article");
    c.className = "card h-100 product-card" + (isUnclear(p) ? " unclear" : "");

    const img = imageEl(p);
    const tops = document.createElement("div");
    tops.className = "badges-top";
    if (isUnclear(p)) tops.appendChild(badge("b-unclear", '<i class="bi bi-question-circle"></i> Unklar',
      !p.currentSeason ? "Nur im Vorjahres-Sortiment gelistet – für die aktuelle Saison noch nicht bestätigt" : "Preis noch offen"));
    if (p.regional) tops.appendChild(badge("b-regional", '<i class="bi bi-pin-map"></i> Regional', "Nur in manchen Filialen/Regionen erhältlich"));
    if (p.isNew) tops.appendChild(badge("b-new", "Neu"));
    if (p.class === "F1") tops.appendChild(badge("b-f1", "F1"));
    img.appendChild(tops);

    const body = document.createElement("div");
    body.className = "card-body d-flex flex-column p-2 p-sm-3";
    const meta = document.createElement("div");
    meta.className = "small fw-semibold store-meta";
    meta.textContent = storeByKey[p.store].name + " · " + p.category;
    const t = document.createElement("h3");
    t.className = "card-title fw-bold mt-1 mb-1";
    t.textContent = p.name;
    const specs = document.createElement("div");
    specs.className = "specs mb-2";
    specs.textContent = [p.maker, p.shots && p.shots + " Schuss", p.caliber && p.caliber + " mm",
      p.duration && p.duration + " s"].filter(Boolean).join(" · ");

    const bottom = document.createElement("div");
    bottom.className = "mt-auto";
    const row = document.createElement("div");
    row.className = "d-flex justify-content-between align-items-end gap-2 mb-2";
    const qty = document.createElement("input");
    qty.type = "number";
    qty.min = "1";
    qty.value = "1";
    qty.className = "form-control form-control-sm qty-input";
    qty.setAttribute("aria-label", "Anzahl für " + p.name);
    row.append(priceBlock(p), qty);
    const add = document.createElement("button");
    add.type = "button";
    add.className = "btn btn-outline-primary btn-sm w-100";
    add.innerHTML = '<i class="bi bi-plus-lg"></i> Auf die Liste';
    add.addEventListener("click", () => addToCart(p.id, Number(qty.value)));
    bottom.append(row, add);

    body.append(meta, t, specs, bottom);
    c.append(img, body);
    col.appendChild(c);
    return col;
  }

  function renderGrid() {
    const list = filtered();
    const grid = $("grid");
    grid.replaceChildren();
    if (!list.length) {
      const e = document.createElement("div");
      e.className = "col-12";
      e.innerHTML = '<div class="alert note mb-0">Keine Produkte gefunden. Filter oder Standort anpassen.</div>';
      grid.appendChild(e);
    }
    list.slice(0, state.shown).forEach((p) => grid.appendChild(card(p)));
    const unclear = list.filter(isUnclear).length;
    $("resultInfo").textContent = `${list.length} Produkte · ${list.length - unclear} bestätigt · ${unclear} unklar`;
    const more = $("moreBtn");
    more.classList.toggle("d-none", state.shown >= list.length);
    more.textContent = `Mehr anzeigen (${list.length - state.shown} weitere)`;
  }

  /* ---------- Standort ---------- */
  function renderRegion() {
    $("regionLabel").textContent = state.region
      ? (state.plz ? state.plz + " · " : "") + CFG.STATES[state.region]
      : "Standort wählen";
    const hint = $("regionHint");
    if (!state.region) { hint.classList.add("d-none"); return; }
    const hidden = STORES.filter((s) => !inRegion(s.key)).map((s) => s.name);
    hint.classList.remove("d-none");
    hint.textContent = `Region ${CFG.STATES[state.region]}: ` +
      (hidden.length ? `ausgeblendet, weil dort nicht vertreten: ${hidden.join(", ")}. ` : "alle Märkte vertreten. ") +
      "Artikel mit „Regional“ gibt es nicht in jeder Filiale.";
  }

  function initRegionDialog() {
    const sel = $("stateSelect");
    for (const [k, v] of Object.entries(CFG.STATES)) sel.add(new Option(v, k));
    sel.value = state.region;
    $("plzInput").value = state.plz;
    const defaultHint = "Bundesland wird aus der PLZ ermittelt.";
    $("plzInput").addEventListener("input", (e) => {
      const v = e.target.value.replace(/\D/g, "").slice(0, 5);
      e.target.value = v;
      const st = v.length >= 2 ? CFG.PLZ[v.slice(0, 2)] : "";
      if (st) { sel.value = st; $("plzHint").textContent = "Erkannt: " + CFG.STATES[st]; }
      else $("plzHint").textContent = v.length >= 2 ? "PLZ-Bereich unbekannt – bitte Bundesland wählen." : defaultHint;
    });
    $("regionSave").addEventListener("click", async () => {
      state.region = sel.value;
      state.plz = state.region ? $("plzInput").value : "";
      localStorage.setItem(SK.region, state.region);
      localStorage.setItem(SK.plz, state.plz);
      state.shown = CFG.PAGE_SIZE;
      await ensureData();
      renderRegion(); renderStores(); renderGrid();
    });
    $("regionReset").addEventListener("click", () => {
      sel.value = "";
      $("plzInput").value = "";
      $("plzHint").textContent = defaultHint;
    });
  }

  /* ---------- Einkaufsliste ---------- */
  let toast;
  const saveCart = () => localStorage.setItem(SK.cart, JSON.stringify([...cart]));

  function addToCart(id, q) {
    if (!Number.isInteger(q) || q < 1) { alert("Bitte gib eine gültige Anzahl ein."); return; }
    const p = byId.get(id);
    if (!p) return;
    const cur = cart.get(id);
    const item = { ...cur, q: (cur?.q || 0) + q, name: cur?.name || p.name };
    snapshot(item, p);
    cart.set(id, item);
    saveCart(); renderCart();
    $("toastText").textContent = `${q} × ${p.name} hinzugefügt`;
    toast.show();
  }

  function cartGroups() {
    const g = new Map();
    for (const [id, item] of cart) {
      const p = cartProduct(id, item);
      if (!p) continue;
      if (!g.has(p.store)) g.set(p.store, []);
      g.get(p.store).push([id, item, p]);
    }
    return STORES.filter((s) => g.has(s.key)).map((s) => [s, g.get(s.key)]);
  }

  /* Niedrigster möglicher Preis: aktueller Preis oder günstigerer Prospekt-/App-/Kartenpreis
     (mit Label), sonst der alte Preis (als „alt“ markiert) */
  function listPrice(p) {
    let lp = p.price != null ? { value: p.price, old: false, label: "" } : null;
    for (const d of p.deals || []) {
      if (!lp || d.price < lp.value) lp = { value: d.price, old: false, label: d.label };
    }
    if (!lp && p.oldPrice != null) lp = { value: p.oldPrice, old: true, label: "" };
    return lp;
  }
  const priceText = (lp, factor = 1) => lp ? fmt(lp.value * factor) + (lp.old ? " (alt)" : "") : "Preis folgt";

  /* Summe je Markt, abzüglich Rabatt auf den Einkauf (z. B. Lidl Plus: ab 50 € 5 %) */
  function sumOf(store, entries) {
    let gross = 0, open = 0, oldCount = 0, dealCount = 0;
    for (const [, it, p] of entries) {
      const lp = listPrice(p);
      if (!lp) { open++; continue; }
      gross += lp.value * it.q;
      if (lp.old) oldCount++;
      if (lp.label) dealCount++;
    }
    let discount = 0, discountText = "";
    const step = (store.basket?.steps || []).filter(([min]) => gross >= min).sort((a, b) => b[1] - a[1])[0];
    if (step) {
      discount = Math.round(gross * step[1]) / 100;
      discountText = `abzgl. ${step[1]} % ${store.basket.label} (ab ${fmt(step[0])})`;
    }
    return { total: gross - discount, gross, discount, discountText, open, oldCount, dealCount };
  }
  const sumText = (s) => fmt(s.total) + (s.oldCount ? " (inkl. alter Preise)" : "");
  const addSums = (list) => list.reduce((x, s) => ({
    total: x.total + s.total, open: x.open + s.open, oldCount: x.oldCount + s.oldCount, dealCount: x.dealCount + s.dealCount
  }), { total: 0, open: 0, oldCount: 0, dealCount: 0 });
  /* Hinweis zu einem Basket-Rabatt, der noch nicht erreicht ist */
  function basketHint(store, s) {
    const next = (store.basket?.steps || []).filter(([min]) => s.gross < min).sort((a, b) => a[0] - b[0])[0];
    return next ? `${store.basket.label}: ab ${fmt(next[0])} ${next[1]} % Rabatt` : "";
  }

  function renderCart() {
    const body = $("cartBody");
    body.replaceChildren();
    let count = 0, total = 0, open = 0, oldCount = 0;
    if (!cart.size) body.innerHTML = '<p class="text-body-secondary">Deine Einkaufsliste ist leer.</p>';

    for (const [store, entries] of cartGroups()) {
      const h = document.createElement("h3");
      h.className = "h6 cart-store pb-1 mt-3";
      h.textContent = store.name;
      const ul = document.createElement("ul");
      ul.className = "list-group list-group-flush mb-1";
      for (const [id, it, p] of entries) {
        count += it.q;
        const li = document.createElement("li");
        li.className = "list-group-item px-0 cart-row bg-transparent";
        const top = document.createElement("div");
        top.className = "d-flex justify-content-between gap-2";
        const info = document.createElement("div");
        const strong = document.createElement("strong");
        strong.textContent = `${it.q} × ${it.name}`;
        const small = document.createElement("div");
        small.className = "small text-body-secondary";
        const lp = listPrice(p);
        small.textContent = lp
          ? priceText(lp) + " / Stück" +
            (lp.label && p.price != null ? ` · regulär ${fmt(p.price)}`
              : !lp.old && p.oldPrice != null ? ` · vorher ${fmt(p.oldPrice)}` : "")
          : "Preis folgt";
        if (lp?.old) small.classList.add("price-old-used");
        info.append(strong, small);
        if (lp?.label) {
          const d = document.createElement("div");
          d.className = "price-deal small";
          d.innerHTML = '<i class="bi bi-tag-fill"></i> ';
          d.append(lp.label);
          info.appendChild(d);
        }
        if (p.delisted) info.appendChild(badge("b-unclear mt-1", '<i class="bi bi-archive"></i> Nicht mehr gelistet', "Der Artikel ist im aktuellen Katalog nicht mehr enthalten – gespeicherter Stand"));
        else if (isUnclear(p)) info.appendChild(badge("b-unclear mt-1", '<i class="bi bi-question-circle"></i> Unklar'));
        if (p.regional) info.appendChild(badge("b-regional mt-1 ms-1", '<i class="bi bi-pin-map"></i> Regional'));
        const rm = document.createElement("button");
        rm.className = "btn btn-sm btn-outline-danger align-self-start";
        rm.innerHTML = '<i class="bi bi-x-lg"></i>';
        rm.title = "Entfernen";
        rm.setAttribute("aria-label", "Entfernen");
        rm.addEventListener("click", () => { cart.delete(id); saveCart(); renderCart(); });
        top.append(info, rm);

        const edit = document.createElement("div");
        edit.className = "d-flex gap-2 mt-2";
        const ni = document.createElement("input");
        ni.className = "form-control form-control-sm";
        ni.value = it.name;
        ni.setAttribute("aria-label", "Name");
        ni.addEventListener("change", () => { it.name = ni.value.trim() || p.name; saveCart(); renderCart(); });
        const qi = document.createElement("input");
        qi.type = "number";
        qi.min = "1";
        qi.value = it.q;
        qi.className = "form-control form-control-sm qty";
        qi.setAttribute("aria-label", "Anzahl");
        qi.addEventListener("change", () => {
          const q = Number(qi.value);
          if (Number.isInteger(q) && q >= 1) it.q = q;
          saveCart(); renderCart();
        });
        edit.append(ni, qi);
        li.append(top, edit);
        ul.appendChild(li);
      }
      const s = sumOf(store, entries);
      total += s.total; open += s.open; oldCount += s.oldCount;
      const line = (left, right, cls) => {
        const d = document.createElement("div");
        d.className = "d-flex justify-content-between small " + (cls || "");
        const l = document.createElement("span"); l.textContent = left;
        const r = document.createElement("span"); r.textContent = right;
        d.append(l, r);
        return d;
      };
      body.append(h, ul);
      if (s.discount) body.append(line(s.discountText, "−" + fmt(s.discount), "price-deal"));
      body.append(line("Summe " + store.name, sumText(s), "fw-semibold"));
      const hint = basketHint(store, s);
      if (hint) body.append(line(hint, "", "text-body-secondary"));
    }
    $("cartCount").textContent = count;
    $("cartTotal").textContent = fmt(total);
    $("cartNote").textContent = [
      oldCount && `${oldCount} Artikel mit altem Preis (alt) eingerechnet.`,
      open && `${open} Artikel ganz ohne Preis nicht enthalten.`
    ].filter(Boolean).join(" ");
  }

  /* ---------- Drucken ---------- */
  function buildPrint() {
    const a = $("printArea");
    a.replaceChildren();
    const h = document.createElement("h1");
    h.textContent = "Einkaufsliste – PyroCatalog";
    const d = document.createElement("p");
    d.textContent = new Date().toLocaleDateString("de-DE") + (state.region ? " · " + CFG.STATES[state.region] : "");
    a.append(h, d);
    for (const [store, entries] of cartGroups()) {
      const h2 = document.createElement("h2");
      h2.textContent = store.name;
      const t = document.createElement("table");
      t.innerHTML = '<thead><tr><th>Artikel</th><th class="r">Menge</th><th class="r">Einzelpreis</th><th class="r">Preis</th></tr></thead>';
      const tb = t.createTBody();
      for (const [, it, p] of entries) {
        const r = tb.insertRow();
        const c1 = r.insertCell();
        c1.textContent = it.name;
        const lp = listPrice(p);
        const flags = [lp?.label && "★ " + lp.label + (p.price != null ? ` (regulär ${fmt(p.price)})` : ""),
          isUnclear(p) && "unklar", p.regional && "nur regional"].filter(Boolean);
        if (flags.length) { const s = document.createElement("small"); s.textContent = flags.join(" · "); c1.appendChild(s); }
        const c2 = r.insertCell(); c2.className = "r"; c2.textContent = it.q + " ×";
        const c3 = r.insertCell(); c3.className = "r"; c3.textContent = priceText(lp) + (lp?.label ? " ★" : "");
        const c4 = r.insertCell(); c4.className = "r"; c4.textContent = lp ? priceText(lp, it.q) : "–";
      }
      const s = sumOf(store, entries);
      a.append(h2, t);
      if (s.discount) {
        const dsc = document.createElement("p");
        dsc.className = "pnote";
        dsc.textContent = `★ ${s.discountText}: −${fmt(s.discount)}`;
        a.appendChild(dsc);
      }
      const tot = document.createElement("p");
      tot.className = "ptotal";
      tot.textContent = `Summe ${store.name}: ${sumText(s)}`;
      a.appendChild(tot);
    }
    const all = addSums(cartGroups().map(([store, e]) => sumOf(store, e)));
    const g = document.createElement("p");
    g.className = "ptotal pgrand";
    g.textContent = `Gesamt: ${sumText(all)}`;
    a.appendChild(g);
    const anyDiscount = cartGroups().some(([store, e]) => sumOf(store, e).discount);
    const notes = [
      (all.dealCount || anyDiscount) && "★ = niedrigster möglicher Preis: gilt nur mit App/Karte bzw. laut Prospekt (siehe Hinweis am Artikel).",
      all.oldCount && "(alt) = Preis aus dem Vorjahr, der aktuelle Preis ist noch nicht bekannt.",
      all.open && "Artikel ganz ohne Preis sind nicht enthalten."
    ].filter(Boolean);
    for (const t of notes) {
      const n = document.createElement("p");
      n.className = "pnote";
      n.textContent = t;
      a.appendChild(n);
    }
  }

  /* ---------- Himmel im Kopfbereich ---------- */
  function drawSky() {
    const svg = $("sky"), NS = "http://www.w3.org/2000/svg";
    svg.setAttribute("viewBox", "0 0 1000 260");
    svg.setAttribute("preserveAspectRatio", "xMaxYMid slice");
    const el = (n, attrs) => { const e = document.createElementNS(NS, n); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
    const bursts = [
      { x: 790, y: 95, r: 78, rays: 22, c: "#df6f59" },
      { x: 925, y: 178, r: 50, rays: 16, c: "#cd6f98" },
      { x: 655, y: 185, r: 38, rays: 14, c: "#a58bd7" },
      { x: 560, y: 70, r: 22, rays: 10, c: "#ea8571" }
    ];
    for (const b of bursts) {
      const g = el("g", { class: "burst", opacity: ".55" });
      for (let i = 0; i < b.rays; i++) {
        const a = i / b.rays * Math.PI * 2, r1 = b.r * .28, r2 = b.r * (.82 + ((i * 37) % 10) / 50);
        g.appendChild(el("line", { x1: b.x + Math.cos(a) * r1, y1: b.y + Math.sin(a) * r1, x2: b.x + Math.cos(a) * r2, y2: b.y + Math.sin(a) * r2, stroke: b.c, "stroke-width": 1.6, "stroke-opacity": .75 }));
        g.appendChild(el("circle", { cx: b.x + Math.cos(a) * (r2 + 5), cy: b.y + Math.sin(a) * (r2 + 5), r: 1.6, fill: b.c }));
      }
      g.appendChild(el("circle", { cx: b.x, cy: b.y, r: 3, fill: "#f3d9cf", "fill-opacity": .8 }));
      svg.appendChild(g);
      svg.appendChild(el("path", { d: `M${b.x} ${b.y + b.r * .35} Q ${b.x - 8} ${(b.y + 260) / 2} ${b.x + 4} 270`, stroke: b.c, "stroke-opacity": .18, "stroke-width": 1.4, fill: "none" }));
    }
    for (let i = 0; i < 26; i++) {
      svg.appendChild(el("circle", { cx: 420 + ((i * 173) % 580), cy: 12 + ((i * 97) % 236), r: i % 4 ? 0.9 : 1.4, fill: "#fff", class: "twinkle", opacity: ".4" }));
    }
  }

  /* ---------- Start ---------- */
  function bindFilters() {
    const reset = () => { state.shown = CFG.PAGE_SIZE; renderGrid(); };
    let qTimer;
    $("searchInput").addEventListener("input", (e) => {
      clearTimeout(qTimer);
      qTimer = setTimeout(() => { state.q = e.target.value; reset(); }, 150);
    });
    $("catSelect").addEventListener("change", (e) => { state.cat = e.target.value; reset(); });
    $("classSelect").addEventListener("change", (e) => { state.klasse = e.target.value; reset(); });
    $("sortSelect").addEventListener("change", (e) => { state.sort = e.target.value; renderGrid(); });
    $("onlyConfirmed").addEventListener("change", (e) => { state.onlyConfirmed = e.target.checked; reset(); });
    $("moreBtn").addEventListener("click", () => { state.shown += CFG.PAGE_SIZE; renderGrid(); });
    for (const [c, icon] of Object.entries(CFG.CATEGORY_ICONS)) $("catSelect").add(new Option(`${icon} ${c}`, c));

    $("clearBtn").addEventListener("click", () => {
      if (cart.size && confirm("Einkaufsliste wirklich leeren?")) { cart.clear(); saveCart(); renderCart(); }
    });
    $("printBtn").addEventListener("click", () => {
      if (!cart.size) { alert("Deine Einkaufsliste ist leer."); return; }
      buildPrint();
      bootstrap.Offcanvas.getInstance($("cartCanvas"))?.hide();
      setTimeout(() => window.print(), 300);
    });
  }

  /* Liste dauerhaft halten: Browser bitten, die Daten nicht automatisch zu löschen,
     und Änderungen aus anderen Tabs übernehmen */
  function keepCartPersistent() {
    navigator.storage?.persist?.().catch(() => {});
    window.addEventListener("storage", async (e) => {
      if (e.key !== SK.cart) return;
      cart.clear();
      for (const [k, v] of JSON.parse(e.newValue || "[]")) cart.set(k, v);
      await ensureData();
      renderCart();
    });
  }

  async function init() {
    toast = new bootstrap.Toast($("toast"), { delay: 1800 });
    keepCartPersistent();
    if (META.updated) {
      $("dataStand").textContent = new Date(META.updated).toLocaleString("de-DE", { dateStyle: "medium", timeStyle: "short" });
    }
    drawSky();
    initRegionDialog();
    bindFilters();
    renderRegion();
    renderStores();
    $("resultInfo").textContent = "Lade Produkte …";
    await ensureData();
    renderGrid();
    renderCart();
    if (!state.region) bootstrap.Modal.getOrCreateInstance($("regionModal")).show();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
