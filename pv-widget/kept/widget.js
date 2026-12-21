// PV-Installation im Keller (ohne Dach): was offen ist, was erledigt ist. Eine Liste je Kunde, bleibt gespeichert.
const ITEMS = [
  { id: "foto1", name: "Fotos vorher", todo: "Bestand" },
  { id: "zaehler", name: "Zählerschrank", todo: "Umbau nach EVU" },
  { id: "apz", name: "APZ-Feld", todo: "setzen" },
  { id: "versorgung", name: "Versorgung", todo: "für APZ" },
  { id: "sls", name: "SLS", todo: "setzen" },
  { id: "ls3", name: "LS 3-polig", todo: "Wechselrichter" },
  { id: "spdac", name: "Überspannung", todo: "AC-seitig" },
  { id: "fi", name: "FI-Schalter", todo: "nur Wallbox" },
  { id: "p14a", name: "§14a", todo: "Steuerleitungen" },
  { id: "kabel", name: "Verkabelung", todo: "eHZ und APZ" },
  { id: "dcweg", name: "Kabelweg DC", todo: "vom Dach" },
  { id: "spddc", name: "Überspannung", todo: "DC-seitig" },
  { id: "ibn", name: "Inbetriebnahme", todo: "Protokoll" },
  { id: "foto2", name: "Fotos nachher", todo: "Ergebnis" },
  { id: "doku", name: "Dokumentation", todo: "ablegen" },
];
const N = ITEMS.length;
const MAXL = 9;   // Kundennamen kommen aus data.json ("names": {"2": "Name"}), sonst "Kunde 2"

// Soft UI: sanftes Hellgrau (dunkel: Anthrazit), weiche erhabene Flächen, ein ruhiges Blau-Violett für Erledigtes.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
// Je mehr abgehakt ist, desto heller: 5 Stufen von Nacht bis Tag, ohne graue Mitte.
const LEVELS = [
  { g: "#141821", c: "#1F2430", b: "#2C3343" }, { g: "#20263A", c: "#2B3248", b: "#3A4360" },
  { g: "#C9D0DE", c: "#DCE1EA", b: "#EEF1F6" }, { g: "#DDE2EB", c: "#EDF0F5", b: "#FFFFFF" }, { g: "#F2F4F8", c: "#FFFFFF", b: "#FFFFFF" }];
let INK, GRAY, MUTED, NEON, ON_ACCENT, EMPTY, GLASS, ROOT;
const paint = done => { const k = done >= N ? 4 : Math.min(3, Math.floor(done / N * 4)), L = LEVELS[k], light = k >= 2;
  INK = light ? "#2B3140" : "#F1F3F7"; GRAY = INK + "B3"; MUTED = INK + (light ? "9E" : "8C"); EMPTY = INK + "1F";
  NEON = light ? "#4F5BD5" : "#8C96FF"; ON_ACCENT = light ? "#FFFFFF" : "#141821";
  GLASS = { background: L.c, border: { color: L.b, width: 1 }, cornerRadius: "concentric" };
  BG = { linear: [L.g, L.g] };
  ROOT = { padding: 4, ...FULL, align: "leading", spacing: 0 }; };
let BG;
// Auf dem Glas-Home-Bildschirm: eine weiße Schicht, die mit jedem Haken dichter wird (klar -> milchig).
const veiled = (ctx, inner) => ZStack({ containerBackground: BG, tint: NEON, color: INK, design: "rounded", lineGap: 3, fullBleed: true, padding: 0, ...FULL },
  Rectangle({ fill: "#FFFFFF", opacity: 0.3 * gotOf(ctx).length / N, ...FULL }),
  ZStack({ padding: 16, ...FULL }, inner));
paint(0);
const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: INK, lineLimit: 1, ...o });
const second = (s, font = 15, o = {}) => t(s, font, "regular", { color: GRAY, ...o });
const LEFT = { maxWidth: "infinity", frameAlign: "leading" };

const listsOf = ctx => (ctx.state.lists ?? [{ done: ctx.state.done ?? [] }]).map((l, k) => ({ id: l.id ?? k + 1, done: [...l.done] }));
const curOf = ctx => Math.max(0, Math.min(ctx.state.cur ?? 0, listsOf(ctx).length - 1));
const nameOf = ctx => { const id = listsOf(ctx)[curOf(ctx)].id, n = (ctx.state.names ?? {})[id]; return typeof n === "string" && n.trim() ? n.trim() : "Kunde " + id; };
const gotOf = ctx => listsOf(ctx)[curOf(ctx)].done.filter(id => ITEMS.some(i => i.id === id));
const setGot = (ctx, g) => { const k = curOf(ctx), l = listsOf(ctx); l[k].done = g; ctx.state.lists = l; ctx.state.cur = k; };
const valueOf = left => (left ? left + " offen" : "Fertig");

