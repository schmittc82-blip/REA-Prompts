// Werkstatt-Checkliste vor dem Gehen, nach üblichen Werkstatt-Abschlusslisten. Jeden Tag neu.
const ITEMS = [
  { id: "drucker", name: "3D-Drucker", todo: "ausschalten", done: "sind aus" },
  { id: "loeten", name: "Lötstation", todo: "ausschalten", done: "ist aus" },
  { id: "maschinen", name: "Maschinen", todo: "Strom aus", done: "sind aus" },
  { id: "kompressor", name: "Kompressor", todo: "ablassen, aus", done: "ist aus" },
  { id: "licht", name: "Licht", todo: "ausschalten", done: "ist aus" },
  { id: "entfeuchter", name: "Entfeuchter", todo: "einschalten", done: "läuft" },
  { id: "fenster", name: "Fenster", todo: "schließen", done: "sind zu" },
  { id: "tuer", name: "Tür", todo: "abschließen", done: "ist zu" },
];
const N = ITEMS.length;

const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });

// Futuristisch, Glas: dunkler Verlauf, matte Glasflächen, Neon-Cyan für Erledigtes.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const INK = "#FFFFFF", GRAY = "#FFFFFFC7", MUTED = "#FFFFFF9E", NEON = "#5CE1E6";
const GROUND = { mesh: ["#0B1530", "#0E2A47", "#0A3A4A", "#101A3A"] };
const GLASS = { background: { color: "#FFFFFF", opacity: 0.1 }, border: { color: { color: "#FFFFFF", opacity: 0.22 }, width: 1 }, cornerRadius: 16 };
const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: INK, lineLimit: 1, ...o });
const second = (s, font = 15, o = {}) => t(s, font, "regular", { color: GRAY, ...o });
const LEFT = { maxWidth: "infinity", frameAlign: "leading" };
const ROOT = { containerBackground: GROUND, tint: NEON, color: INK, design: "rounded", lineGap: 3, padding: 4, ...FULL, align: "leading", spacing: 0 };

const gotOf = ctx => (ctx.state.day === dayOf(ctx.now, ctx.timeZone) ? ctx.state.got : []);
const valueOf = left => (left ? left + " offen" : "Fertig");

