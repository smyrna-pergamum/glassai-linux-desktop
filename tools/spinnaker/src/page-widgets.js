// Studio page "Widgets": pick widgets for the desktop, set their options,
// remove them. Previews show real data in the active theme.
import * as store from './store.js';
import { applyTheme } from './themevars.js';
import { esc } from './components.js';
import { icon } from './icons.js';
import { t } from './i18n.js';
import { syncOverlays } from './overlays.js';
import { WIDGETS, WIDGET_IDS, defaultOpts, loadWidget, widgetHTML } from './deskwidgets.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const previews = new Map(); // type|opts -> result, so re-renders do not refetch

const newId = () => Math.random().toString(36).slice(2, 9);
const tv = (v) => { const k = 'dwv.' + v; const s = t(k); return s === k ? v : s; };
const optKey = (type, opts) => `${type}|${JSON.stringify({ ...defaultOpts(type), ...opts })}`;

function optionsHTML(w) {
  const spec = WIDGETS[w.type].options;
  if (!spec) return '';
  const o = { ...defaultOpts(w.type), ...w.opts };
  return Object.entries(spec).map(([name, values]) => {
    const multi = Array.isArray(o[name]);
    if (multi) {
      return `<div class="dw-opt"><small>${esc(t('dwo.' + name))}</small><div class="chips">${values.map((v) =>
        `<button class="chip ${o[name].includes(v) ? 'on' : ''}" data-w="${w.id}" data-opt="${name}" data-v="${esc(v)}">${esc(tv(v))}</button>`).join('')}</div></div>`;
    }
    return `<label class="dw-opt"><small>${esc(t('dwo.' + name))}</small><select data-w="${w.id}" data-opt="${name}">${values.map((v) =>
      `<option value="${esc(v)}" ${o[name] === v ? 'selected' : ''}>${esc(tv(v))}</option>`).join('')}</select></label>`;
  }).join('');
}

export function widgetsPage(el, ctx) {
  const cfg = store.get();
  const list = cfg.deskWidgets || [];
  const theme = store.findTheme(cfg.applied || cfg.themeId);
  const count = (type) => list.filter((w) => w.type === type).length;
  el.innerHTML = `
    <header class="phead"><div><h2>${esc(t('nav.widgets'))}</h2><p>${esc(t('dw.intro'))}</p></div></header>
    <section class="card form">
      <label class="row toggle"><span class="lbl"><b>${esc(t('desk.unlock'))}</b><small>${esc(t('desk.unlockHint'))}</small></span><input type="checkbox" data-unlock ${cfg.layoutUnlocked ? 'checked' : ''}><i class="sw"></i></label>
      ${[['clock', 'clock'], ['widgets', 'layout-dashboard'], ['weather', 'cloud-sun']].map(([k, ic]) => `<label class="row toggle"><span class="lbl"><b>${icon(ic, 16)} ${esc(t('mod.' + k))}</b><small>${esc(t('mod.' + k + 'Hint'))}</small></span><input type="checkbox" data-mod="${k}" ${cfg.modules[k]?.on ? 'checked' : ''}><i class="sw"></i></label>`).join('')}
    </section>
    ${list.length ? `<section class="card list dw-mine">
      <h3>${icon('monitor', 18)}${esc(t('dw.onDesktop'))}</h3>
      ${list.map((w) => `<div class="li dw-li">
        <span class="li-ic">${icon(WIDGETS[w.type]?.ic || 'square', 20)}</span>
        <span class="li-txt"><b>${esc(t('dw.' + w.type))}</b>${optionsHTML(w)}</span>
        <span class="li-act"><button class="ib danger" data-remove="${w.id}" aria-label="${esc(t('dw.remove'))}">${icon('trash-2', 16)}</button></span>
      </div>`).join('')}
    </section>` : ''}
    <section class="dw-gallery sp-root">
      ${WIDGET_IDS.map((type) => `<div class="card dw-card">
        <div class="dw-pv" data-pv="${type}" style="height:${WIDGETS[type].size[1]}px">${widgetHTML(type, previews.get(optKey(type, {})))}</div>
        <div class="dw-meta"><div><b>${esc(t('dw.' + type))}</b><small class="muted">${esc(t('dw.' + type + 'Hint'))}</small></div>
          <button class="btn ${count(type) ? '' : 'primary'}" data-add="${type}">${icon(count(type) ? 'plus' : 'monitor-up', 16)}${esc(t(count(type) ? 'dw.addAnother' : 'dw.add'))}</button></div>
      </div>`).join('')}
    </section>
    <p class="muted small">${esc(t('dw.sources'))}</p>`;

  applyTheme($('.dw-gallery', el), theme);
  const mountPv = (type) => WIDGETS[type].mount?.($(`[data-pv="${type}"] .dw`, el), defaultOpts(type));
  WIDGET_IDS.forEach((type) => { if (previews.has(optKey(type, {}))) mountPv(type); });
  const save = (next) => { store.save({ deskWidgets: next }); syncOverlays(store.get(), ctx.overlaysOn()); };

  $('[data-unlock]', el).addEventListener('change', (e) => store.save({ layoutUnlocked: e.target.checked }));
  $$('[data-mod]', el).forEach((c) => c.addEventListener('change', () => {
    if (c.checked) ctx.activate();
    store.save({ modules: { [c.dataset.mod]: { on: c.checked } } });
    syncOverlays(store.get(), ctx.overlaysOn());
  }));
  $$('[data-add]', el).forEach((b) => b.addEventListener('click', () => {
    const type = b.dataset.add;
    ctx.activate();
    save([...(store.get().deskWidgets || []), { id: newId(), type, opts: defaultOpts(type), x: null, y: null }]);
    ctx.toast(t('dw.added').replace('{name}', esc(t('dw.' + type))));
    ctx.rerender();
  }));
  $$('[data-remove]', el).forEach((b) => b.addEventListener('click', () => {
    save((store.get().deskWidgets || []).filter((w) => w.id !== b.dataset.remove));
    ctx.rerender();
  }));
  const setOpt = (id, name, value) => {
    save((store.get().deskWidgets || []).map((w) => (w.id === id ? { ...w, opts: { ...defaultOpts(w.type), ...w.opts, [name]: value } } : w)));
    ctx.rerender();
  };
  $$('select[data-opt]', el).forEach((s) => s.addEventListener('change', () => setOpt(s.dataset.w, s.dataset.opt, s.value)));
  $$('button[data-opt]', el).forEach((b) => b.addEventListener('click', () => {
    const w = (store.get().deskWidgets || []).find((x) => x.id === b.dataset.w);
    if (!w) return;
    const cur = { ...defaultOpts(w.type), ...w.opts }[b.dataset.opt];
    const next = cur.includes(b.dataset.v) ? cur.filter((v) => v !== b.dataset.v) : [...cur, b.dataset.v];
    if (next.length) setOpt(w.id, b.dataset.opt, next);
  }));

  // Fill the previews with live data, a few at a time.
  WIDGET_IDS.forEach(async (type) => {
    const k = optKey(type, {});
    if (previews.has(k)) return;
    const res = await loadWidget(type, {}, store.get());
    previews.set(k, res);
    const slot = $(`[data-pv="${type}"]`, el);
    if (slot && slot.isConnected) { slot.innerHTML = widgetHTML(type, res); mountPv(type); }
  });
}