widget = {
  layout: 2,
  initialState: { done: [], lists: null, cur: 0, names: {} },   // done: die erste Liste von früher
  refreshMinutes: 60,
  async load(ctx) { const d = storage.get("data", null); ctx.state.names = d && typeof d.names === "object" && d.names ? d.names : {}; },
  leftOut: { small: ["add", "next"], medium: ["undo"], large: ["undo"], extraLarge: ["undo"] },
  actions: {
    toggle(ctx, a) { const g = gotOf(ctx); setGot(ctx, g.includes(a.id) ? g.filter(x => x !== a.id) : [...g, a.id]); },
    undo(ctx) { setGot(ctx, gotOf(ctx).slice(0, -1)); },
    // Fertig: mit mehreren Kunden fliegt dieser raus, sonst fängt die Liste neu an.
    reset(ctx) { const l = listsOf(ctx), k = curOf(ctx); if (l.length < 2) return setGot(ctx, []); l.splice(k, 1); ctx.state.lists = l; ctx.state.cur = Math.min(k, l.length - 1); },
    add(ctx) { const l = listsOf(ctx); if (l.length >= MAXL) return; const id = Math.max(ctx.state.nextId ?? 0, ...l.map(x => x.id + 1)); ctx.state.lists = [...l, { id, done: [] }]; ctx.state.nextId = id + 1; ctx.state.cur = l.length; },
    next(ctx) { const n = listsOf(ctx).length; ctx.state.lists = listsOf(ctx); ctx.state.cur = (curOf(ctx) + 1) % n; },
  },
  render(ctx) { paint(gotOf(ctx).length); return veiled(ctx, widget.draw(ctx)); },
  draw(ctx) {
    const f = ctx.family, H = ctx.height, got = gotOf(ctx), open = ITEMS.filter(i => !got.includes(i.id)), left = open.length;
    const many = listsOf(ctx).length > 1, name = nameOf(ctx);
    // Leuchtfelder: eins je Schritt, Neon = erledigt.
    const wall = (fw, fh, cols) => { const rows = []; for (let r = 0; r < N; r += cols) rows.push(HStack({ spacing: 4 }, ITEMS.slice(r, r + cols).map(i => got.includes(i.id)
        ? RoundedRectangle({ radius: Math.min(8, fh / 3), fill: NEON, width: fw, height: fh })
        : RoundedRectangle({ radius: Math.min(8, fh / 3), fill: EMPTY, width: fw, height: fh }))));
      return VStack({ spacing: 4, label: "Fortschritt" }, rows); };
    const reset = Button({ action: "reset", hidden: left > 0 }, Icon(many ? "trash" : "arrow-counter-clockwise", { label: many ? "Kunde entfernen" : "Neu starten", font: 17, color: GRAY, width: 32, height: 32 }));
    const plus = Button({ action: "add", hidden: listsOf(ctx).length >= MAXL }, Icon("plus", { label: "Neuer Kunde", font: 17, weight: "semibold", color: GRAY, width: 32, height: 32 }));
    // Der Kunde: ein Tipp wechselt zum nächsten.
    const who = (text, o = {}) => many
      ? Button({ action: "next" }, HStack({ spacing: 4, height: 32, ...LEFT }, second(text, 15, { privacy: true, minScale: 0.8, ...o }), Icon("caret-right", { label: "Nächster Kunde", font: 13, weight: "semibold", color: GRAY })))
      : HStack({ height: 32, ...LEFT }, second(text, 15, { privacy: true, minScale: 0.8, ...o }));
    const value = (font, o = {}) => t(valueOf(left), font, "bold", { contentTransition: "numericText", accentable: true, ...o });
    const tick = (on, label) => Icon(on ? "check-circle" : "circle", { style: on ? "fill" : "regular", label: (on ? "Erledigt, " : "Offen, ") + label, font: 20, color: on ? NEON : MUTED });
    const row = (h, two, fs = 15) => i => { const on = got.includes(i.id), line = on ? "fertig" : i.todo;
      const words = two
        ? VStack({ align: "leading", spacing: 4, ...LEFT }, t(i.name, fs, "semibold", { color: on ? MUTED : INK }), second(line, fs))
        : HStack({ spacing: 8, ...LEFT }, t(i.name, fs, "semibold", { color: on ? MUTED : INK, ...LEFT }), second(line, fs, { fixedSize: true }));
      return Button({ action: "toggle", args: { id: i.id } }, HStack({ spacing: 12, height: h, maxWidth: "infinity" }, tick(on, i.name + " " + i.todo), words)); };

    if (f === "small") {
      const next = open[0], wide = { maxWidth: "infinity", margin: { horizontal: -4, bottom: -4 } };
      const corner = left ? Button({ action: "undo", hidden: !got.length }, Icon("arrow-bend-up-left", { label: "Rückgängig", font: 17, color: GRAY, width: 32, height: 32 })) : reset;
      return VStack(ROOT,
        HStack({ height: 32, margin: { top: -6, trailing: -6 } }, second(many ? name : "PV-Keller", 15, { privacy: many, minScale: 0.8, ...LEFT }), corner),
        value(28, { minScale: 0.8 }),
        Spacer({ minLength: 0 }),
        wall((122 - 28) / 8, 6, 8),
        Spacer({ minLength: 8 }),
        next ? Button({ action: "toggle", args: { id: next.id } }, HStack({ spacing: 6, height: 40, padding: { horizontal: 10 }, ...GLASS, ...wide }, Icon("circle", { label: "Offen, " + next.name + " " + next.todo, font: 17, color: MUTED }), t(next.name, 13, "semibold", { minScale: 0.7, ...LEFT })))
          : Button({ action: "reset" }, t(many ? "Kunde entfernen" : "Neu starten", 15, "semibold", { color: ON_ACCENT, height: 40, background: NEON, clip: "capsule", ...wide })));
    }
    if (f === "medium") {
      return HStack({ ...ROOT, align: "top", spacing: 16 },
        VStack({ align: "leading", spacing: 0, width: 140, maxHeight: "infinity", padding: { leading: 12, trailing: 4, vertical: 8 }, ...GLASS, margin: -4, layoutPriority: 1 },
          HStack({ spacing: 0, maxWidth: "infinity" }, who(name), plus), value(28, { minScale: 0.8 }), Spacer({ minLength: 0 }),
          HStack({ align: "bottom", spacing: 0, maxWidth: "infinity" }, wall(7, 10, 8), Spacer({ minLength: 0 }), ZStack({ margin: { bottom: -4 } }, reset))),
        VStack({ ...FULL, margin: { vertical: -4 } }, List({ id: "items", spacing: 0 }, ITEMS.map(row(47, true, 13)))));
    }
    if (f === "extraWide") {
      return HStack({ ...ROOT, align: "top", spacing: 32 },
        VStack({ align: "leading", spacing: 0, ...FULL, padding: 16, ...GLASS, margin: -4 },
          HStack({ align: "top" }, VStack({ align: "leading", spacing: 2 }, who("PV-Keller · " + name), value(48)), Spacer({ minLength: 0 }), plus, reset),
          Spacer({ minLength: 0 }), wall(44, 40, 8)),
        VStack({ ...FULL, margin: { vertical: -4 } }, List({ id: "items", spacing: 0 }, ITEMS.map(row(40, false)))));
    }
    const xl = f === "extraLarge", top = 104, fw = Math.floor((ctx.width - 32 - 24 - 4 * (N - 1)) / N);
    const card = VStack({ align: "leading", spacing: 0, height: top, maxWidth: "infinity", padding: { leading: 12, vertical: 8, trailing: 4 }, ...GLASS, cornerRadius: "concentric", margin: { horizontal: -4, top: -4 } },
      HStack({ align: "top", spacing: 0, maxWidth: "infinity" }, VStack({ align: "leading", spacing: 0, ...LEFT }, who("PV-Keller · " + name), value(34, { minScale: 0.8 })), plus, reset),
      Spacer({ minLength: 0 }), wall(fw, 10, N));
    return VStack(ROOT, card, Spacer({ minLength: 16, maxHeight: 16 }), VStack({ ...FULL, margin: { bottom: -4 } }, List({ id: "items", spacing: 0 }, ITEMS.map(row(Math.floor(xl ? (H - 32 - 8 - top - 8 - 24) / 9 - 2 : (H - 176) / 5), false)))));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const n = gotOf(ctx).length; return Gauge({ value: n, min: 0, max: N, label: "PV", valueLabel: String(N - n), style: "circularCapacity" }); },
    rectangular: ctx => { const n = gotOf(ctx).length; return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
      Text(listsOf(ctx).length > 1 ? "PV · " + nameOf(ctx) : "PV-Keller", { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6, privacy: listsOf(ctx).length > 1 }),
      Text(N - n ? (N - n) + " von " + N + " offen" : "Alles erledigt", { font: 15, lineLimit: 1, minScale: 0.6 }),
      Progress({ value: n, total: N })); },
    inline: ctx => { const left = N - gotOf(ctx).length; return Text(left ? "PV-Keller: " + left + " offen" : "PV-Keller: fertig"); },
  },
};