widget = {
  layout: 2,
  initialState: { day: null, got: [] },
  refreshMinutes: 720,
  timeline(ctx) { return midnights(ctx.now); },
  actions: {
    toggle(ctx, a) {
      const g = gotOf(ctx);
      ctx.state.day = dayOf(ctx.now, ctx.timeZone);
      ctx.state.got = g.includes(a.id) ? g.filter(x => x !== a.id) : [...g, a.id];
    },
    reset(ctx) { ctx.state.day = dayOf(ctx.now, ctx.timeZone); ctx.state.got = []; },
  },
  render(ctx) {
    const f = ctx.family, H = ctx.height, got = gotOf(ctx), open = ITEMS.filter(i => !got.includes(i.id)), left = open.length;
    // Leuchtfelder: eins je Punkt, Neon = erledigt.
    const wall = (fw, fh, cols) => { const rows = []; for (let r = 0; r < N; r += cols) rows.push(HStack({ spacing: 4 }, ITEMS.slice(r, r + cols).map(i => got.includes(i.id)
        ? RoundedRectangle({ radius: Math.min(8, fh / 3), fill: NEON, width: fw, height: fh })
        : RoundedRectangle({ radius: Math.min(8, fh / 3), fill: { color: "#FFFFFF", opacity: 0.14 }, width: fw, height: fh }))));
      return VStack({ spacing: 4, label: got.length + " von " + N + " erledigt" }, rows); };
    const reset = Button({ action: "reset", hidden: !got.length }, Icon("arrow-counter-clockwise", { label: "Zurücksetzen", font: 17, color: GRAY, width: 32, height: 32 }));
    const value = (font, o = {}) => t(valueOf(left), font, "bold", { contentTransition: "numericText", accentable: true, ...o });
    const tick = (on, name) => Icon(on ? "check-circle" : "circle", { style: on ? "fill" : "regular", label: (on ? "Erledigt, " : "Offen, ") + name, font: 20, color: on ? NEON : MUTED });
    const row = (h, two, fs = 15) => i => { const on = got.includes(i.id);
      const words = two
        ? VStack({ align: "leading", spacing: 4, ...LEFT }, t(i.name, fs, "semibold", { color: on ? MUTED : INK }), second(on ? i.done : i.todo, fs))
        : HStack({ spacing: 8, ...LEFT }, t(i.name, fs, "semibold", { color: on ? MUTED : INK, ...LEFT }), second(on ? i.done : i.todo, fs, { fixedSize: true }));
      return Button({ action: "toggle", args: { id: i.id } }, HStack({ spacing: 12, height: h, maxWidth: "infinity" }, tick(on, i.name), words)); };

    if (f === "small") {
      const next = open[0], wide = { maxWidth: "infinity", margin: { horizontal: -4, bottom: -4 } };
      return VStack(ROOT,
        HStack({ height: 32, margin: { top: -6, trailing: -6 } }, second("Werkstatt", 15, LEFT), reset),
        value(28, { minScale: 0.8 }),
        Spacer({ minLength: 0 }),
        wall((122 - 28) / 8, 10, 8),
        Spacer({ minLength: 8 }),
        next ? Button({ action: "toggle", args: { id: next.id } }, HStack({ spacing: 6, height: 40, padding: { horizontal: 10 }, ...GLASS, ...wide }, Icon("circle", { label: "Offen, " + next.name, font: 17, color: MUTED }), t(next.name, 13, "semibold", LEFT)))
          : Button({ action: "reset" }, t("Neu starten", 15, "semibold", { color: "#0B1530", height: 40, background: NEON, clip: "capsule", ...wide })));
    }
    if (f === "medium") {
      return HStack({ ...ROOT, align: "top", spacing: 16 },
        VStack({ align: "leading", spacing: 0, width: 140, maxHeight: "infinity", padding: 12, ...GLASS, margin: -4, layoutPriority: 1 },
          second("Werkstatt", 15), value(28, { minScale: 0.8 }), Spacer({ minLength: 0 }),
          HStack({ align: "bottom", spacing: 0, maxWidth: "infinity" }, wall(18, 12, 4), Spacer({ minLength: 0 }), ZStack({ margin: { bottom: -8, trailing: -8 } }, reset))),
        VStack({ ...FULL, margin: { vertical: -4 } }, List({ id: "items", spacing: 0 }, ITEMS.map(row(47, true, 13)))));
    }
    if (f === "extraWide") {
      return HStack({ ...ROOT, align: "top", spacing: 32 },
        VStack({ align: "leading", spacing: 0, ...FULL, padding: 16, ...GLASS, margin: -4 },
          HStack({ align: "top" }, VStack({ align: "leading", spacing: 2 }, second("Werkstatt", 15), value(48)), Spacer({ minLength: 0 }), reset),
          Spacer({ minLength: 0 }), wall(72, 56, 4)),
        VStack({ ...FULL, margin: { vertical: -4 } }, List({ id: "items", spacing: 0 }, ITEMS.map(row((H - 32) / N, false)))));
    }
    const xl = f === "extraLarge", top = xl ? 128 : 104, fh = 14, fw = Math.floor((ctx.width - 32 - 24 - 28) / 8);
    const card = VStack({ align: "leading", spacing: 0, height: top, maxWidth: "infinity", padding: { leading: 12, vertical: 12, trailing: 4 }, ...GLASS, cornerRadius: "concentric", margin: { horizontal: -4, top: -4 } },
      HStack({ align: "top", spacing: 8, maxWidth: "infinity" }, VStack({ align: "leading", spacing: 2, ...LEFT }, second("Werkstatt", 15), value(xl ? 48 : 34, { minScale: 0.8 })), ZStack({ margin: { top: -8 } }, reset)),
      Spacer({ minLength: 0 }), wall(fw, fh, 8));
    return VStack(ROOT, card, Spacer({ minLength: 16, maxHeight: 16 }), VStack({ ...FULL, margin: { bottom: -4 } }, List({ id: "items", spacing: 0 }, ITEMS.map(row(Math.floor(xl ? (H - 32 - 8 - top - 8) / N : (H - 176) / 4), false)))));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const n = gotOf(ctx).length; return Gauge({ value: n, min: 0, max: N, label: "Werkstatt", valueLabel: String(N - n), style: "circularCapacity" }); },
    rectangular: ctx => { const n = gotOf(ctx).length; return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
      Text("Werkstatt", { font: 15, weight: "semibold", lineLimit: 1 }),
      Text(N - n ? (N - n) + " von " + N + " offen" : "Alles erledigt", { font: 15, lineLimit: 1, minScale: 0.6 }),
      Progress({ value: n, total: N })); },
    inline: ctx => { const left = N - gotOf(ctx).length; return Text(left ? "Werkstatt: " + left + " offen" : "Werkstatt: fertig"); },
  },
};
