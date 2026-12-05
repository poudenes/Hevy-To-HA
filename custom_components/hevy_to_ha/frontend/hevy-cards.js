/*!
 * Hevy Cards for Home Assistant
 * Lovelace cards for the Hevy to HA integration:
 *   custom:hevy-muscle-recovery-card
 *   custom:hevy-weekly-volume-card
 *   custom:hevy-personal-records-card
 *   custom:hevy-activity-card
 *   custom:hevy-last-workout-card
 *   custom:hevy-live-workout-card
 * Bundled with the Hevy to HA integration: https://github.com/poudenes/Hevy-To-HA
 */
const VERSION = "2.2.0";

/* ------------------------------------------------------------------ helpers */

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const titleCase = (s) =>
  String(s ?? "")
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

const DAY = 86400000;

const daysAgo = (iso) => {
  if (!iso) return null;
  const t = new Date(iso);
  if (isNaN(t)) return null;
  const a = new Date(); a.setHours(0, 0, 0, 0);
  const b = new Date(t); b.setHours(0, 0, 0, 0);
  return Math.round((a - b) / DAY);
};

const relDay = (d) => (d == null ? "" : d <= 0 ? "Today" : d === 1 ? "Yesterday" : `${d} days ago`);

const fireMoreInfo = (node, entityId) => {
  if (!entityId) return;
  node.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId } }));
};

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/* Animated number count-up for hero values. */
const countUp = (root) => {
  root.querySelectorAll("[data-count]").forEach((el) => {
    const target = parseFloat(el.dataset.count);
    const decimals = parseInt(el.dataset.decimals || "0", 10);
    const locale = el.dataset.locale || undefined;
    const fmt = (n) => n.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    if (!isFinite(target) || reducedMotion()) { el.textContent = fmt(target || 0); return; }
    const start = performance.now();
    const dur = 900;
    const step = (now) => {
      const p = Math.min(1, (now - start) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      el.textContent = fmt(target * e);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
};

/* ------------------------------------------------------------- shared styles */

const BASE_CSS = `
  :host {
    --hc-accent: #4ECDC4;
    --hc-accent-2: #45B7AA;
    --hc-text: var(--primary-text-color, #F8F9FA);
    --hc-muted: var(--secondary-text-color, #ADB5BD);
    --hc-faint: color-mix(in srgb, var(--hc-muted) 70%, transparent);
    --hc-track: color-mix(in srgb, var(--hc-text) 8%, transparent);
    --hc-line: color-mix(in srgb, var(--hc-text) 7%, transparent);
    --hc-surface: color-mix(in srgb, var(--hc-text) 4%, transparent);
    --hc-overdue: #B388FF;
    --hc-soon: #FF5C6C;
    --hc-ready: #3DDC84;
    --hc-almost: #FFA94D;
    --hc-recovering: #FFD43B;
    display: block;
  }
  * { box-sizing: border-box; }
  ha-card {
    position: relative;
    overflow: hidden;
    padding: 20px;
    container-type: inline-size;
    color: var(--hc-text);
    background-image:
      radial-gradient(560px 340px at 100% 0%, color-mix(in srgb, var(--hc-accent) 14%, transparent), transparent 70%);
  }
  .head { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; }
  .head-icon {
    width: 40px; height: 40px; flex-shrink: 0; border-radius: 12px;
    display: grid; place-items: center;
    color: var(--hc-accent);
    background: color-mix(in srgb, var(--hc-accent) 15%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--hc-accent) 25%, transparent);
    --mdc-icon-size: 22px;
  }
  .head-text { min-width: 0; flex: 1; }
  .title { font-size: 16px; font-weight: 650; letter-spacing: -.2px; line-height: 1.25; }
  .subtitle { font-size: 12px; color: var(--hc-muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .head-badge {
    flex-shrink: 0; font-size: 11px; font-weight: 600; padding: 4px 10px; border-radius: 999px;
    color: var(--hc-accent); background: color-mix(in srgb, var(--hc-accent) 12%, transparent);
  }
  .eyebrow { font-size: 11px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; color: var(--hc-muted); }
  .big { font-size: 34px; font-weight: 750; letter-spacing: -1px; line-height: 1.05; font-variant-numeric: tabular-nums; }
  .big small { font-size: 15px; font-weight: 600; color: var(--hc-muted); letter-spacing: 0; margin-left: 4px; }
  .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .stat {
    padding: 10px 12px; border-radius: 12px; background: var(--hc-surface);
    box-shadow: inset 0 0 0 1px var(--hc-line); min-width: 0;
  }
  .stat .v { font-size: 17px; font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .stat .l { font-size: 11px; color: var(--hc-muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .section { display: flex; align-items: center; gap: 8px; margin: 18px 0 8px; }
  .dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; background: var(--c, var(--hc-accent)); box-shadow: 0 0 10px var(--c, var(--hc-accent)); }
  .section .label { font-size: 11px; font-weight: 700; letter-spacing: .6px; text-transform: uppercase; color: var(--ct, var(--hc-muted)); }
  [style*="--c:"] { --ct: color-mix(in srgb, var(--c) 78%, var(--hc-text)); }
  .section .count { font-size: 11px; color: var(--hc-muted); }
  .section .rule { flex: 1; height: 1px; background: var(--hc-line); }
  .track { display: block; position: relative; height: 8px; border-radius: 999px; background: var(--hc-track); overflow: hidden; }
  .fill {
    position: absolute; inset: 0 auto 0 0; border-radius: inherit;
    background: var(--c, var(--hc-accent));
    transform-origin: left center;
  }
  .animate .fill { animation: grow .8s cubic-bezier(.2,.8,.2,1) both; animation-delay: calc(var(--i, 0) * 35ms); }
  .animate .rise { animation: rise .5s ease-out both; animation-delay: calc(var(--i, 0) * 35ms); }
  @keyframes grow { from { transform: scaleX(0); } to { transform: scaleX(1); } }
  @keyframes rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  @media (prefers-reduced-motion: reduce) { .animate .fill, .animate .rise { animation: none; } }
  .empty { padding: 24px 8px; text-align: center; color: var(--hc-muted); font-size: 13px; }
  .empty ha-icon { --mdc-icon-size: 32px; display: block; margin: 0 auto 8px; opacity: .6; }
  .warn { padding: 14px; border-radius: 12px; font-size: 13px; color: var(--hc-soon); background: color-mix(in srgb, var(--hc-soon) 10%, transparent); }
  .chip {
    display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border-radius: 999px;
    font-size: 12px; font-weight: 600; white-space: nowrap;
    color: var(--ct, var(--hc-text)); background: color-mix(in srgb, var(--c, var(--hc-text)) 13%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c, var(--hc-text)) 22%, transparent);
  }
  .clickable { cursor: pointer; }
  button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; }
  button:focus-visible, .clickable:focus-visible { outline: 2px solid var(--hc-accent); outline-offset: 2px; border-radius: 8px; }
  @container (max-width: 300px) {
    ha-card { padding: 16px; }
    .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .stats .stat:nth-child(3) { grid-column: 1 / -1; }
    .big { font-size: 28px; }
  }
`;

/* -------------------------------------------------------------- base class */

class HevyBaseCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._sig = null;
    this._rendered = false;
  }

  static get defaults() { return {}; }

  setConfig(config) {
    if (!config) throw new Error("Invalid configuration");
    this._config = { ...this.constructor.defaults, ...config };
    this._sig = null;
    this._update(true);
  }

  set hass(hass) {
    this._hass = hass;
    this._update(false);
  }

  get hass() { return this._hass; }

  /** Return a string that changes whenever the card needs to re-render. */
  _signature() { return ""; }

  _update(force) {
    if (!this._config || !this._hass) return;
    const sig = this._signature();
    if (!force && sig === this._sig) return;
    this._sig = sig;
    this._draw();
  }

  _draw() {
    const accent = this._config.accent_color;
    const first = !this._rendered;
    this.shadowRoot.innerHTML = `
      <style>${BASE_CSS}${this.constructor.css || ""}
      ${accent ? `:host { --hc-accent: ${esc(accent)}; --hc-accent-2: color-mix(in srgb, ${esc(accent)} 80%, black); }` : ""}
      </style>
      <ha-card class="${first ? "animate" : ""}">${this._body()}</ha-card>`;
    this._bind();
    if (first) countUp(this.shadowRoot);
    else this.shadowRoot.querySelectorAll("[data-count]").forEach((el) => {
      const d = parseInt(el.dataset.decimals || "0", 10);
      el.textContent = parseFloat(el.dataset.count).toLocaleString(el.dataset.locale || undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
    });
    this._rendered = true;
  }

  _bind() {}

  get _locale() { return this._hass?.locale?.language || this._hass?.language || undefined; }

  _num(n, decimals = 0) {
    return Number(n || 0).toLocaleString(this._locale, { maximumFractionDigits: decimals });
  }

  _header(icon, title, subtitle, badge) {
    if (this._config.show_header === false) return "";
    return `
      <div class="head">
        <div class="head-icon"><ha-icon icon="${esc(icon)}"></ha-icon></div>
        <div class="head-text">
          <div class="title">${esc(title)}</div>
          ${subtitle ? `<div class="subtitle">${subtitle}</div>` : ""}
        </div>
        ${badge ? `<div class="head-badge">${badge}</div>` : ""}
      </div>`;
  }

  _missing(entityId) {
    return `<div class="warn">Entity not found: <b>${esc(entityId)}</b>. Is the Hevy integration installed?</div>`;
  }

  getCardSize() { return 6; }
  getGridOptions() { return { columns: 12, min_columns: 6, rows: "auto" }; }
}

/* ===================================================== MUSCLE RECOVERY CARD */

const RECOVERY_CATS = [
  { key: "overdue",    label: "Overdue",          color: "var(--hc-overdue)",    test: (d) => d > 5 },
  { key: "soon",       label: "Train soon",       color: "var(--hc-soon)",       test: (d) => d >= 4 && d <= 5 },
  { key: "ready",      label: "Ready to train",   color: "var(--hc-ready)",      test: (d) => d >= 2 && d <= 3 },
  { key: "almost",     label: "Almost recovered", color: "var(--hc-almost)",     test: (d) => d === 1 },
  { key: "recovering", label: "Recovering",       color: "var(--hc-recovering)", test: (d) => d <= 0 },
];

class HevyMuscleRecoveryCard extends HevyBaseCard {
  static get defaults() {
    return {
      entity: "sensor.hevy_muscle_group_summary",
      title: "Muscle recovery",
      layout: "list",
      show_header: true,
      show_summary: true,
      show_suggestions: true,
      hide_muscles: [],
    };
  }

  static getStubConfig() { return { entity: "sensor.hevy_muscle_group_summary" }; }

  static getConfigForm() {
    return {
      schema: [
        { name: "entity", required: true, selector: { entity: { domain: "sensor" } } },
        { name: "title", selector: { text: {} } },
        { name: "layout", selector: { select: { mode: "dropdown", options: [
          { value: "list", label: "List with bars" },
          { value: "grid", label: "Tile grid" },
        ] } } },
        { type: "grid", name: "", schema: [
          { name: "show_header", selector: { boolean: {} } },
          { name: "show_summary", selector: { boolean: {} } },
          { name: "show_suggestions", selector: { boolean: {} } },
        ] },
        { name: "accent_color", selector: { text: {} } },
      ],
      computeLabel: (s) => ({
        entity: "Muscle group summary sensor", title: "Title", layout: "Layout",
        show_header: "Show header", show_summary: "Show summary ring", show_suggestions: "Show 'train next'",
        accent_color: "Accent colour (CSS, optional)",
      })[s.name],
    };
  }

  _signature() {
    const s = this._hass.states[this._config.entity];
    return s ? s.last_updated + s.last_changed + JSON.stringify(s.attributes.days_since_last) : "missing";
  }

  _data() {
    const st = this._hass.states[this._config.entity];
    if (!st) return null;
    const a = st.attributes;
    const hide = new Set((this._config.hide_muscles || []).map((m) => String(m).toLowerCase()));
    const due = new Set(a.muscles_due || []);
    const muscles = Object.entries(a.days_since_last || {})
      .filter(([m]) => !hide.has(m))
      .map(([m, d]) => {
        const days = Math.max(0, Math.floor(Number(d) || 0));
        const cat = RECOVERY_CATS.find((c) => c.test(days)) || RECOVERY_CATS[4];
        const recovery = days >= 2 ? 100 : days === 1 ? 60 : 20;
        return { name: m, days, cat, recovery, due: due.has(m) };
      })
      .sort((x, y) => y.days - x.days || x.name.localeCompare(y.name));
    return { st, a, muscles };
  }

  _body() {
    const c = this._config;
    const d = this._data();
    if (!d) return this._header("mdi:arm-flex", c.title) + this._missing(c.entity);
    const { a, muscles } = d;

    const lastDays = daysAgo(a.last_workout_date);
    const lastGroups = (a.last_workout_primary_groups || []).map(titleCase).join(", ");
    const subtitle = a.last_workout_date
      ? `Last session ${esc(relDay(lastDays).toLowerCase())}${lastGroups ? ` · ${esc(lastGroups)}` : ""}`
      : "";

    if (!muscles.length) {
      return this._header("mdi:arm-flex", c.title, subtitle) +
        `<div class="empty"><ha-icon icon="mdi:sleep"></ha-icon>No muscle data yet</div>`;
    }

    const counts = Object.fromEntries(RECOVERY_CATS.map((k) => [k.key, 0]));
    muscles.forEach((m) => counts[m.cat.key]++);
    const ready = counts.overdue + counts.soon + counts.ready;
    const total = muscles.length;

    return `
      ${this._header("mdi:arm-flex", c.title, subtitle, `${(a.muscles_due || []).length} due`)}
      ${this._summary(ready, total, counts, muscles)}
      ${c.layout === "grid" ? this._grid(muscles) : this._list(muscles)}`;
  }

  _summary(ready, total, counts, muscles) {
    const c = this._config;
    const ring = c.show_summary !== false ? this._ring(ready, total, counts) : "";
    const next = c.show_suggestions !== false ? this._suggestions(muscles) : "";
    if (!ring && !next) return "";
    return `<div class="summary">${ring}${next}</div>`;
  }

  _ring(ready, total, counts) {
    const r = 42, circ = 2 * Math.PI * r;
    // Ring built from category segments, in order of "readiness".
    let offset = 0;
    const segs = RECOVERY_CATS.map((cat) => {
      const n = counts[cat.key];
      if (!n) return "";
      const len = (n / total) * circ;
      const gap = Object.values(counts).filter(Boolean).length > 1 ? Math.min(2.5, len * 0.35) : 0;
      const s = `<circle class="seg" cx="50" cy="50" r="${r}" fill="none" stroke="${cat.color}" stroke-width="9"
        stroke-dasharray="${Math.max(0.1, len - gap)} ${circ}" stroke-dashoffset="${-offset}"
        transform="rotate(-90 50 50)"/>`;
      offset += len;
      return s;
    }).join("");

    return `
        <div class="ring clickable" tabindex="0" title="Muscle group summary">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="${r}" fill="none" stroke="var(--hc-track)" stroke-width="9"/>
            ${segs}
          </svg>
          <div class="ring-c">
            <div class="ring-v"><span data-count="${ready}" data-locale="${esc(this._locale || "")}">0</span><span class="of">/${total}</span></div>
            <div class="ring-l">ready</div>
          </div>
        </div>`;
  }

  _suggestions(muscles) {
    const next = muscles.filter((m) => m.days >= 2).slice(0, 6);
    if (!next.length) return "";
    return `
      <div class="next">
        <div class="eyebrow">Train next</div>
        <div class="chips">${next.map((m, i) => `
          <span class="chip rise" style="--c:${m.cat.color};--i:${i}">${esc(titleCase(m.name))}<span class="chip-d">${m.days}d</span></span>`).join("")}
        </div>
      </div>`;
  }

  _list(muscles) {
    let i = 0;
    return RECOVERY_CATS.map((cat) => {
      const items = muscles.filter((m) => m.cat === cat);
      if (!items.length) return "";
      return `
        <div class="section" style="--c:${cat.color}">
          <span class="dot"></span><span class="label">${cat.label}</span><span class="count">${items.length}</span><span class="rule"></span>
        </div>
        ${items.map((m) => `
          <div class="row rise ${m.due ? "due" : ""}" style="--c:${cat.color};--i:${i++}">
            <div class="name">${esc(titleCase(m.name))}</div>
            <div class="track"><div class="fill" style="width:${m.recovery}%;--i:${i}"></div></div>
            <div class="when">${relDay(m.days)}</div>
          </div>`).join("")}`;
    }).join("");
  }

  _grid(muscles) {
    const r = 15, circ = 2 * Math.PI * r;
    return `<div class="tiles">${muscles.map((m, i) => `
      <div class="tile rise ${m.due ? "due" : ""}" style="--c:${m.cat.color};--i:${i}">
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <circle cx="20" cy="20" r="${r}" fill="none" stroke="var(--hc-track)" stroke-width="4"/>
          <circle cx="20" cy="20" r="${r}" fill="none" stroke="${m.cat.color}" stroke-width="4" stroke-linecap="round"
            stroke-dasharray="${(m.recovery / 100) * circ} ${circ}" transform="rotate(-90 20 20)"/>
          <text x="20" y="24" text-anchor="middle">${m.days}d</text>
        </svg>
        <div class="tile-t">
          <div class="tile-n">${esc(titleCase(m.name))}</div>
          <div class="tile-s">${m.cat.label}</div>
        </div>
      </div>`).join("")}</div>`;
  }

  _bind() {
    const ring = this.shadowRoot.querySelector(".ring");
    if (!ring) return;
    const open = () => fireMoreInfo(this, this._config.entity);
    ring.addEventListener("click", open);
    ring.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
  }

  static get css() {
    return `
      .summary { display: flex; align-items: center; gap: 18px; margin-bottom: 4px; }
      .ring { position: relative; width: 84px; height: 84px; flex-shrink: 0; border-radius: 50%; }
      .ring svg { width: 100%; height: 100%; overflow: visible; }
      .ring .seg { filter: drop-shadow(0 0 4px color-mix(in srgb, currentColor 0%, transparent)); }
      .animate .ring .seg { animation: draw 1s cubic-bezier(.2,.8,.2,1) both; }
      @keyframes draw { from { stroke-dasharray: 0 999; } }
      .ring-c { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; }
      .ring-v { color: var(--hc-accent); font-size: 20px; font-weight: 750; letter-spacing: -1px; line-height: 1; font-variant-numeric: tabular-nums; }
      .ring-v .of { font-size: 11px; font-weight: 600; color: var(--hc-muted); letter-spacing: 0; }
      .ring-l { font-size: 9px; color: var(--hc-muted); text-transform: uppercase; letter-spacing: .6px; margin-top: 2px; }
      .next { flex: 1; min-width: 0; }
      .next .eyebrow { color: var(--hc-accent); }
      .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
      .chip-d { font-weight: 500; opacity: .75; font-size: 11px; }
      .row { display: grid; grid-template-columns: 96px 1fr 76px; align-items: center; gap: 10px; padding: 5px 0; }
      .row .name { font-size: 13px; color: var(--hc-muted); text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .row.due .name { color: var(--hc-text); font-weight: 600; }
      .row.due .name::before { content: ""; display: inline-block; width: 5px; height: 5px; border-radius: 50%; margin-right: 6px; vertical-align: middle; background: var(--hc-accent); box-shadow: 0 0 6px var(--hc-accent); }
      .section .rule { background: linear-gradient(90deg, color-mix(in srgb, var(--hc-accent) 30%, transparent), var(--hc-line)); }
      .row .fill { box-shadow: 0 0 12px color-mix(in srgb, var(--c) 55%, transparent); }
      .row .when { font-size: 12px; color: var(--hc-muted); text-align: right; font-variant-numeric: tabular-nums; }
      .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; margin-top: 16px; }
      .tile { display: flex; align-items: center; gap: 10px; padding: 10px; border-radius: 12px; background: var(--hc-surface); box-shadow: inset 0 0 0 1px var(--hc-line); }
      .tile.due .tile-n::after { content: ""; display: inline-block; width: 5px; height: 5px; border-radius: 50%; margin-left: 6px; vertical-align: middle; background: var(--hc-accent); }
      .tile.due { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c) 45%, transparent); background: color-mix(in srgb, var(--c) 7%, transparent); }
      .tile svg { width: 40px; height: 40px; flex-shrink: 0; }
      .tile text { font-size: 10px; font-weight: 700; fill: var(--hc-text); }
      .tile-t { min-width: 0; }
      .tile-n { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .tile-s { font-size: 11px; color: var(--ct); }
      @container (max-width: 340px) {
        .summary { gap: 14px; }
        .ring { width: 72px; height: 72px; }
        .row { grid-template-columns: 78px 1fr 64px; gap: 8px; }
      }
    `;
  }
}

/* ======================================================= WEEKLY VOLUME CARD */

class HevyWeeklyVolumeCard extends HevyBaseCard {
  static get defaults() {
    return {
      entity: "sensor.hevy_weekly_muscle_volume",
      title: "Weekly volume",
      unit: "kg",
      show_header: true,
      show_stats: true,
      show_share: true,
      expandable: true,
      max_items: 0,
    };
  }

  static getStubConfig() { return { entity: "sensor.hevy_weekly_muscle_volume" }; }

  static getConfigForm() {
    return {
      schema: [
        { name: "entity", required: true, selector: { entity: { domain: "sensor" } } },
        { type: "grid", name: "", schema: [
          { name: "title", selector: { text: {} } },
          { name: "unit", selector: { select: { mode: "dropdown", options: ["kg", "lbs"] } } },
        ] },
        { type: "grid", name: "", schema: [
          { name: "show_header", selector: { boolean: {} } },
          { name: "show_stats", selector: { boolean: {} } },
          { name: "show_share", selector: { boolean: {} } },
          { name: "expandable", selector: { boolean: {} } },
        ] },
        { name: "max_items", selector: { number: { min: 0, max: 30, mode: "box" } } },
        { name: "accent_color", selector: { text: {} } },
      ],
      computeLabel: (s) => ({
        entity: "Weekly muscle volume sensor", title: "Title", unit: "Weight unit",
        show_header: "Show header", show_stats: "Show stat tiles", show_share: "Show % share",
        expandable: "Tap to show exercises", max_items: "Max muscle groups (0 = all)",
        accent_color: "Accent colour (CSS, optional)",
      })[s.name],
    };
  }

  constructor() { super(); this._open = new Set(); }

  _signature() {
    const s = this._hass.states[this._config.entity];
    return s ? s.state + s.last_updated + JSON.stringify(s.attributes.muscle_groups) : "missing";
  }

  _period(a) {
    if (!a.period_start || !a.period_end) return "Last 7 days";
    const f = (iso) => new Date(iso).toLocaleDateString(this._locale, { day: "numeric", month: "short" });
    return `${esc(f(a.period_start))} – ${esc(f(a.period_end))}`;
  }

  _body() {
    const c = this._config;
    const st = this._hass.states[c.entity];
    if (!st) return this._header("mdi:chart-bar", c.title) + this._missing(c.entity);
    const a = st.attributes;
    const unit = esc(c.unit || a.unit_of_measurement || "kg");
    const total = parseFloat(st.state) || 0;
    const sets = a.total_sets || 0;
    const workouts = a.total_workouts || 0;
    let groups = Object.entries(a.muscle_groups || {}).sort((x, y) => y[1] - x[1]);
    const head = this._header("mdi:chart-bar", c.title, this._period(a));

    if (!groups.length) {
      return head + `<div class="empty"><ha-icon icon="mdi:dumbbell"></ha-icon>No training logged this week</div>`;
    }
    const max = groups[0][1] || 1;
    const groupTotal = groups.reduce((n, g) => n + g[1], 0) || 1;
    if (c.max_items > 0) groups = groups.slice(0, c.max_items);
    const breakdown = a.exercise_breakdown || {};
    const top = groups[0];

    const hero = `
      <div class="hero clickable" tabindex="0" data-more>
        <div>
          <div class="eyebrow">Total volume</div>
          <div class="big"><span data-count="${Math.round(total)}" data-locale="${esc(this._locale || "")}">0</span><small>${unit}</small></div>
        </div>
        <div class="top">
          <div class="eyebrow">Top group</div>
          <div class="top-v">${esc(titleCase(top[0]))}</div>
          <div class="top-s">${Math.round((top[1] / groupTotal) * 100)}% of volume</div>
        </div>
      </div>
      ${c.show_stats !== false ? `
      <div class="stats">
        <div class="stat"><div class="v">${workouts}</div><div class="l">Workouts</div></div>
        <div class="stat"><div class="v">${sets}</div><div class="l">Sets</div></div>
        <div class="stat"><div class="v">${workouts ? this._num(total / workouts) : 0}</div><div class="l">${unit} / workout</div></div>
      </div>` : ""}`;

    const rows = groups.map(([name, vol], i) => {
      const pct = (vol / max) * 100;
      const share = Math.round((vol / groupTotal) * 100);
      const ex = (breakdown[name] || []).slice().sort((x, y) => y.volume - x.volume);
      const canOpen = c.expandable !== false && ex.length > 0;
      const open = canOpen && this._open.has(name);
      const exMax = ex.length ? ex[0].volume || 1 : 1;
      return `
        <div class="grp rise ${open ? "open" : ""}" style="--i:${i}">
          <${canOpen ? `button class="bar" data-group="${esc(name)}" aria-expanded="${open}"` : `div class="bar"`}>
            <span class="rank">${i + 1}</span>
            <span class="gname">${esc(titleCase(name))}</span>
            <span class="track"><span class="fill" style="width:${pct}%;--i:${i}"></span></span>
            <span class="gval">${this._num(vol)}</span>
            ${c.show_share !== false ? `<span class="gshare">${share}%</span>` : ""}
            ${canOpen ? `<ha-icon class="chev" icon="mdi:chevron-down"></ha-icon>` : ""}
          </${canOpen ? "button" : "div"}>
          ${open ? `
          <div class="ex">
            ${ex.map((e) => `
              <div class="ex-row">
                <div class="ex-n">${esc(e.exercise)}</div>
                <div class="ex-m"><span class="track thin"><span class="fill" style="width:${(e.volume / exMax) * 100}%"></span></span></div>
                <div class="ex-v">${this._num(e.volume)} <span>${unit}</span></div>
                <div class="ex-s">${e.sets} sets</div>
              </div>`).join("")}
          </div>` : ""}
        </div>`;
    }).join("");

    return `${head}${hero}
      <div class="section"><span class="label">By muscle group</span><span class="count">${Object.keys(a.muscle_groups || {}).length}</span><span class="rule"></span></div>
      <div class="groups">${rows}</div>`;
  }

  _bind() {
    const root = this.shadowRoot;
    root.querySelector("[data-more]")?.addEventListener("click", () => fireMoreInfo(this, this._config.entity));
    root.querySelectorAll("button[data-group]").forEach((b) =>
      b.addEventListener("click", () => {
        const g = b.dataset.group;
        this._open.has(g) ? this._open.delete(g) : this._open.add(g);
        this._draw();
      }));
  }

  static get css() {
    return `
      .hero { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
      .hero .big { margin-top: 4px; background: linear-gradient(90deg, var(--hc-text), color-mix(in srgb, var(--hc-accent) 70%, var(--hc-text))); -webkit-background-clip: text; background-clip: text; color: transparent; }
      .hero .big small { -webkit-text-fill-color: var(--hc-muted); }
      .top { text-align: right; min-width: 0; }
      .top-v { font-size: 15px; font-weight: 700; color: var(--hc-accent); margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .top-s { font-size: 11px; color: var(--hc-muted); }
      .groups { display: grid; gap: 0; }
      .grp { border-radius: 10px; transition: background .2s; }
      .grp.open { background: var(--hc-surface); box-shadow: inset 0 0 0 1px var(--hc-line); }
      .bar { width: 100%; height: 25px; display: grid; grid-template-columns: 18px 88px 1fr auto auto auto; align-items: center; gap: 10px; padding: 0 6px; text-align: left; border-radius: 8px; }
      button.bar:hover { background: var(--hc-surface); }
      .rank { font-size: 11px; color: var(--hc-faint); font-variant-numeric: tabular-nums; text-align: right; }
      .gname { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .bar .track { height: 8px; border-radius: 999px; }
      .bar .fill { background: linear-gradient(90deg, var(--hc-accent-2), var(--hc-accent)); box-shadow: 0 0 14px color-mix(in srgb, var(--hc-accent) 40%, transparent); }
      .grp:nth-child(n+4) .bar .fill { opacity: .8; }
      .gval { font-size: 13px; font-weight: 650; font-variant-numeric: tabular-nums; text-align: right; min-width: 48px; }
      .gshare { font-size: 11px; color: var(--hc-muted); font-variant-numeric: tabular-nums; min-width: 30px; text-align: right; }
      .chev { --mdc-icon-size: 16px; display: inline-flex; color: var(--hc-faint); transition: transform .2s; }
      .grp.open .chev { transform: rotate(180deg); color: var(--hc-accent); }
      div.bar { grid-template-columns: 18px 88px 1fr auto auto; }
      .ex { padding: 2px 10px 10px 34px; display: grid; gap: 6px; animation: rise .25s ease-out; }
      .ex-row { display: grid; grid-template-columns: 1fr 70px auto; grid-template-areas: "n m v" "s m v"; column-gap: 10px; align-items: center; }
      .ex-n { grid-area: n; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .ex-s { grid-area: s; font-size: 11px; color: var(--hc-muted); }
      .ex-m { grid-area: m; }
      .track.thin { height: 4px; }
      .ex-v { grid-area: v; font-size: 12px; font-weight: 650; text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
      .ex-v span { color: var(--hc-muted); font-weight: 500; }
      @container (max-width: 380px) {
        .bar { grid-template-columns: 14px 72px 1fr auto auto; gap: 8px; }
        .gshare { display: none; }
        .ex { padding-left: 12px; }
      }
    `;
  }
}

/* ==================================================== PERSONAL RECORDS CARD */

class HevyPersonalRecordsCard extends HevyBaseCard {
  static get defaults() {
    return {
      title: "Personal records",
      entity_prefix: "sensor.hevy_",
      group_by: "muscle",
      sort: "name",
      show_header: true,
      show_filter: true,
      show_1rm: true,
      show_last_date: true,
      highlight_days: 7,
      max_items: 0,
      exclude: [],
    };
  }

  static getStubConfig() { return {}; }

  static getConfigForm() {
    return {
      schema: [
        { type: "grid", name: "", schema: [
          { name: "title", selector: { text: {} } },
          { name: "entity_prefix", selector: { text: {} } },
          { name: "account_entity", selector: { entity: { domain: "sensor" } } },
          { name: "group_by", selector: { select: { mode: "dropdown", options: [
            { value: "muscle", label: "Muscle group" }, { value: "equipment", label: "Equipment" }, { value: "none", label: "No grouping" },
          ] } } },
          { name: "sort", selector: { select: { mode: "dropdown", options: [
            { value: "name", label: "Name" }, { value: "weight", label: "Heaviest first" },
            { value: "1rm", label: "Estimated 1RM" }, { value: "recent", label: "Most recent" },
          ] } } },
        ] },
        { type: "grid", name: "", schema: [
          { name: "show_header", selector: { boolean: {} } },
          { name: "show_filter", selector: { boolean: {} } },
          { name: "show_1rm", selector: { boolean: {} } },
          { name: "show_last_date", selector: { boolean: {} } },
        ] },
        { type: "grid", name: "", schema: [
          { name: "highlight_days", selector: { number: { min: 0, max: 60, mode: "box" } } },
          { name: "max_items", selector: { number: { min: 0, max: 100, mode: "box" } } },
        ] },
        { name: "accent_color", selector: { text: {} } },
      ],
      computeLabel: (s) => ({
        title: "Title", entity_prefix: "Entity prefix", account_entity: "Account (any Hevy sensor of the person, for several accounts)", group_by: "Group by", sort: "Sort by",
        show_header: "Show header", show_filter: "Show filter chips", show_1rm: "Show estimated 1RM",
        show_last_date: "Show last trained", highlight_days: "Highlight PR-level sessions (days)",
        max_items: "Max records (0 = all)", accent_color: "Accent colour (CSS, optional)",
      })[s.name],
    };
  }

  constructor() { super(); this._filter = "__all"; }

  _entities() {
    const prefix = this._config.entity_prefix || "sensor.hevy_";
    const exclude = new Set(this._config.exclude || []);
    // With several Hevy accounts, account_entity (any sensor of that account) picks whose records to show.
    const entry = this._config.account_entity ? this._hass.states[this._config.account_entity]?.attributes.hevy_entry : null;
    return Object.keys(this._hass.states).filter((e) => {
      if (exclude.has(e)) return false;
      if (entry ? this._hass.states[e].attributes.hevy_entry !== entry : !e.startsWith(prefix)) return false;
      const a = this._hass.states[e].attributes;
      return a.personal_record_weight != null || a.personal_record_distance != null;
    });
  }

  _signature() {
    return this._entities().map((e) => e + this._hass.states[e].last_updated).join("|");
  }

  _records() {
    const hl = Number(this._config.highlight_days) || 0;
    return this._entities().map((eid) => {
      const a = this._hass.states[eid].attributes;
      const full = a.exercise || String(a.friendly_name || eid).replace(/^hevy\s+/i, "");
      const m = full.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
      const name = m ? m[1] : full;
      const equip = m ? m[2] : a.equipment ? titleCase(a.equipment) : "";
      const isWeight = a.personal_record_weight != null;
      const main = isWeight ? Number(a.personal_record_weight) : Number(a.personal_record_distance);
      const reps = isWeight ? a.personal_record_reps : null;
      const unit = isWeight ? a.weight_unit || "kg" : a.personal_record_distance_unit || a.distance_unit || "km";
      const e1rm = isWeight && reps ? (reps === 1 ? main : main * (1 + reps / 30)) : null;
      const last = daysAgo(a.last_workout_date);
      const current = isWeight ? Number(a.weight) : Number(a.distance);
      const hot = hl > 0 && last != null && last <= hl && isFinite(current) && current >= main;
      return {
        eid, name, equip, main, reps, unit, e1rm, last, hot, isWeight,
        muscle: a.muscle_group ? titleCase(a.muscle_group) : "Other",
        equipment: a.equipment ? titleCase(a.equipment) : equip || "Other",
      };
    });
  }

  _sortFn() {
    switch (this._config.sort) {
      case "weight": return (x, y) => y.main - x.main;
      case "1rm": return (x, y) => (y.e1rm ?? y.main) - (x.e1rm ?? x.main);
      case "recent": return (x, y) => (x.last ?? 1e9) - (y.last ?? 1e9) || x.name.localeCompare(y.name);
      default: return (x, y) => x.name.localeCompare(y.name);
    }
  }

  _body() {
    const c = this._config;
    const all = this._records();
    if (!all.length) {
      return this._header("mdi:trophy", c.title) +
        `<div class="empty"><ha-icon icon="mdi:trophy-outline"></ha-icon>No personal records yet</div>`;
    }
    const groupKey = c.group_by === "equipment" ? "equipment" : c.group_by === "none" ? null : "muscle";
    const groupNames = groupKey
      ? [...new Set(all.map((r) => r[groupKey]))].sort((a, b) => (a === "Other") - (b === "Other") || a.localeCompare(b))
      : [];
    if (this._filter !== "__all" && !groupNames.includes(this._filter)) this._filter = "__all";

    const heaviest = all.filter((r) => r.isWeight).sort((x, y) => y.main - x.main)[0];
    const hot = all.filter((r) => r.hot).length;
    const unit = heaviest?.unit || "kg";

    const hero = `
      <div class="hero">
        <div class="trophy"><ha-icon icon="mdi:trophy"></ha-icon></div>
        <div class="hero-t">
          <div class="big"><span data-count="${all.length}">0</span><small>records</small></div>
          <div class="hero-s">${groupKey ? `${groupNames.length} ${groupKey === "muscle" ? "muscle groups" : "equipment types"}` : "all exercises"}${hot ? ` · <span class="hot-t">${hot} at PR level recently</span>` : ""}</div>
        </div>
      </div>
      ${heaviest ? `
      <div class="stats">
        <div class="stat clickable" tabindex="0" data-eid="${esc(heaviest.eid)}"><div class="v">${this._num(heaviest.main, 1)} <small>${esc(unit)}</small></div><div class="l">Heaviest · ${esc(heaviest.name)}</div></div>
        ${this._bestE1rm(all)}
        <div class="stat"><div class="v">${this._num(all.filter((r) => r.isWeight).reduce((n, r) => n + r.main * (r.reps || 1), 0))} <small>${esc(unit)}</small></div><div class="l">PR set volume</div></div>
      </div>` : ""}`;

    const filter = groupKey && c.show_filter !== false && groupNames.length > 1 ? `
      <div class="filters" role="tablist">
        ${["__all", ...groupNames].map((g) => `
          <button class="f ${this._filter === g ? "on" : ""}" data-filter="${esc(g)}" role="tab" aria-selected="${this._filter === g}">${g === "__all" ? "All" : esc(g)}</button>`).join("")}
      </div>` : "";

    let shown = all.filter((r) => this._filter === "__all" || r[groupKey] === this._filter).sort(this._sortFn());
    if (c.max_items > 0) shown = shown.slice(0, c.max_items);

    let i = 0;
    const list = groupKey
      ? groupNames.map((g) => {
          const items = shown.filter((r) => r[groupKey] === g);
          if (!items.length) return "";
          return `
            <div class="section"><span class="dot"></span><span class="label" style="color:var(--hc-muted)">${esc(g)}</span><span class="count">${items.length}</span><span class="rule"></span></div>
            ${items.map((r) => this._row(r, i++)).join("")}`;
        }).join("")
      : `<div class="list">${shown.map((r) => this._row(r, i++)).join("")}</div>`;

    return `${this._header("mdi:trophy", c.title, "Best set per exercise")}${hero}${filter}${list}`;
  }

  _bestE1rm(all) {
    if (this._config.show_1rm === false) {
      const recent = all.filter((r) => r.last != null).sort((x, y) => x.last - y.last)[0];
      return `<div class="stat"><div class="v">${recent ? esc(relDay(recent.last)) : "–"}</div><div class="l">Last trained</div></div>`;
    }
    const best = all.filter((r) => r.e1rm).sort((x, y) => y.e1rm - x.e1rm)[0];
    if (!best) return `<div class="stat"><div class="v">–</div><div class="l">Best est. 1RM</div></div>`;
    return `<div class="stat clickable" tabindex="0" data-eid="${esc(best.eid)}"><div class="v">${this._num(best.e1rm, 1)} <small>${esc(best.unit)}</small></div><div class="l">Est. 1RM · ${esc(best.name)}</div></div>`;
  }

  _row(r, i) {
    const c = this._config;
    const meta = [];
    if (c.show_last_date !== false && r.last != null) meta.push(relDay(r.last));
    if (c.show_1rm !== false && r.e1rm && r.reps > 1) meta.push(`1RM ≈ ${this._num(r.e1rm, 1)} ${esc(r.unit)}`);
    return `
      <div class="pr rise clickable ${r.hot ? "hot" : ""}" tabindex="0" data-eid="${esc(r.eid)}" style="--i:${i}">
        <div class="pr-t">
          <div class="pr-n">
            <span class="pr-name">${esc(r.name)}</span>
            ${r.equip ? `<span class="pill">${esc(r.equip)}</span>` : ""}
            ${r.hot ? `<span class="flame" title="Matched PR recently"><ha-icon icon="mdi:fire"></ha-icon></span>` : ""}
          </div>
          ${meta.length ? `<div class="pr-m">${meta.join(" · ")}</div>` : ""}
        </div>
        <div class="pr-v">
          <span class="pr-w">${this._num(r.main, 2)}</span><span class="pr-u">${esc(r.unit)}</span>
          ${r.reps ? `<div class="pr-r">× ${r.reps} reps</div>` : ""}
        </div>
      </div>`;
  }

  _bind() {
    const root = this.shadowRoot;
    root.querySelectorAll("[data-filter]").forEach((b) =>
      b.addEventListener("click", () => { this._filter = b.dataset.filter; this._draw(); }));
    root.querySelectorAll("[data-eid]").forEach((el) => {
      const open = () => fireMoreInfo(this, el.dataset.eid);
      el.addEventListener("click", open);
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    });
  }

  static get css() {
    return `
      .hero { display: flex; align-items: center; gap: 14px; margin-bottom: 14px; }
      .trophy {
        width: 56px; height: 56px; border-radius: 16px; flex-shrink: 0; display: grid; place-items: center;
        --mdc-icon-size: 30px; color: #FFD43B;
        background: radial-gradient(circle at 30% 25%, color-mix(in srgb, #FFD43B 35%, transparent), color-mix(in srgb, #FFA94D 12%, transparent));
        box-shadow: inset 0 0 0 1px color-mix(in srgb, #FFD43B 35%, transparent), 0 6px 24px -6px color-mix(in srgb, #FFD43B 45%, transparent);
      }
      .hero-s { font-size: 12px; color: var(--hc-muted); margin-top: 4px; }
      .hot-t { color: #FF8A3D; font-weight: 600; }
      .stat small { font-size: 11px; font-weight: 600; color: var(--hc-muted); }
      .stat.clickable:hover { background: color-mix(in srgb, var(--hc-accent) 8%, transparent); }
      .filters { display: flex; gap: 6px; overflow-x: auto; margin: 16px -20px 4px; padding: 2px 20px; scrollbar-width: none; }
      .filters::-webkit-scrollbar { display: none; }
      .f { flex-shrink: 0; padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 600; color: var(--hc-muted); background: var(--hc-surface); box-shadow: inset 0 0 0 1px var(--hc-line); transition: all .15s; }
      .f:hover { color: var(--hc-text); }
      .f.on { color: var(--text-primary-color, #0b1d1c); background: var(--hc-accent); box-shadow: 0 4px 14px -4px color-mix(in srgb, var(--hc-accent) 70%, transparent); }
      .section .dot { width: 6px; height: 6px; box-shadow: none; }
      .pr { display: flex; align-items: center; gap: 12px; padding: 9px 10px; margin: 0 -10px; border-radius: 10px; transition: background .15s; }
      .pr:hover { background: var(--hc-surface); }
      .pr + .pr { box-shadow: 0 -1px 0 var(--hc-line); }
      .pr:hover + .pr, .pr + .pr:hover { box-shadow: none; }
      .pr-t { flex: 1; min-width: 0; }
      .pr-n { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .pr-name { font-size: 14px; font-weight: 550; }
      .pill { font-size: 10px; font-weight: 600; padding: 2px 7px; border-radius: 999px; color: var(--hc-muted); background: var(--hc-track); text-transform: capitalize; }
      .flame { --mdc-icon-size: 15px; color: #FF8A3D; display: inline-flex; filter: drop-shadow(0 0 6px #FF8A3D88); }
      .pr-m { font-size: 11px; color: var(--hc-muted); margin-top: 2px; }
      .pr-v { flex-shrink: 0; text-align: right; }
      .pr-w { font-size: 18px; font-weight: 750; color: var(--hc-accent); font-variant-numeric: tabular-nums; letter-spacing: -.3px; }
      .pr-u { font-size: 11px; color: var(--hc-muted); margin-left: 3px; font-weight: 600; }
      .pr-r { font-size: 11px; color: var(--hc-muted); }
      .pr.hot .pr-w { background: linear-gradient(90deg, var(--hc-accent), #FFD43B); -webkit-background-clip: text; background-clip: text; color: transparent; }
      @container (max-width: 340px) {
        .filters { margin: 14px -16px 4px; padding: 2px 16px; }
        .trophy { width: 46px; height: 46px; }
      }
    `;
  }
}

/* ============================================================ ACTIVITY CARD */

const dkey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const isOn = (st) => st && ["on", "true", "home", "yes"].includes(String(st.state).toLowerCase());

const fmtDuration = (min) => {
  const m = Math.round(Number(min) || 0);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
};

const timeAgo = (iso) => {
  if (!iso) return "";
  const diff = Math.max(0, Date.now() - new Date(iso).getTime());
  const d = Math.floor(diff / DAY);
  const h = Math.floor((diff % DAY) / 3600000);
  if (d === 0 && h === 0) return "just now";
  const parts = [];
  if (d) parts.push(`${d} ${d === 1 ? "day" : "days"}`);
  if (h || !d) parts.push(`${h} ${h === 1 ? "hour" : "hours"}`);
  return `${parts.join(", ")} ago`;
};

class HevyActivityCard extends HevyBaseCard {
  static get defaults() {
    return {
      title: "Activity",
      streak_entity: "sensor.hevy_current_streak",
      weekly_entity: "sensor.hevy_weekly_workout_count",
      total_entity: "sensor.hevy_workout_count",
      today_entity: "sensor.hevy_worked_out_today",
      history_entity: "sensor.hevy_last_workout_date",
      weekly_goal: 4,
      weeks: 16,
      first_day: "monday",
      show_header: true,
      show_week: true,
      show_heatmap: true,
    };
  }

  static getStubConfig() { return {}; }

  static getConfigForm() {
    return {
      schema: [
        { type: "grid", name: "", schema: [
          { name: "title", selector: { text: {} } },
          { name: "weekly_goal", selector: { number: { min: 0, max: 14, mode: "box" } } },
          { name: "weeks", selector: { number: { min: 4, max: 104, mode: "box" } } },
          { name: "first_day", selector: { select: { mode: "dropdown", options: [
            { value: "monday", label: "Monday" }, { value: "sunday", label: "Sunday" },
          ] } } },
        ] },
        { type: "grid", name: "", schema: [
          { name: "show_header", selector: { boolean: {} } },
          { name: "show_week", selector: { boolean: {} } },
          { name: "show_heatmap", selector: { boolean: {} } },
        ] },
        { type: "expandable", name: "", title: "Entities", schema: [
          { name: "streak_entity", selector: { entity: { domain: "sensor" } } },
          { name: "weekly_entity", selector: { entity: { domain: "sensor" } } },
          { name: "total_entity", selector: { entity: { domain: "sensor" } } },
          { name: "today_entity", selector: { entity: {} } },
          { name: "history_entity", selector: { entity: { domain: "sensor" } } },
        ] },
        { name: "accent_color", selector: { text: {} } },
      ],
      computeLabel: (s) => ({
        title: "Title", weekly_goal: "Weekly goal (0 = off)", weeks: "Weeks in heatmap", first_day: "Week starts on",
        show_header: "Show header", show_week: "Show this week", show_heatmap: "Show heatmap",
        streak_entity: "Current streak", weekly_entity: "Weekly workout count", total_entity: "Workout count",
        today_entity: "Worked out today", history_entity: "Last workout date (history)",
        accent_color: "Accent colour (CSS, optional)",
      })[s.name],
    };
  }

  _st(key) {
    const id = this._config[key];
    let st = this._hass.states[id];
    // The integration exposes "worked out today" as sensor or binary_sensor depending on version.
    if (!st && id && id.startsWith("sensor.")) st = this._hass.states[id.replace(/^sensor\./, "binary_sensor.")];
    return st;
  }

  _signature() {
    const ids = ["streak_entity", "weekly_entity", "total_entity", "today_entity", "history_entity"];
    return ids.map((k) => { const s = this._st(k); return s ? s.state + s.last_updated : "-"; }).join("|") + dkey(new Date());
  }

  _history() {
    const h = this._st("history_entity");
    const list = h?.attributes.workout_dates || [];
    const dates = new Set(list);
    const summaries = h?.attributes.workout_summaries || {};
    const first = h?.attributes.first_workout_date ? dkey(new Date(h.attributes.first_workout_date)) : list.length ? [...list].sort()[0] : null;
    return { dates, summaries, first };
  }

  _weekStart(d) {
    const x = startOfDay(d);
    const offset = this._config.first_day === "sunday" ? x.getDay() : (x.getDay() + 6) % 7;
    return addDays(x, -offset);
  }

  _weekStreak(dates) {
    // Consecutive weeks (including the current one, if it has a workout) with at least one workout.
    let wk = this._weekStart(new Date());
    const has = (start) => { for (let i = 0; i < 7; i++) if (dates.has(dkey(addDays(start, i)))) return true; return false; };
    if (!has(wk)) wk = addDays(wk, -7);
    let n = 0;
    while (has(wk) && n < 520) { n++; wk = addDays(wk, -7); }
    return n;
  }

  _body() {
    const c = this._config;
    const streakSt = this._st("streak_entity");
    if (!streakSt && !this._st("total_entity")) return this._header("mdi:fire", c.title) + this._missing(c.streak_entity);

    const streak = parseInt(streakSt?.state, 10) || 0;
    const weekly = parseInt(this._st("weekly_entity")?.state, 10) || 0;
    const total = parseInt(this._st("total_entity")?.state, 10) || 0;
    const todaySt = this._st("today_entity");
    const today = isOn(todaySt);
    const { dates, summaries, first } = this._history();
    const weekStreak = this._weekStreak(dates);
    const goal = Number(c.weekly_goal) || 0;

    const subtitle = today
      ? `<span class="ok">● Trained today</span>`
      : `<span class="muted-dot">○</span> No workout yet today`;

    const hero = `
      <div class="hero">
        <div class="flame ${streak > 0 ? "lit" : ""} clickable" tabindex="0" data-eid="${esc(streakSt?.entity_id || "")}">
          <ha-icon icon="${streak > 0 ? "mdi:fire" : "mdi:fire-off"}"></ha-icon>
        </div>
        <div class="hero-t">
          <div class="eyebrow">Day streak</div>
          <div class="big"><span data-count="${streak}">0</span><small>${streak === 1 ? "day" : "days"}</small></div>
          <div class="hero-s">${streak > 0 ? "Keep it going!" : weekStreak > 1 ? `${weekStreak} weeks in a row with a workout` : "Train today to start a streak"}</div>
        </div>
        ${goal ? this._goalRing(weekly, goal) : ""}
      </div>
      <div class="stats">
        <div class="stat clickable" tabindex="0" data-eid="${esc(this._st("weekly_entity")?.entity_id || "")}"><div class="v">${weekly}</div><div class="l">Last 7 days</div></div>
        <div class="stat"><div class="v">${weekStreak}</div><div class="l">Week streak</div></div>
        <div class="stat clickable" tabindex="0" data-eid="${esc(this._st("total_entity")?.entity_id || "")}"><div class="v">${this._num(total)}</div><div class="l">Total workouts</div></div>
      </div>`;

    return `${this._header("mdi:fire", c.title, subtitle, today ? "Done ✓" : "")}${hero}
      ${c.show_week !== false ? this._week(dates, summaries) : ""}
      ${c.show_heatmap !== false && dates.size ? this._heatmap(dates, summaries, first) : ""}`;
  }

  _goalRing(weekly, goal) {
    const r = 22, circ = 2 * Math.PI * r;
    const p = Math.min(1, weekly / goal);
    const done = weekly >= goal;
    return `
      <div class="goal ${done ? "done" : ""}" title="Weekly goal">
        <svg viewBox="0 0 56 56" aria-hidden="true">
          <circle cx="28" cy="28" r="${r}" fill="none" stroke="var(--hc-track)" stroke-width="5"/>
          <circle class="goal-arc" cx="28" cy="28" r="${r}" fill="none" stroke="var(--hc-accent)" stroke-width="5" stroke-linecap="round"
            stroke-dasharray="${p * circ} ${circ}" transform="rotate(-90 28 28)"/>
        </svg>
        <div class="goal-c">${done ? `<ha-icon icon="mdi:check-bold"></ha-icon>` : `<b>${weekly}</b><span>/${goal}</span>`}</div>
        <div class="goal-l">Goal</div>
      </div>`;
  }

  _week(dates, summaries) {
    const start = this._weekStart(new Date());
    const todayKey = dkey(new Date());
    const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    return `
      <div class="section"><span class="label">This week</span><span class="rule"></span></div>
      <div class="week">${days.map((d, i) => {
        const k = dkey(d);
        const on = dates.has(k);
        const isToday = k === todayKey;
        const future = k > todayKey;
        const s = summaries[k];
        const label = d.toLocaleDateString(this._locale, { weekday: "short" }).replace(".", "");
        return `
          <div class="day rise ${on ? "on" : ""} ${isToday ? "today" : ""} ${future ? "future" : ""}" style="--i:${i}" title="${esc(s ? `${s.title} · ${fmtDuration(s.duration_minutes)}` : k)}">
            <div class="day-l">${esc(label)}</div>
            <div class="day-b">${on ? `<ha-icon icon="mdi:check-bold"></ha-icon>` : `<span>${d.getDate()}</span>`}</div>
            <div class="day-t">${s ? esc(s.title) : ""}</div>
          </div>`;
      }).join("")}</div>`;
  }

  _heatmap(dates, summaries, first) {
    // Days flow left to right like the "This week" strip: each row holds two weeks (Mon–Sun, Mon–Sun),
    // oldest at the top, the current week at the bottom right.
    let weeks = Math.max(4, Math.min(104, Number(this._config.weeks) || 16));
    if (weeks % 2) weeks++;
    const todayKey = dkey(new Date());
    const thisWeek = this._weekStart(new Date());
    const start = addDays(thisWeek, -7 * (weeks - 1));
    const vols = Object.values(summaries).map((s) => Number(s.total_volume) || 0);
    const max = Math.max(1, ...vols);
    let count = 0;
    const cell = (day) => {
      const k = dkey(day);
      if (k > todayKey) return `<i class="c future"></i>`;
      if (first && k < first) return `<i class="c none" title="${esc(k)} · no data"></i>`;
      const today = k === todayKey ? " today" : "";
      if (!dates.has(k)) return `<i class="c${today}" title="${esc(k)}"></i>`;
      count++;
      const s = summaries[k];
      const v = s ? Number(s.total_volume) || 0 : max / 2;
      const lvl = Math.max(1, Math.ceil((v / max) * 4));
      return `<i class="c l${lvl}${today}" title="${esc(`${k}${s ? ` · ${s.title} · ${this._num(s.total_volume)} ${s.total_volume_unit || "kg"}` : ""}`)}"></i>`;
    };
    const week = (ws) => `<div class="wk">${Array.from({ length: 7 }, (_, d) => cell(addDays(ws, d))).join("")}</div>`;
    const labels = Array.from({ length: 7 }, (_, d) =>
      `<span>${esc(addDays(thisWeek, d).toLocaleDateString(this._locale, { weekday: "narrow" }))}</span>`).join("");
    const rows = [];
    for (let w = 0; w < weeks; w += 2) {
      const a = addDays(start, w * 7);
      const b = addDays(start, (w + 1) * 7);
      const month = a.getDate() <= 14 || w === 0 ? a.toLocaleDateString(this._locale, { month: "short" }).replace(".", "") : "";
      rows.push(`<div class="hrow"><span class="hm">${esc(month)}</span>${week(a)}${week(b)}</div>`);
    }
    return `
      <div class="section"><span class="label">Last ${weeks} weeks</span><span class="count">${count} workouts</span><span class="rule"></span></div>
      <div class="heat">
        <div class="hrow hlabels"><span class="hm"></span><div class="wk">${labels}</div><div class="wk">${labels}</div></div>
        ${rows.join("")}
      </div>
      <div class="heat-legend"><span>Less</span><i class="c"></i><i class="c l1"></i><i class="c l2"></i><i class="c l3"></i><i class="c l4"></i><span>More volume</span></div>`;
  }

  _bind() {
    this.shadowRoot.querySelectorAll("[data-eid]").forEach((el) => {
      if (!el.dataset.eid) return;
      const open = () => fireMoreInfo(this, el.dataset.eid);
      el.addEventListener("click", open);
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    });
  }

  static get css() {
    return `
      .ok { color: var(--hc-ready); font-weight: 600; }
      .muted-dot { color: var(--hc-faint); }
      .hero { display: flex; align-items: center; gap: 14px; margin-bottom: 14px; }
      .flame {
        width: 56px; height: 56px; border-radius: 16px; flex-shrink: 0; display: grid; place-items: center;
        --mdc-icon-size: 30px; color: var(--hc-muted); background: var(--hc-surface); box-shadow: inset 0 0 0 1px var(--hc-line);
      }
      .flame.lit {
        color: #FF8A3D;
        background: radial-gradient(circle at 30% 25%, color-mix(in srgb, #FF8A3D 40%, transparent), color-mix(in srgb, #FF5C6C 14%, transparent));
        box-shadow: inset 0 0 0 1px color-mix(in srgb, #FF8A3D 40%, transparent), 0 6px 24px -6px color-mix(in srgb, #FF8A3D 55%, transparent);
      }
      .animate .flame.lit ha-icon { animation: flicker 2.4s ease-in-out infinite; }
      @keyframes flicker { 0%,100% { transform: scale(1); } 50% { transform: scale(1.08) rotate(-3deg); } }
      @media (prefers-reduced-motion: reduce) { .flame.lit ha-icon { animation: none !important; } }
      .hero-t { flex: 1; min-width: 0; }
      .hero .big { margin-top: 2px; }
      .hero-s { font-size: 12px; color: var(--hc-muted); margin-top: 3px; }
      .goal { position: relative; width: 56px; flex-shrink: 0; text-align: center; }
      .goal svg { width: 56px; height: 56px; display: block; }
      .animate .goal-arc { animation: draw 1s cubic-bezier(.2,.8,.2,1) both; }
      @keyframes draw { from { stroke-dasharray: 0 999; } }
      .goal-c { position: absolute; top: 0; left: 0; width: 56px; height: 56px; display: grid; place-content: center; font-size: 14px; font-variant-numeric: tabular-nums; }
      .goal-c b { color: var(--hc-accent); font-weight: 750; }
      .goal-c span { font-size: 10px; color: var(--hc-muted); }
      .goal.done .goal-c { color: var(--hc-accent); --mdc-icon-size: 22px; }
      .goal-l { font-size: 10px; color: var(--hc-muted); text-transform: uppercase; letter-spacing: .6px; margin-top: 2px; }
      .week { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 6px; }
      .day { text-align: center; min-width: 0; }
      .day-l { font-size: 10px; text-transform: uppercase; letter-spacing: .5px; color: var(--hc-muted); margin-bottom: 5px; }
      .day-b {
        aspect-ratio: 1; max-width: 40px; margin: 0 auto; border-radius: 12px; display: grid; place-items: center;
        font-size: 12px; font-weight: 600; color: var(--hc-muted); background: var(--hc-surface); box-shadow: inset 0 0 0 1px var(--hc-line);
        --mdc-icon-size: 18px;
      }
      .day.on .day-b { color: color-mix(in srgb, var(--hc-accent) 22%, #06100f); background: linear-gradient(145deg, var(--hc-accent), var(--hc-accent-2)); box-shadow: 0 4px 14px -4px color-mix(in srgb, var(--hc-accent) 70%, transparent); }
      .day.today .day-b { box-shadow: inset 0 0 0 2px var(--hc-accent); }
      .day.today.on .day-b { box-shadow: 0 0 0 2px var(--hc-accent), 0 4px 14px -4px color-mix(in srgb, var(--hc-accent) 70%, transparent); }
      .day.today .day-l { color: var(--hc-accent); font-weight: 700; }
      .day.future .day-b { opacity: .45; }
      .day-t { font-size: 10px; color: var(--hc-muted); margin-top: 4px; min-height: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .heat { display: grid; gap: 4px; }
      .hrow { display: flex; align-items: center; gap: 10px; }
      .hm { width: 26px; flex-shrink: 0; font-size: 10px; color: var(--hc-muted); text-transform: capitalize; }
      .wk { flex: 1; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; min-width: 0; }
      .hlabels .wk span { font-size: 9px; text-align: center; color: var(--hc-muted); text-transform: uppercase; }
      .c.today { box-shadow: inset 0 0 0 1.5px var(--hc-accent); }
      .c { display: block; aspect-ratio: 1; border-radius: 4px; background: var(--hc-track); }
      .c.future { background: transparent; }
      .c.none { background: transparent; box-shadow: inset 0 0 0 1px var(--hc-line); }
      .c.l1 { background: color-mix(in srgb, var(--hc-accent) 35%, transparent); }
      .c.l2 { background: color-mix(in srgb, var(--hc-accent) 55%, transparent); }
      .c.l3 { background: color-mix(in srgb, var(--hc-accent) 78%, transparent); }
      .c.l4 { background: var(--hc-accent); box-shadow: 0 0 8px color-mix(in srgb, var(--hc-accent) 50%, transparent); }
      .heat-legend { display: flex; align-items: center; justify-content: flex-end; gap: 4px; margin-top: 8px; font-size: 10px; color: var(--hc-muted); }
      .heat-legend .c { width: 10px; }
      .heat-legend span { margin: 0 2px; }
      @container (max-width: 300px) { .goal { display: none; } .day-t { display: none; } .hm { display: none; } }
    `;
  }
}

/* ======================================================== LAST WORKOUT CARD */

class HevyLastWorkoutCard extends HevyBaseCard {
  static get defaults() {
    return {
      entity: "sensor.hevy_last_workout_summary",
      history_entity: "sensor.hevy_last_workout_date",
      next_entity: "sensor.hevy_next_workout",
      entity_prefix: "sensor.hevy_",
      show_header: true,
      show_compare: true,
      show_exercises: true,
      show_sets: true,
      show_next: true,
    };
  }

  static getStubConfig() { return { entity: "sensor.hevy_last_workout_summary" }; }

  static getConfigForm() {
    return {
      schema: [
        { name: "entity", required: true, selector: { entity: { domain: "sensor" } } },
        { name: "title", selector: { text: {} } },
        { type: "grid", name: "", schema: [
          { name: "show_header", selector: { boolean: {} } },
          { name: "show_compare", selector: { boolean: {} } },
          { name: "show_exercises", selector: { boolean: {} } },
          { name: "show_sets", selector: { boolean: {} } },
          { name: "show_next", selector: { boolean: {} } },
        ] },
        { type: "expandable", name: "", title: "Entities", schema: [
          { name: "history_entity", selector: { entity: { domain: "sensor" } } },
          { name: "next_entity", selector: { entity: { domain: "sensor" } } },
        ] },
        { name: "accent_color", selector: { text: {} } },
      ],
      computeLabel: (s) => ({
        entity: "Last workout summary sensor", title: "Title (default: workout name)",
        show_header: "Show header", show_compare: "Compare with previous session", show_exercises: "Show exercises",
        show_sets: "Show set bars", show_next: "Show next workout",
        history_entity: "Last workout date (history)", next_entity: "Next workout",
        accent_color: "Accent colour (CSS, optional)",
      })[s.name],
    };
  }

  _signature() {
    const s = this._hass.states[this._config.entity];
    const n = this._hass.states[this._config.next_entity];
    // Include the hour so "x hours ago" stays fresh.
    return (s ? s.state + s.last_updated : "missing") + (n ? n.state : "") + Math.floor(Date.now() / 3600000);
  }

  /** Previous session with the same title, from the history sensor. */
  _previous(a, title) {
    const sums = this._hass.states[this._config.history_entity]?.attributes.workout_summaries || {};
    const lastKey = a.date ? dkey(new Date(a.date)) : null;
    const keys = Object.keys(sums).filter((k) => k !== lastKey && sums[k].title === title).sort();
    return keys.length ? { date: keys[keys.length - 1], ...sums[keys[keys.length - 1]] } : null;
  }

  _prMap() {
    const prefix = this._config.entity_prefix || "sensor.hevy_";
    const entry = this._hass.states[this._config.entity]?.attributes.hevy_entry;
    const map = {};
    for (const [eid, st] of Object.entries(this._hass.states)) {
      if (st.attributes.personal_record_weight == null) continue;
      if (entry ? st.attributes.hevy_entry !== entry : !eid.startsWith(prefix)) continue;
      const name = st.attributes.exercise || String(st.attributes.friendly_name || "").replace(/^hevy\s+/i, "");
      map[name] = { eid, pr: Number(st.attributes.personal_record_weight), equip: st.attributes.equipment };
    }
    return map;
  }

  _delta(cur, prev, fmt) {
    if (prev == null || !isFinite(prev) || prev === 0) return "";
    const d = ((cur - prev) / prev) * 100;
    if (Math.abs(d) < 0.5) return `<span class="delta flat">= ${fmt(prev)}</span>`;
    return `<span class="delta ${d > 0 ? "up" : "down"}">${d > 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(1)}%</span>`;
  }

  _body() {
    const c = this._config;
    const st = this._hass.states[c.entity];
    if (!st) return this._header("mdi:dumbbell", c.title || "Last workout") + this._missing(c.entity);
    const a = st.attributes;
    if (!a.date) {
      return this._header("mdi:dumbbell", c.title || "Last workout") +
        `<div class="empty"><ha-icon icon="mdi:dumbbell"></ha-icon>No workouts yet</div>`;
    }

    const title = st.state;
    const when = new Date(a.date);
    const dateLabel = when.toLocaleDateString(this._locale, { weekday: "short", day: "numeric", month: "short" });
    const timeLabel = when.toLocaleTimeString(this._locale, { hour: "2-digit", minute: "2-digit" });
    const exercises = a.exercises || [];
    const sets = exercises.reduce((n, e) => n + (e.sets || []).length, 0);
    const reps = exercises.reduce((n, e) => n + (Number(e.total_reps) || 0), 0);
    const unit = a.total_volume_unit || "kg";
    const prev = c.show_compare !== false ? this._previous(a, title) : null;
    const prs = this._prMap();

    const head = this._header("mdi:dumbbell", c.title || title,
      `${esc(dateLabel)} · ${esc(timeLabel)} · ${esc(timeAgo(a.date))}`,
      exercises.length ? `${exercises.length} exercises` : "");

    const hero = `
      <div class="hero clickable" tabindex="0" data-eid="${esc(c.entity)}">
        <div>
          <div class="eyebrow">Volume</div>
          <div class="big"><span data-count="${Math.round(Number(a.total_volume) || 0)}" data-locale="${esc(this._locale || "")}">0</span><small>${esc(unit)}</small></div>
          ${prev ? `<div class="cmp">${this._delta(Number(a.total_volume), Number(prev.total_volume), (v) => this._num(v))}<span>vs ${esc(new Date(prev.date).toLocaleDateString(this._locale, { day: "numeric", month: "short" }))}</span></div>` : ""}
        </div>
        <div class="clock">
          <div class="eyebrow">Duration</div>
          <div class="dur">${esc(fmtDuration(a.duration_minutes))}</div>
          ${prev ? `<div class="cmp right">${this._delta(Number(a.duration_minutes), Number(prev.duration_minutes), (v) => fmtDuration(v))}</div>` : ""}
        </div>
      </div>
      <div class="stats">
        <div class="stat"><div class="v">${exercises.length || a.exercise_count || 0}</div><div class="l">Exercises</div></div>
        <div class="stat"><div class="v">${sets}</div><div class="l">Sets</div></div>
        <div class="stat"><div class="v">${this._num(reps)}</div><div class="l">Reps</div></div>
      </div>`;

    const list = c.show_exercises !== false && exercises.length ? `
      <div class="section"><span class="label">Exercises</span><span class="count">${exercises.length}</span><span class="rule"></span></div>
      ${exercises.map((e, i) => this._exercise(e, i, prs)).join("")}` : "";

    return `${head}${hero}${list}${c.show_next !== false ? this._next() : ""}`;
  }

  _exercise(e, i, prs) {
    const full = String(e.name || "");
    const m = full.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    const name = m ? m[1] : full;
    const equip = m ? m[2] : "";
    const ws = (e.sets || []).map((s) => Number(s.weight) || 0);
    const maxW = Math.max(0, ...ws);
    const pr = prs[full];
    const isPr = pr && maxW > 0 && maxW >= pr.pr;
    const bars = this._config.show_sets !== false && ws.some((w) => w > 0) ? `
      <div class="sets" aria-hidden="true">${(e.sets || []).map((s) => {
        const h = maxW ? Math.max(18, ((Number(s.weight) || 0) / maxW) * 100) : 30;
        return `<span class="set ${s.type && s.type !== "normal" ? `t-${esc(s.type)}` : ""}" style="height:${h}%" title="${esc(`${s.weight ?? "–"} ${s.weight_unit || ""} × ${s.reps ?? "–"}`)}"></span>`;
      }).join("")}</div>` : "";
    const best = String(e.best_set || "").split("×").map((x) => x.trim());
    return `
      <div class="ex rise ${pr ? "clickable" : ""}" style="--i:${i}" ${pr ? `tabindex="0" data-eid="${esc(pr.eid)}"` : ""}>
        <div class="ex-t">
          <div class="ex-n"><span class="ex-name">${esc(name)}</span>${equip ? `<span class="pill">${esc(equip)}</span>` : ""}${isPr ? `<span class="pr-badge" title="Matches your personal record"><ha-icon icon="mdi:trophy"></ha-icon>PR</span>` : ""}</div>
          <div class="ex-m">${(e.sets || []).length} sets · ${e.total_reps ?? 0} reps</div>
        </div>
        ${bars}
        <div class="ex-best">
          <div class="ex-w">${esc(best[0] || "–")}</div>
          ${best[1] ? `<div class="ex-r">× ${esc(best[1])}</div>` : ""}
        </div>
      </div>`;
  }

  _next() {
    const n = this._hass.states[this._config.next_entity];
    if (!n || !n.state || ["unknown", "unavailable"].includes(n.state)) return "";
    const a = n.attributes;
    const preview = (a.exercises_preview || []).map((x) => String(x).replace(/\s*\([^)]*\)\s*$/, ""));
    return `
      <div class="next clickable" tabindex="0" data-eid="${esc(n.entity_id)}">
        <div class="next-i"><ha-icon icon="mdi:calendar-arrow-right"></ha-icon></div>
        <div class="next-t">
          <div class="eyebrow">Up next</div>
          <div class="next-n">${esc(n.state)}</div>
          ${preview.length ? `<div class="next-p">${esc(preview.slice(0, 4).join(" · "))}${preview.length > 4 ? ` +${preview.length - 4}` : ""}</div>` : ""}
        </div>
        <ha-icon class="next-c" icon="mdi:chevron-right"></ha-icon>
      </div>`;
  }

  _bind() {
    this.shadowRoot.querySelectorAll("[data-eid]").forEach((el) => {
      const open = () => fireMoreInfo(this, el.dataset.eid);
      el.addEventListener("click", open);
      el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    });
  }

  static get css() {
    return `
      .hero { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
      .hero .big { margin-top: 4px; }
      .clock { text-align: right; }
      .dur { font-size: 22px; font-weight: 700; color: var(--hc-accent); margin-top: 6px; font-variant-numeric: tabular-nums; white-space: nowrap; }
      .cmp { display: flex; align-items: center; gap: 6px; margin-top: 6px; font-size: 11px; color: var(--hc-muted); }
      .cmp.right { justify-content: flex-end; }
      .delta { font-weight: 700; padding: 2px 7px; border-radius: 999px; }
      .delta.up { color: var(--hc-ready); background: color-mix(in srgb, var(--hc-ready) 13%, transparent); }
      .delta.down { color: var(--hc-soon); background: color-mix(in srgb, var(--hc-soon) 13%, transparent); }
      .delta.flat { color: var(--hc-muted); background: var(--hc-track); }
      .ex { display: flex; align-items: center; gap: 12px; padding: 9px 10px; margin: 0 -10px; border-radius: 10px; transition: background .15s; }
      .ex + .ex { box-shadow: 0 -1px 0 var(--hc-line); }
      .ex.clickable:hover { background: var(--hc-surface); box-shadow: none; }
      .ex-t { flex: 1; min-width: 0; }
      .ex-n { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .ex-name { font-size: 14px; font-weight: 550; }
      .pill { font-size: 10px; font-weight: 600; padding: 2px 7px; border-radius: 999px; color: var(--hc-muted); background: var(--hc-track); }
      .pr-badge { display: inline-flex; align-items: center; gap: 3px; font-size: 10px; font-weight: 700; padding: 2px 7px 2px 5px; border-radius: 999px; color: #FFD43B; background: color-mix(in srgb, #FFD43B 15%, transparent); --mdc-icon-size: 12px; }
      .ex-m { font-size: 11px; color: var(--hc-muted); margin-top: 2px; }
      .sets { display: flex; align-items: flex-end; gap: 3px; height: 26px; flex-shrink: 0; }
      .set { width: 6px; border-radius: 2px; background: linear-gradient(180deg, var(--hc-accent), var(--hc-accent-2)); opacity: .9; transform-origin: bottom; }
      .animate .set { animation: up .6s cubic-bezier(.2,.8,.2,1) both; animation-delay: calc(var(--i, 0) * 40ms); }
      @keyframes up { from { transform: scaleY(0); } }
      .set.t-warmup { background: var(--hc-recovering); }
      .set.t-failure { background: var(--hc-soon); }
      .set.t-dropset { background: var(--hc-overdue); }
      .ex-best { flex-shrink: 0; text-align: right; min-width: 64px; }
      .ex-w { font-size: 15px; font-weight: 750; color: var(--hc-accent); font-variant-numeric: tabular-nums; white-space: nowrap; }
      .ex-r { font-size: 11px; color: var(--hc-muted); }
      .next {
        display: flex; align-items: center; gap: 12px; margin-top: 16px; padding: 12px; border-radius: 14px;
        background: linear-gradient(110deg, color-mix(in srgb, var(--hc-accent) 14%, transparent), transparent 75%);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--hc-accent) 22%, transparent);
      }
      .next-i { width: 36px; height: 36px; border-radius: 10px; display: grid; place-items: center; flex-shrink: 0; color: var(--hc-accent); background: color-mix(in srgb, var(--hc-accent) 16%, transparent); --mdc-icon-size: 20px; }
      .next-t { flex: 1; min-width: 0; }
      .next-n { font-size: 15px; font-weight: 700; margin-top: 2px; }
      .next-p { font-size: 11px; color: var(--hc-muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .next-c { color: var(--hc-faint); --mdc-icon-size: 20px; }
      @container (max-width: 340px) { .sets { display: none; } }
    `;
  }
}

/* ============================================================ WORKOUT CARD */

const SET_TYPE_LABEL = { warmup: "W", failure: "F", dropset: "D" };
const SET_TYPE_ORDER = ["normal", "warmup", "failure", "dropset"];
const RPE_CHOICES = [6, 7, 7.5, 8, 8.5, 9, 9.5, 10];

const mmss = (sec) => {
  sec = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
};
const parseDuration = (txt) => {
  const t = String(txt).trim();
  if (!t) return null;
  if (t.includes(":")) {
    const parts = t.split(":").map((x) => parseInt(x, 10) || 0);
    return parts.reduce((acc, p) => acc * 60 + p, 0);
  }
  const n = parseInt(t, 10);
  return isFinite(n) ? n : null;
};

class HevyWorkoutCard extends HevyBaseCard {
  static get defaults() {
    return {
      entity: "sensor.hevy_active_workout",
      show_header: true,
      test_mode: false,
      show_previous: true,
      weight_step: 0,           // 0 = 2.5 kg / 5 lbs
    };
  }

  static getStubConfig() { return { entity: "sensor.hevy_active_workout", test_mode: true }; }

  static getConfigForm() {
    return {
      schema: [
        { name: "entity", required: true, selector: { entity: { domain: "sensor" } } },
        { name: "title", selector: { text: {} } },
        { type: "grid", name: "", schema: [
          { name: "test_mode", selector: { boolean: {} } },
          { name: "show_previous", selector: { boolean: {} } },
          { name: "show_header", selector: { boolean: {} } },
          { name: "weight_step", selector: { number: { min: 0, max: 20, step: 0.25, mode: "box" } } },
        ] },
        { name: "accent_color", selector: { text: {} } },
      ],
      computeLabel: (s) => ({
        entity: "Active workout sensor", title: "Title",
        test_mode: "Test mode (nothing is sent to Hevy)", show_previous: "Show previous session",
        show_header: "Show header", weight_step: "Weight step (0 = 2.5 kg / 5 lbs)",
        accent_color: "Accent colour (CSS, optional)",
      })[s.name],
    };
  }

  constructor() {
    super();
    this._ui = { open: null, rpe: null, confirm: null, busy: false, toast: null };
    this._pending = new Map();   // "ei:si" -> {changes, timer}
    this._buzzed = null;
  }

  connectedCallback() {
    this._tick = setInterval(() => this._tickClock(), 500);
  }

  disconnectedCallback() {
    clearInterval(this._tick);
    this._flushAll();
  }

  get _st() {
    const states = this._hass?.states || {};
    if (states[this._config.entity]) return states[this._config.entity];
    // Renamed device (e.g. sensor.hevy_workout_active_workout): find the sensor by its attributes.
    // Only when exactly one exists; with several accounts set entity explicitly.
    const ids = Object.keys(states).filter((k) => k.startsWith("sensor.") && k.endsWith("_active_workout") && Array.isArray(states[k].attributes.routines));
    return ids.length === 1 ? states[ids[0]] : undefined;
  }
  get _session() { return this._st?.attributes.session || null; }

  _signature() {
    const st = this._st;
    if (!st) return "missing";
    const s = st.attributes.session;
    return [st.state, s ? `${s.id}:${s.revision}` : "", JSON.stringify(st.attributes.routines || []),
      JSON.stringify(st.attributes.last_result || null), JSON.stringify(this._ui)].join("|");
  }

  _update(force) {
    // Never re-render under the user's fingers: wait until typing and pending edits are done.
    const focused = this.shadowRoot.activeElement;
    if (!force && (this._pending.size || (focused && focused.tagName === "INPUT"))) { this._deferred = true; return; }
    this._deferred = false;
    super._update(force);
  }

  _redraw() { this._sig = null; this._update(true); }

  /* ----------------------------------------------------------- services */

  async _call(service, data = {}) {
    try {
      const entry = this._st?.attributes.config_entry_id;
      await this._hass.callService("hevy_to_ha", service, entry ? { config_entry_id: entry, ...data } : data);
      return true;
    } catch (err) {
      this._ui.toast = err?.message || String(err);
      this._redraw();
      return false;
    }
  }

  _queue(ei, si, changes) {
    const key = `${ei}:${si}`;
    const entry = this._pending.get(key) || { changes: {}, timer: null };
    Object.assign(entry.changes, changes);
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => this._flush(key), 700);
    this._pending.set(key, entry);
  }

  async _flush(key) {
    const entry = this._pending.get(key);
    if (!entry) return;
    clearTimeout(entry.timer);
    this._pending.delete(key);
    const [ei, si] = key.split(":").map(Number);
    await this._call("update_set", { exercise: ei, set: si, ...entry.changes });
    if (!this._pending.size && this._deferred) this._update(false);
  }

  async _flushAll() {
    await Promise.all([...this._pending.keys()].map((k) => this._flush(k)));
  }

  /* ----------------------------------------------------------- clock */

  _tickClock() {
    const root = this.shadowRoot;
    const s = this._session;
    if (!s || !root) return;
    const el = root.querySelector("[data-elapsed]");
    if (el) el.textContent = mmss((Date.now() - new Date(s.started_at)) / 1000);
    const rest = s.rest;
    const r = root.querySelector("[data-rest]");
    if (rest && r) {
      const left = (new Date(rest.ends_at) - Date.now()) / 1000;
      r.textContent = left > 0 ? mmss(Math.ceil(left)) : "Go!";
      const ring = root.querySelector("[data-ring]");
      if (ring) {
        const total = Math.max(1, Number(rest.seconds) || 1);
        ring.style.strokeDashoffset = String(100 - Math.max(0, Math.min(100, (left / total) * 100)));
      }
      if (left <= 0 && this._buzzed !== rest.ends_at) {
        this._buzzed = rest.ends_at;
        navigator.vibrate?.([180, 90, 180]);
        root.querySelector(".rest")?.classList.add("over");
      }
    }
  }

  /* ----------------------------------------------------------- render */

  _body() {
    const c = this._config;
    const st = this._st;
    if (!st) return this._header("mdi:weight-lifter", c.title || "Workout") + this._missing(c.entity);
    const toast = this._ui.toast ? `<div class="toast" data-act="toast">${esc(this._ui.toast)}<ha-icon icon="mdi:close"></ha-icon></div>` : "";
    return (this._session ? this._active(st) : this._idle(st)) + toast;
  }

  _idle(st) {
    const c = this._config;
    const a = st.attributes;
    const routines = a.routines || [];
    const res = a.last_result;
    const recent = res && res.finished_at && Date.now() - new Date(res.finished_at) < 6 * 3600 * 1000;
    const banner = recent ? `
      <div class="result ${res.test_mode ? "test" : ""}">
        <ha-icon icon="${res.test_mode ? "mdi:flask-outline" : "mdi:check-circle"}"></ha-icon>
        <div><b>${esc(res.title)}</b> ${res.test_mode ? "test run finished – nothing was sent to Hevy" : "saved to Hevy"}
        <span>${res.sets} ${res.sets === 1 ? "set" : "sets"}</span></div>
      </div>` : "";
    const list = routines.length ? routines.map((r, i) => `
      <button class="routine rise" style="--i:${i}" data-act="start" data-id="${esc(r.id)}" ${this._ui.busy ? "disabled" : ""}>
        <div class="r-t"><div class="r-n">${esc(r.title)}</div><div class="r-m">${r.exercises} exercises</div></div>
        <span class="play"><ha-icon icon="mdi:play"></ha-icon></span>
      </button>`).join("")
      : `<div class="empty"><ha-icon icon="mdi:clipboard-text-outline"></ha-icon>No routines yet. Create one in the Hevy app.</div>`;
    return `
      ${this._header("mdi:weight-lifter", c.title || "Workout", "Choose a routine to start", c.test_mode ? "Test mode" : "")}
      ${banner}
      <div class="section"><span class="label">Routines</span><span class="count">${routines.length}</span><span class="rule"></span>
        <button class="refresh ${this._ui.busy ? "spin" : ""}" data-act="refresh" title="Fetch routines from Hevy" aria-label="Refresh routines"><ha-icon icon="mdi:refresh"></ha-icon></button></div>
      <div class="routines">${list}</div>`;
  }

  _active(st) {
    const c = this._config;
    const s = this._session;
    const p = st.attributes.progress || { done: 0, total: 0 };
    const pct = p.total ? (p.done / p.total) * 100 : 0;
    const cur = s.current || null;
    const open = this._ui.open ?? (cur ? cur[0] : 0);
    const head = this._header("mdi:weight-lifter", c.title || s.title,
      `<span data-elapsed>${mmss((Date.now() - new Date(s.started_at)) / 1000)}</span> · ${p.done}/${p.total} sets`,
      s.test_mode ? "Test mode" : "");
    const err = s.last_error ? `<div class="warn">Sending failed: ${esc(s.last_error)}. Check the Hevy app before trying again – finishing again first checks whether Hevy already has it.</div>` : "";
    return `
      ${head}
      <div class="track prog"><span class="fill" style="width:${pct}%"></span></div>
      ${this._rest(s)}
      ${err}
      <div class="exs">${s.exercises.map((ex, ei) => this._exerciseBlock(s, ex, ei, open === ei, cur)).join("")}</div>
      ${this._footer(s, p)}`;
  }

  _rest(s) {
    const rest = s.rest;
    if (!rest) return "";
    const left = Math.max(0, (new Date(rest.ends_at) - Date.now()) / 1000);
    const total = Math.max(1, Number(rest.seconds) || 1);
    const off = 100 - Math.min(100, (left / total) * 100);
    return `
      <div class="rest">
        <svg class="ring" viewBox="0 0 36 36" aria-hidden="true">
          <circle cx="18" cy="18" r="15.9" pathLength="100" class="ring-bg"></circle>
          <circle cx="18" cy="18" r="15.9" pathLength="100" class="ring-fg" data-ring style="stroke-dashoffset:${off}"></circle>
        </svg>
        <div class="rest-t">
          <div class="eyebrow">Rest</div>
          <div class="rest-v" data-rest>${left > 0 ? mmss(Math.ceil(left)) : "Go!"}</div>
          ${rest.next ? `<div class="rest-n">Next: ${esc(rest.next)}</div>` : ""}
        </div>
        <div class="rest-b">
          <button class="pillbtn" data-act="rest" data-d="-15">−15</button>
          <button class="pillbtn" data-act="rest" data-d="15">+15</button>
          <button class="pillbtn strong" data-act="skip">Skip</button>
        </div>
      </div>`;
  }

  _exerciseBlock(s, ex, ei, open, cur) {
    const done = ex.sets.filter((x) => x.done).length;
    const full = String(ex.title || "");
    const m = full.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    const name = m ? m[1] : full;
    const equip = m ? m[2] : "";
    const isCur = cur && cur[0] === ei;
    const complete = done === ex.sets.length;
    const dots = ex.sets.map((x) => `<span class="sd ${x.done ? "on" : ""}"></span>`).join("");
    const head = `
      <button class="ex-h" data-act="open" data-ei="${ei}" aria-expanded="${open}">
        <span class="ex-i ${complete ? "ok" : isCur ? "cur" : ""}">${complete ? `<ha-icon icon="mdi:check"></ha-icon>` : ei + 1}</span>
        <span class="ex-t">
          <span class="ex-n">${esc(name)}${equip ? `<span class="pill">${esc(equip)}</span>` : ""}${ex.superset_id != null ? `<span class="pill ss">Superset</span>` : ""}</span>
          <span class="ex-m">${done}/${ex.sets.length} sets${ex.rest_seconds ? ` · rest ${mmss(ex.rest_seconds)}` : ""}</span>
        </span>
        <span class="dots">${dots}</span>
        <ha-icon class="chev" icon="mdi:chevron-${open ? "up" : "down"}"></ha-icon>
      </button>`;
    if (!open) return `<div class="ex ${isCur ? "is-cur" : ""}">${head}</div>`;
    const fields = ex.fields || ["weight", "reps"];
    const labels = fields.map((f) => `<span>${esc(this._fieldLabel(s, ex, f))}</span>`).join("");
    const rows = ex.sets.map((set, si) => this._setRow(s, ex, ei, set, si, cur)).join("");
    return `
      <div class="ex open ${isCur ? "is-cur" : ""}">
        ${head}
        ${ex.notes ? `<div class="notes">${esc(ex.notes)}</div>` : ""}
        <div class="grid-h" style="--n:${fields.length}"><span>Set</span>${labels}<span>${fields.includes("reps") ? "RPE" : ""}</span><span></span></div>
        ${rows}
        <button class="add" data-act="add" data-ei="${ei}"><ha-icon icon="mdi:plus"></ha-icon>Add set</button>
      </div>`;
  }

  _fieldLabel(s, ex, f) {
    return { weight: s.weight_unit || "kg", reps: "Reps", duration_seconds: "Time", distance: ex.distance_unit || s.distance_unit || "km" }[f] || f;
  }

  _fmtField(f, v) {
    if (v == null || v === "") return "";
    if (f === "duration_seconds") return mmss(v);
    return String(Math.round(Number(v) * 100) / 100);
  }

  _setRow(s, ex, ei, set, si, cur) {
    const fields = ex.fields || ["weight", "reps"];
    const isCur = cur && cur[0] === ei && cur[1] === si;
    const workIdx = ex.sets.slice(0, si + 1).filter((x) => x.type !== "warmup").length;
    const badge = SET_TYPE_LABEL[set.type] || String(workIdx);
    const pend = this._pending.get(`${ei}:${si}`)?.changes || {};
    const val = (f) => (f in pend ? pend[f] : set[f]);
    const inputs = fields.map((f) => `
      <div class="step">
        <button class="sb" data-act="step" data-ei="${ei}" data-si="${si}" data-f="${f}" data-d="-1" aria-label="Less" ${set.done ? "disabled" : ""}>−</button>
        <input inputmode="${f === "duration_seconds" ? "text" : "decimal"}" data-ei="${ei}" data-si="${si}" data-f="${f}"
          value="${esc(this._fmtField(f, val(f)))}" placeholder="–" ${set.done ? "disabled" : ""} aria-label="${esc(this._fieldLabel(s, ex, f))}">
        <button class="sb" data-act="step" data-ei="${ei}" data-si="${si}" data-f="${f}" data-d="1" aria-label="More" ${set.done ? "disabled" : ""}>+</button>
      </div>`).join("");
    const hasReps = fields.includes("reps");
    const rpeOpen = this._ui.rpe === `${ei}:${si}`;
    const meta = [
      this._config.show_previous !== false && set.previous ? `Last time ${esc(set.previous)}` : "",
      set.target ? `Target ${esc(set.target)} reps` : "",
    ].filter(Boolean).join(" · ");
    return `
      <div class="set-row ${set.done ? "done" : ""} ${isCur ? "cur" : ""}" style="--n:${fields.length}">
        <button class="badge t-${esc(set.type)}" data-act="type" data-ei="${ei}" data-si="${si}" title="Set type: ${esc(set.type)}" ${set.done ? "disabled" : ""}>${esc(badge)}</button>
        ${inputs}
        ${hasReps ? `<button class="rpe ${set.rpe != null ? "on" : ""}" data-act="rpe" data-ei="${ei}" data-si="${si}">${set.rpe != null ? esc(set.rpe) : "RPE"}</button>` : `<span></span>`}
        <button class="check ${set.done ? "on" : ""}" data-act="${set.done ? "undo" : "done"}" data-ei="${ei}" data-si="${si}" aria-label="${set.done ? "Undo set" : "Complete set"}">
          <ha-icon icon="mdi:check-bold"></ha-icon>
        </button>
      </div>
      ${meta ? `<div class="meta">${meta}</div>` : ""}
      ${rpeOpen ? `<div class="rpe-pick">${RPE_CHOICES.map((v) => `<button class="chipbtn ${Number(set.rpe) === v ? "on" : ""}" data-act="rpe-set" data-ei="${ei}" data-si="${si}" data-v="${v}">${v}</button>`).join("")}
        <button class="chipbtn" data-act="rpe-set" data-ei="${ei}" data-si="${si}" data-v="">–</button>
        ${ex.sets.length > 1 && !set.done ? `<button class="chipbtn danger" data-act="remove" data-ei="${ei}" data-si="${si}">Remove set</button>` : ""}</div>` : ""}`;
  }

  _footer(s, p) {
    const cf = this._ui.confirm;
    if (cf === "finish") {
      return `
        <div class="confirm">
          <div>${s.test_mode ? `Finish the test run? <b>Nothing is sent to Hevy.</b>` : `Send <b>${p.done} completed sets</b> to Hevy? Workouts can only be deleted in the Hevy app.`}</div>
          <div class="cbtns"><button class="btn ghost" data-act="back">Back</button><button class="btn primary" data-act="finish-yes" ${this._ui.busy ? "disabled" : ""}>${s.test_mode ? "Finish test" : "Send to Hevy"}</button></div>
        </div>`;
    }
    if (cf === "cancel") {
      return `
        <div class="confirm danger">
          <div>Discard this workout? Nothing is sent to Hevy.</div>
          <div class="cbtns"><button class="btn ghost" data-act="back">Back</button><button class="btn dangerbtn" data-act="cancel-yes">Discard</button></div>
        </div>`;
    }
    return `
      <div class="foot">
        <button class="btn ghost" data-act="cancel">Discard</button>
        <button class="btn primary" data-act="finish" ${p.done ? "" : "disabled"}><ha-icon icon="mdi:flag-checkered"></ha-icon>Finish</button>
      </div>`;
  }

  /* ----------------------------------------------------------- events */

  _setFromDom(ei, si) {
    return this._session?.exercises?.[ei]?.sets?.[si];
  }

  _step(input, f, dir) {
    const s = this._session;
    const ex = s.exercises[Number(input.dataset.ei)];
    let step = 1;
    if (f === "weight") step = Number(this._config.weight_step) || (s.weight_unit === "lbs" ? 5 : 2.5);
    if (f === "duration_seconds") step = 15;
    if (f === "distance") step = ex.distance_unit === "m" ? 10 : 0.1;
    const cur = f === "duration_seconds" ? parseDuration(input.value) : parseFloat(String(input.value).replace(",", "."));
    let next = (isFinite(cur) && cur != null ? cur : 0) + dir * step;
    next = Math.max(0, Math.round(next * 100) / 100);
    if (f === "reps" || f === "duration_seconds") next = Math.round(next);
    input.value = this._fmtField(f, next);
    this._queue(Number(input.dataset.ei), Number(input.dataset.si), { [f]: next });
  }

  _bind() {
    const root = this.shadowRoot;
    root.querySelectorAll("input[data-f]").forEach((inp) => {
      inp.addEventListener("focus", () => inp.select());
      inp.addEventListener("change", () => {
        const f = inp.dataset.f;
        const raw = inp.value.trim();
        let v = null;
        if (raw !== "") {
          v = f === "duration_seconds" ? parseDuration(raw) : parseFloat(raw.replace(",", "."));
          if (!isFinite(v) || v < 0) { inp.value = ""; v = null; }
          else if (f === "reps") v = Math.round(v);
        }
        this._queue(Number(inp.dataset.ei), Number(inp.dataset.si), { [f]: v });
      });
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter") inp.blur(); });
      inp.addEventListener("blur", () => { if (this._deferred && !this._pending.size) this._update(false); });
    });
    root.querySelectorAll("[data-act]").forEach((el) => el.addEventListener("click", (e) => this._act(el, e)));
  }

  async _act(el, e) {
    const d = el.dataset;
    const ei = d.ei != null ? Number(d.ei) : null;
    const si = d.si != null ? Number(d.si) : null;
    switch (d.act) {
      case "toast": this._ui.toast = null; return this._redraw();
      case "refresh":
        this._ui.busy = true; this._redraw();
        await this._call("refresh_routines");
        this._ui.busy = false;
        return this._redraw();
      case "start":
        this._ui.busy = true; this._redraw();
        await this._call("start_workout", { routine_id: d.id, test_mode: !!this._config.test_mode });
        this._ui = { ...this._ui, busy: false, open: null, rpe: null, confirm: null };
        return this._redraw();
      case "open":
        this._ui.open = this._ui.open === ei || (this._ui.open == null && this._session?.current?.[0] === ei) ? -1 : ei;
        this._ui.rpe = null;
        return this._redraw();
      case "step": {
        const inp = el.parentElement.querySelector("input");
        return this._step(inp, d.f, Number(d.d));
      }
      case "type": {
        const set = this._setFromDom(ei, si);
        const next = SET_TYPE_ORDER[(SET_TYPE_ORDER.indexOf(set?.type || "normal") + 1) % SET_TYPE_ORDER.length];
        await this._flushAll();
        return this._call("update_set", { exercise: ei, set: si, type: next });
      }
      case "rpe":
        this._ui.rpe = this._ui.rpe === `${ei}:${si}` ? null : `${ei}:${si}`;
        return this._redraw();
      case "rpe-set":
        this._ui.rpe = null;
        await this._flushAll();
        await this._call("update_set", { exercise: ei, set: si, rpe: d.v === "" ? null : Number(d.v) });
        return this._redraw();
      case "remove":
        this._ui.rpe = null;
        await this._flushAll();
        return this._call("remove_set", { exercise: ei, set: si });
      case "done":
        await this._flushAll();
        this._ui.rpe = null;
        if (await this._call("complete_set", { exercise: ei, set: si })) {
          this._ui.open = null; // follow the next set
          this._redraw();
        }
        return;
      case "undo":
        return this._call("uncomplete_set", { exercise: ei, set: si });
      case "add":
        await this._flushAll();
        return this._call("add_set", { exercise: ei });
      case "rest": return this._call("adjust_rest", { seconds: Number(d.d) });
      case "skip": return this._call("skip_rest");
      case "finish": case "cancel":
        await this._flushAll();
        this._ui.confirm = d.act; return this._redraw();
      case "back": this._ui.confirm = null; return this._redraw();
      case "finish-yes":
        this._ui.busy = true; this._redraw();
        await this._call("finish_workout");
        this._ui = { ...this._ui, busy: false, confirm: null, open: null };
        return this._redraw();
      case "cancel-yes":
        await this._call("cancel_workout");
        this._ui = { ...this._ui, confirm: null, open: null };
        return this._redraw();
    }
  }

  getCardSize() { return 8; }

  static get css() {
    return `
      .routines { display: grid; gap: 8px; }
      .refresh { width: 26px; height: 26px; border-radius: 8px; display: grid; place-items: center; color: var(--hc-muted); --mdc-icon-size: 16px; }
      .refresh:hover { color: var(--hc-accent); background: var(--hc-track); }
      .refresh.spin ha-icon { animation: spin 1s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }
      .routine {
        display: flex; align-items: center; gap: 12px; width: 100%; text-align: left; padding: 12px 12px 12px 14px; border-radius: 14px;
        background: var(--hc-surface); box-shadow: inset 0 0 0 1px var(--hc-line); transition: background .15s, box-shadow .15s;
      }
      .routine:hover { background: color-mix(in srgb, var(--hc-accent) 9%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--hc-accent) 30%, transparent); }
      .routine:disabled { opacity: .5; cursor: progress; }
      .r-t { flex: 1; min-width: 0; }
      .r-n { font-size: 15px; font-weight: 650; }
      .r-m { font-size: 11px; color: var(--hc-muted); margin-top: 2px; }
      .play { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; color: #0b1d1c; background: var(--hc-accent); --mdc-icon-size: 20px; flex-shrink: 0; }
      .result { display: flex; gap: 10px; align-items: center; padding: 12px; border-radius: 12px; font-size: 13px;
        color: var(--hc-ready); background: color-mix(in srgb, var(--hc-ready) 11%, transparent); }
      .result.test { color: var(--hc-recovering); background: color-mix(in srgb, var(--hc-recovering) 11%, transparent); }
      .result b { color: var(--hc-text); }
      .result span { color: var(--hc-muted); margin-left: 4px; }
      .prog { height: 6px; margin: -6px 0 14px; }
      .rest {
        display: flex; align-items: center; gap: 14px; padding: 12px 14px; border-radius: 16px; margin-bottom: 12px;
        background: linear-gradient(110deg, color-mix(in srgb, var(--hc-accent) 18%, transparent), color-mix(in srgb, var(--hc-accent) 4%, transparent));
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--hc-accent) 30%, transparent);
      }
      .rest.over { animation: pulse 1s ease-in-out infinite; }
      @keyframes pulse { 50% { box-shadow: inset 0 0 0 2px var(--hc-accent); } }
      .ring { width: 54px; height: 54px; flex-shrink: 0; transform: rotate(-90deg); }
      .ring circle { fill: none; stroke-width: 3.2; }
      .ring-bg { stroke: var(--hc-track); }
      .ring-fg { stroke: var(--hc-accent); stroke-linecap: round; stroke-dasharray: 100; transition: stroke-dashoffset .5s linear; }
      .rest-t { flex: 1; min-width: 0; }
      .rest-v { font-size: 28px; font-weight: 750; letter-spacing: -.5px; font-variant-numeric: tabular-nums; line-height: 1.1; }
      .rest-n { font-size: 11px; color: var(--hc-muted); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .rest-b { display: flex; flex-direction: column; gap: 4px; }
      .pillbtn { font-size: 12px; font-weight: 650; padding: 5px 10px; border-radius: 999px; background: var(--hc-track); font-variant-numeric: tabular-nums; }
      .pillbtn.strong { color: #0b1d1c; background: var(--hc-accent); }
      .exs { display: grid; gap: 8px; }
      .ex { border-radius: 14px; background: var(--hc-surface); box-shadow: inset 0 0 0 1px var(--hc-line); overflow: hidden; }
      .ex.is-cur { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--hc-accent) 35%, transparent); }
      .ex.open { padding-bottom: 8px; }
      .ex-h { display: flex; align-items: center; gap: 10px; width: 100%; text-align: left; padding: 10px 12px; }
      .ex-i { width: 26px; height: 26px; border-radius: 8px; display: grid; place-items: center; flex-shrink: 0; font-size: 12px; font-weight: 700;
        color: var(--hc-muted); background: var(--hc-track); --mdc-icon-size: 16px; }
      .ex-i.cur { color: var(--hc-accent); background: color-mix(in srgb, var(--hc-accent) 16%, transparent); }
      .ex-i.ok { color: #0b1d1c; background: var(--hc-accent); }
      .ex-t { flex: 1; min-width: 0; display: block; }
      .ex-n { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 14px; font-weight: 600; }
      .ex-m { display: block; font-size: 11px; color: var(--hc-muted); margin-top: 2px; }
      .pill { font-size: 10px; font-weight: 600; padding: 2px 7px; border-radius: 999px; color: var(--hc-muted); background: var(--hc-track); }
      .pill.ss { color: var(--hc-overdue); background: color-mix(in srgb, var(--hc-overdue) 14%, transparent); }
      .dots { display: flex; gap: 3px; flex-shrink: 0; }
      .sd { width: 6px; height: 6px; border-radius: 50%; background: var(--hc-track); }
      .sd.on { background: var(--hc-accent); }
      .chev { color: var(--hc-faint); --mdc-icon-size: 20px; flex-shrink: 0; }
      .notes { margin: -2px 12px 8px; font-size: 12px; color: var(--hc-muted); font-style: italic; }
      .grid-h, .set-row { display: grid; grid-template-columns: 30px repeat(var(--n), minmax(0, 1fr)) 44px 40px; gap: 6px; align-items: center; padding: 0 10px; }
      .grid-h { font-size: 10px; font-weight: 700; letter-spacing: .5px; text-transform: uppercase; color: var(--hc-faint); margin-bottom: 4px; }
      .grid-h span { text-align: center; }
      .set-row { padding-top: 5px; padding-bottom: 3px; border-radius: 10px; margin: 0 4px; padding-left: 6px; padding-right: 6px; transition: background .2s; }
      .set-row.cur { background: color-mix(in srgb, var(--hc-accent) 9%, transparent); }
      .set-row.done { background: color-mix(in srgb, var(--hc-ready) 8%, transparent); }
      .badge { width: 28px; height: 28px; border-radius: 8px; font-size: 12px; font-weight: 750; background: var(--hc-track); font-variant-numeric: tabular-nums; }
      .badge.t-warmup { color: var(--hc-recovering); background: color-mix(in srgb, var(--hc-recovering) 15%, transparent); }
      .badge.t-failure { color: var(--hc-soon); background: color-mix(in srgb, var(--hc-soon) 15%, transparent); }
      .badge.t-dropset { color: var(--hc-overdue); background: color-mix(in srgb, var(--hc-overdue) 15%, transparent); }
      .step { display: flex; align-items: center; height: 34px; border-radius: 10px; background: var(--hc-track); min-width: 0; }
      .step input {
        flex: 1; min-width: 0; width: 100%; height: 100%; border: 0; background: none; color: var(--hc-text); text-align: center;
        font: inherit; font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; padding: 0; outline: none;
      }
      .step input:focus { background: color-mix(in srgb, var(--hc-accent) 12%, transparent); border-radius: 6px; }
      .step input:disabled { color: var(--hc-text); opacity: .85; }
      .sb { width: 26px; height: 100%; flex-shrink: 0; font-size: 17px; font-weight: 600; color: var(--hc-muted); border-radius: 10px; }
      .sb:hover:not(:disabled) { color: var(--hc-accent); }
      .sb:disabled { opacity: 0; pointer-events: none; }
      .rpe { height: 34px; border-radius: 10px; font-size: 11px; font-weight: 700; color: var(--hc-faint); background: var(--hc-track); }
      .rpe.on { font-size: 13px; color: var(--hc-almost); background: color-mix(in srgb, var(--hc-almost) 15%, transparent); }
      .check { width: 38px; height: 34px; border-radius: 10px; display: grid; place-items: center; color: var(--hc-faint);
        background: var(--hc-track); --mdc-icon-size: 18px; transition: background .2s, color .2s, transform .1s; }
      .check:active { transform: scale(.94); }
      .set-row.cur .check { color: var(--hc-accent); box-shadow: inset 0 0 0 1.5px var(--hc-accent); }
      .check.on { color: #0b1d1c; background: var(--hc-ready); box-shadow: none !important; }
      .meta { padding: 0 14px 2px 46px; font-size: 10.5px; color: var(--hc-faint); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .rpe-pick { display: flex; flex-wrap: wrap; gap: 6px; padding: 6px 14px 4px 46px; }
      .chipbtn { min-width: 34px; font-size: 12px; font-weight: 650; padding: 6px 9px; border-radius: 999px; background: var(--hc-track); }
      .chipbtn.on { color: #0b1d1c; background: var(--hc-almost); }
      .chipbtn.danger { color: var(--hc-soon); margin-left: auto; }
      .add { display: flex; align-items: center; justify-content: center; gap: 6px; width: calc(100% - 20px); margin: 8px 10px 0; padding: 8px; border-radius: 10px;
        font-size: 12px; font-weight: 650; color: var(--hc-muted); box-shadow: inset 0 0 0 1px dashed; border: 1px dashed var(--hc-line); --mdc-icon-size: 16px; }
      .add:hover { color: var(--hc-accent); border-color: color-mix(in srgb, var(--hc-accent) 40%, transparent); }
      .foot, .cbtns { display: flex; gap: 8px; margin-top: 14px; }
      .btn { flex: 1; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 44px; border-radius: 12px;
        font-size: 14px; font-weight: 700; --mdc-icon-size: 18px; }
      .btn.primary { flex: 2; color: #0b1d1c; background: var(--hc-accent); }
      .btn.primary:disabled { opacity: .4; cursor: not-allowed; }
      .btn.ghost { color: var(--hc-muted); background: var(--hc-track); }
      .btn.dangerbtn { flex: 2; color: #fff; background: var(--hc-soon); }
      .confirm { margin-top: 14px; padding: 14px; border-radius: 14px; font-size: 13px; line-height: 1.45;
        background: color-mix(in srgb, var(--hc-accent) 9%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--hc-accent) 28%, transparent); }
      .confirm.danger { background: color-mix(in srgb, var(--hc-soon) 9%, transparent); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--hc-soon) 28%, transparent); }
      .confirm .cbtns { margin-top: 10px; }
      .warn { margin-bottom: 12px; }
      .toast { display: flex; align-items: center; gap: 8px; justify-content: space-between; margin-top: 12px; padding: 10px 12px; border-radius: 12px;
        font-size: 12px; color: var(--hc-soon); background: color-mix(in srgb, var(--hc-soon) 12%, transparent); cursor: pointer; --mdc-icon-size: 16px; }
      @container (max-width: 360px) {
        .grid-h, .set-row { grid-template-columns: 26px repeat(var(--n), minmax(0, 1fr)) 38px 34px; gap: 4px; }
        .sb { width: 22px; }
        .check { width: 34px; }
        .meta, .rpe-pick { padding-left: 38px; }
        .dots { display: none; }
      }
    `;
  }
}

/* --------------------------------------------------------------- register */

const CARDS = [
  ["hevy-muscle-recovery-card", HevyMuscleRecoveryCard, "Hevy Muscle Recovery", "Recovery status per muscle group with a readiness ring and 'train next' suggestions."],
  ["hevy-weekly-volume-card", HevyWeeklyVolumeCard, "Hevy Weekly Volume", "Weekly training volume per muscle group, with expandable exercise breakdown."],
  ["hevy-personal-records-card", HevyPersonalRecordsCard, "Hevy Personal Records", "All personal records grouped by muscle, with estimated 1RM and filter chips."],
  ["hevy-activity-card", HevyActivityCard, "Hevy Activity", "Streak, weekly goal, this week's sessions and a training heatmap."],
  ["hevy-live-workout-card", HevyWorkoutCard, "Hevy Live Workout", "Train from your Hevy routines: log sets, reps and RPE with a rest timer, then send the workout to Hevy."],
  ["hevy-last-workout-card", HevyLastWorkoutCard, "Hevy Last Workout", "Your last session with volume, duration, comparison, exercises and what's up next."],
];

window.customCards = window.customCards || [];
for (const [tag, cls, name, description] of CARDS) {
  if (!customElements.get(tag)) customElements.define(tag, cls);
  if (!window.customCards.some((c) => c.type === tag)) {
    window.customCards.push({ type: tag, name, description, preview: true, documentationURL: "https://github.com/poudenes/Hevy-To-HA" });
  }
}

console.info(
  `%c HEVY-CARDS %c v${VERSION} `,
  "color:#0b1d1c;background:#4ECDC4;font-weight:700;border-radius:4px 0 0 4px;padding:2px 4px",
  "color:#4ECDC4;background:#1c2125;border-radius:0 4px 4px 0;padding:2px 4px"
);
