/*!
 * Hevy Cards for Home Assistant
 * Lovelace cards for the ha-hevy-tracker integration:
 *   custom:hevy-muscle-recovery-card
 *   custom:hevy-weekly-volume-card
 *   custom:hevy-personal-records-card
 * https://github.com/poudenes/Hevy-Cards-HA
 */
const VERSION = "1.0.0";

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
      radial-gradient(120% 70% at 100% 0%, color-mix(in srgb, var(--hc-accent) 13%, transparent), transparent 62%);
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
  @container (max-width: 340px) {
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
      ${c.show_summary !== false ? this._summary(ready, total, counts) : ""}
      ${c.show_suggestions !== false ? this._suggestions(muscles) : ""}
      ${c.layout === "grid" ? this._grid(muscles) : this._list(muscles)}`;
  }

  _summary(ready, total, counts) {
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

    const legend = RECOVERY_CATS.filter((k) => counts[k.key]).map((k) => `
      <div class="lg" style="--c:${k.color}"><span class="dot"></span><span class="lg-l">${k.label}</span><b>${counts[k.key]}</b></div>`).join("");

    return `
      <div class="summary">
        <div class="ring">
          <svg viewBox="0 0 100 100" aria-hidden="true">
            <circle cx="50" cy="50" r="${r}" fill="none" stroke="var(--hc-track)" stroke-width="9"/>
            ${segs}
          </svg>
          <div class="ring-c">
            <div class="ring-v"><span data-count="${ready}" data-locale="${esc(this._locale || "")}">0</span><span class="of">/${total}</span></div>
            <div class="ring-l">ready</div>
          </div>
        </div>
        <div class="legend">${legend}</div>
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
    this.shadowRoot.querySelector(".summary")?.addEventListener("click", () => fireMoreInfo(this, this._config.entity));
  }

  static get css() {
    return `
      .summary { display: flex; align-items: center; gap: 20px; padding: 14px; border-radius: 16px; background: var(--hc-surface); box-shadow: inset 0 0 0 1px var(--hc-line); cursor: pointer; }
      .ring { position: relative; width: 112px; height: 112px; flex-shrink: 0; }
      .ring svg { width: 100%; height: 100%; overflow: visible; }
      .ring .seg { filter: drop-shadow(0 0 4px color-mix(in srgb, currentColor 0%, transparent)); }
      .animate .ring .seg { animation: draw 1s cubic-bezier(.2,.8,.2,1) both; }
      @keyframes draw { from { stroke-dasharray: 0 999; } }
      .ring-c { position: absolute; inset: 0; display: grid; place-content: center; text-align: center; }
      .ring-v { font-size: 28px; font-weight: 750; letter-spacing: -1px; line-height: 1; font-variant-numeric: tabular-nums; }
      .ring-v .of { font-size: 14px; font-weight: 600; color: var(--hc-muted); letter-spacing: 0; }
      .ring-l { font-size: 11px; color: var(--hc-muted); text-transform: uppercase; letter-spacing: .6px; margin-top: 3px; }
      .legend { flex: 1; display: grid; gap: 6px; min-width: 0; }
      .lg { display: flex; align-items: center; gap: 8px; font-size: 12px; }
      .lg .dot { box-shadow: none; }
      .lg-l { flex: 1; color: var(--hc-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .lg b { font-variant-numeric: tabular-nums; font-weight: 700; }
      .next { margin-top: 16px; }
      .chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
      .chip-d { font-weight: 500; opacity: .75; font-size: 11px; }
      .row { display: grid; grid-template-columns: 96px 1fr 76px; align-items: center; gap: 10px; padding: 5px 0; }
      .row .name { font-size: 13px; color: var(--hc-muted); text-align: right; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .row.due .name { color: var(--hc-text); font-weight: 600; }
      .row .fill { box-shadow: 0 0 12px color-mix(in srgb, var(--c) 55%, transparent); }
      .row .when { font-size: 12px; color: var(--hc-muted); text-align: right; font-variant-numeric: tabular-nums; }
      .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; margin-top: 16px; }
      .tile { display: flex; align-items: center; gap: 10px; padding: 10px; border-radius: 12px; background: var(--hc-surface); box-shadow: inset 0 0 0 1px var(--hc-line); }
      .tile.due { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c) 45%, transparent); background: color-mix(in srgb, var(--c) 7%, transparent); }
      .tile svg { width: 40px; height: 40px; flex-shrink: 0; }
      .tile text { font-size: 10px; font-weight: 700; fill: var(--hc-text); }
      .tile-t { min-width: 0; }
      .tile-n { font-size: 13px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .tile-s { font-size: 11px; color: var(--ct); }
      @container (max-width: 340px) {
        .summary { gap: 14px; }
        .ring { width: 92px; height: 92px; }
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
      .groups { display: grid; gap: 2px; }
      .grp { border-radius: 10px; transition: background .2s; }
      .grp.open { background: var(--hc-surface); box-shadow: inset 0 0 0 1px var(--hc-line); }
      .bar { width: 100%; display: grid; grid-template-columns: 18px 88px 1fr auto auto auto; align-items: center; gap: 10px; padding: 7px 6px; text-align: left; border-radius: 10px; }
      button.bar:hover { background: var(--hc-surface); }
      .rank { font-size: 11px; color: var(--hc-faint); font-variant-numeric: tabular-nums; text-align: right; }
      .gname { font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .bar .track { height: 12px; border-radius: 6px; }
      .bar .fill { background: linear-gradient(90deg, var(--hc-accent-2), var(--hc-accent)); box-shadow: 0 0 14px color-mix(in srgb, var(--hc-accent) 40%, transparent); }
      .grp:nth-child(n+4) .bar .fill { opacity: .8; }
      .gval { font-size: 13px; font-weight: 650; font-variant-numeric: tabular-nums; text-align: right; min-width: 48px; }
      .gshare { font-size: 11px; color: var(--hc-muted); font-variant-numeric: tabular-nums; min-width: 30px; text-align: right; }
      .chev { --mdc-icon-size: 18px; color: var(--hc-faint); transition: transform .2s; }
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
        title: "Title", entity_prefix: "Entity prefix", group_by: "Group by", sort: "Sort by",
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
    return Object.keys(this._hass.states).filter((e) => {
      if (!e.startsWith(prefix) || exclude.has(e)) return false;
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
      const full = String(a.friendly_name || eid).replace(/^hevy\s+/i, "");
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

/* --------------------------------------------------------------- register */

const CARDS = [
  ["hevy-muscle-recovery-card", HevyMuscleRecoveryCard, "Hevy Muscle Recovery", "Recovery status per muscle group with a readiness ring and 'train next' suggestions."],
  ["hevy-weekly-volume-card", HevyWeeklyVolumeCard, "Hevy Weekly Volume", "Weekly training volume per muscle group, with expandable exercise breakdown."],
  ["hevy-personal-records-card", HevyPersonalRecordsCard, "Hevy Personal Records", "All personal records grouped by muscle, with estimated 1RM and filter chips."],
];

window.customCards = window.customCards || [];
for (const [tag, cls, name, description] of CARDS) {
  if (!customElements.get(tag)) customElements.define(tag, cls);
  if (!window.customCards.some((c) => c.type === tag)) {
    window.customCards.push({ type: tag, name, description, preview: true, documentationURL: "https://github.com/poudenes/Hevy-Cards-HA" });
  }
}

console.info(
  `%c HEVY-CARDS %c v${VERSION} `,
  "color:#0b1d1c;background:#4ECDC4;font-weight:700;border-radius:4px 0 0 4px;padding:2px 4px",
  "color:#4ECDC4;background:#1c2125;border-radius:0 4px 4px 0;padding:2px 4px"
);
