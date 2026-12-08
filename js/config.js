/* PyroCatalog – Konfiguration (von Hand gepflegt) */
"use strict";

window.PYRO_CONFIG = (() => {
  const ALL = ["BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV", "NI", "NW", "RP", "SL", "SN", "ST", "SH", "TH"];

  const STATES = {
    BW: "Baden-Württemberg", BY: "Bayern", BE: "Berlin", BB: "Brandenburg", HB: "Bremen", HH: "Hamburg",
    HE: "Hessen", MV: "Mecklenburg-Vorpommern", NI: "Niedersachsen", NW: "Nordrhein-Westfalen",
    RP: "Rheinland-Pfalz", SL: "Saarland", SN: "Sachsen", ST: "Sachsen-Anhalt", SH: "Schleswig-Holstein", TH: "Thüringen"
  };

  /* Reihenfolge der Märkte in der Leiste und Bundesländer, in denen es Filialen gibt (Näherung).
     Märkte, die hier fehlen, werden hinten angehängt und überall angezeigt. */
  const STORES = [
    { key: "aldi-sud", regions: ["NW", "HE", "RP", "SL", "BW", "BY"] },
    { key: "aldi-nord", regions: ["SH", "HH", "HB", "NI", "MV", "BB", "BE", "ST", "SN", "TH", "NW", "HE"] },
    { key: "lidl", regions: ALL },
    { key: "kaufland", regions: ALL },
    { key: "rewe", regions: ALL },
    { key: "edeka", regions: ALL },
    { key: "penny", regions: ALL },
    { key: "netto", regions: ALL },
    { key: "norma", regions: ALL },
    { key: "famila", regions: ["SH", "HH", "HB", "NI", "MV", "BB", "ST"] },
    { key: "action", regions: ALL },
    { key: "muller", regions: ALL },
    { key: "thomas-philipps", regions: ALL },
    { key: "sonder-preis", regions: ALL },
    { key: "repo", regions: ALL },
    { key: "centershop", regions: ["NW", "RP", "SL", "HE"] },
    { key: "posten-boerse", regions: ["NI", "HB", "HH", "SH", "NW", "ST"] },
    { key: "jawoll", regions: ["NI", "HB", "HH", "SH", "MV", "BB", "BE", "ST", "SN", "TH", "NW"] },
    { key: "wreesmann", regions: ["NI", "SH", "MV", "BB", "BE", "ST", "SN", "TH"] },
    { key: "zimmermann", regions: ["NI", "HB", "HH", "SH", "NW", "HE", "ST", "TH", "SN", "BB", "MV"] },
    { key: "handelshof", regions: ["NW", "RP", "SL", "HE", "NI"] },
    { key: "globus-baumarkt", regions: ["SL", "RP", "HE", "BY", "BW", "NW", "TH", "SN", "ST", "BB"] },
    { key: "hagebau", regions: ALL }
  ];

  /* PLZ-Leitregion (erste zwei Ziffern) → Bundesland (Näherung) */
  const PLZ = {
    "01": "SN", "02": "SN", "03": "BB", "04": "SN", "06": "ST", "07": "TH", "08": "SN", "09": "SN",
    "10": "BE", "12": "BE", "13": "BE", "14": "BB", "15": "BB", "16": "BB", "17": "MV", "18": "MV", "19": "MV",
    "20": "HH", "21": "NI", "22": "HH", "23": "SH", "24": "SH", "25": "SH", "26": "NI", "27": "NI", "28": "HB", "29": "NI",
    "30": "NI", "31": "NI", "32": "NW", "33": "NW", "34": "HE", "35": "HE", "36": "HE", "37": "NI", "38": "NI", "39": "ST",
    "40": "NW", "41": "NW", "42": "NW", "44": "NW", "45": "NW", "46": "NW", "47": "NW", "48": "NW", "49": "NI",
    "50": "NW", "51": "NW", "52": "NW", "53": "NW", "54": "RP", "55": "RP", "56": "RP", "57": "NW", "58": "NW", "59": "NW",
    "60": "HE", "61": "HE", "63": "HE", "64": "HE", "65": "HE", "66": "SL", "67": "RP", "68": "BW", "69": "BW",
    "70": "BW", "71": "BW", "72": "BW", "73": "BW", "74": "BW", "75": "BW", "76": "BW", "77": "BW", "78": "BW", "79": "BW",
    "80": "BY", "81": "BY", "82": "BY", "83": "BY", "84": "BY", "85": "BY", "86": "BY", "87": "BY", "88": "BW", "89": "BY",
    "90": "BY", "91": "BY", "92": "BY", "93": "BY", "94": "BY", "95": "BY", "96": "BY", "97": "BY", "98": "TH", "99": "TH"
  };

  const CATEGORY_ICONS = {
    "Batterie": "🎆", "Verbund": "🎇", "Raketen": "🚀", "Fontäne": "🌋",
    "Sortiment": "🎁", "Knallkörper": "💥", "Bombenrohr": "🧨", "Sonstiges": "✨"
  };

  return Object.freeze({
    ALL, STATES, STORES, PLZ, CATEGORY_ICONS,
    PAGE_SIZE: 40,
    IMAGE_FALLBACK_URL: (id, version) =>
      `https://discounterfeuerwerk.de/api/products/${id}/image?size=425&format=webp&v=${version}`,
    STORAGE_KEYS: { region: "pyro.region", plz: "pyro.plz", cart: "pyro.cart" }
  });
})();
