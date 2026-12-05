// Stili della barra: vivono nello Shadow DOM, quindi non toccano il sito e il sito non tocca loro.
export const styles = `
:host { all: initial; }
* { box-sizing: border-box; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; }
button { font: inherit; cursor: pointer; }

/* temi: chiaro (card bianche) e scuro; la barra resta scura in entrambi */
.lc { --bg: #fff; --fg: #111; --muted: #555; --line: #eee; --line-soft: #f2f2f2; --hover: #f7f7f7; --input: #ccc; --focus: #111;
  --tag-bg: #f3f4f6; --tag-fg: #374151; --warn-bg: #fef3c7; --warn-fg: #92400e; --prog-bg: #dbeafe; --prog-fg: #1e40af; --ok-bg: #27ee6d; --ok-fg: #06331a; }
.lc.theme-dark { --bg: #1c1c1f; --fg: #f4f4f5; --muted: #a1a1aa; --line: #2e2e33; --line-soft: #27272a; --hover: #26262b; --input: #3f3f46; --focus: #f4f4f5;
  --tag-bg: #2e2e33; --tag-fg: #d4d4d8; --warn-bg: #422006; --warn-fg: #fcd34d; --prog-bg: #172554; --prog-fg: #93c5fd; --ok-bg: #27ee6d; --ok-fg: #06331a; }
button:focus-visible, textarea:focus-visible, input:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }

.layer { position: absolute; top: 0; left: 0; width: 0; height: 0; }

.highlight { position: absolute; pointer-events: none; border: 2px solid var(--c); background: color-mix(in srgb, var(--c) 8%, transparent); border-radius: 4px; }

/* pin piccolo per non coprire la pagina: cresce al passaggio del mouse e quando è aperto; l'area cliccabile resta 28px */
.pin { position: absolute; width: 20px; height: 20px; margin: -20px 0 0 0; padding: 0; border: 1.5px solid #fff;
  border-radius: 10px 10px 10px 2px; background: var(--c); color: #111; font-size: 10px; font-weight: 700; line-height: 1;
  box-shadow: 0 1px 4px rgb(0 0 0 / .3); transform-origin: 0 100%; transition: transform .12s ease; }
.pin::before { content: ""; position: absolute; inset: -5px; }
.pin:hover, .pin[aria-expanded="true"] { transform: scale(1.4); }
@media (prefers-reduced-motion: reduce) { .pin { transition: none; } }
.pin.in_progress { outline: 2px dashed var(--c); outline-offset: 2px; }
.pin.resolved, .pin.dismissed { opacity: .45; }
.pin.deletable { cursor: not-allowed; }
.pin.deletable:hover { background: #b91c1c; }

.cursor { position: absolute; pointer-events: none; transition: transform .08s linear; }
.cursor svg { display: block; margin: -3px 0 0 -3px; filter: drop-shadow(0 1px 1.5px rgb(0 0 0 / .22)); }
.cursor .label { position: absolute; left: 14px; top: 16px; padding: 2px 8px; border-radius: 10px; background: var(--c);
  color: #111; font-size: 12px; font-weight: 500; white-space: nowrap; }

.cursor.agent { transition: transform .5s cubic-bezier(.2,.8,.2,1); }
.cursor.agent .label { left: 14px; top: 16px; animation: lc-pulse 1.6s ease-in-out infinite; }
@keyframes lc-pulse { 50% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--c) 25%, transparent); } }
@media (prefers-reduced-motion: reduce) { .cursor.agent, .cursor.agent .label { transition: none; animation: none; } }

.card { position: absolute; width: 320px; background: var(--bg); color: var(--fg); border-radius: 12px;
  box-shadow: 0 8px 32px rgb(0 0 0 / .18), 0 0 0 1px rgb(0 0 0 / .06); font-size: 14px; line-height: 1.45; }
.card header { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 6px 6px 12px; border-bottom: 1px solid var(--line); }
.card .title { display: flex; align-items: center; gap: 6px; font-size: 13px; }
.card .title .tag { margin-left: 0; }
.actions { display: flex; gap: 2px; }
.btn.icon { padding: 6px; display: inline-flex; align-items: center; justify-content: center; }
.card .btn.icon { border-color: transparent; color: var(--muted); }
.card .btn.icon:hover { background: var(--hover); color: var(--fg); }
.card .btn.icon.on { color: var(--ok-fg); background: var(--ok-bg); }
.card .body { max-height: 300px; overflow: auto; padding: 4px 12px; }
.msg { display: flex; gap: 8px; padding: 10px 0; }
.msg + .msg { border-top: 1px solid var(--line-soft); }
.msg-main { flex: 1; min-width: 0; }
.who { display: flex; align-items: center; gap: 6px; min-height: 22px; font-weight: 600; font-size: 13px; flex-wrap: wrap; }
.who time { font-weight: 400; color: var(--muted); font-size: 12px; }
.text { margin-top: 2px; white-space: pre-wrap; word-break: break-word; }
.avatar.sm { width: 22px; height: 22px; margin: 0; border: 0; flex: none; font-size: 9px; }

/* azioni del messaggio: compaiono al passaggio del mouse, sempre visibili sugli schermi touch */
.menu { position: relative; margin-left: auto; }
.menu > .btn { opacity: 0; padding: 2px 4px; }
.msg:hover .menu > .btn, .menu:focus-within > .btn, .menu.open > .btn { opacity: 1; }
@media (hover: none) { .menu > .btn { opacity: 1; } }
.menu-list { position: fixed; z-index: 1; min-width: 140px; padding: 4px; background: var(--bg); border-radius: 10px;
  box-shadow: 0 8px 24px rgb(0 0 0 / .18), 0 0 0 1px rgb(0 0 0 / .06); }
.menu-list button { display: block; width: 100%; text-align: left; padding: 6px 10px; border: 0; border-radius: 6px; background: none; color: var(--fg); font-size: 13px; font-weight: 400; }
.menu-list button:hover { background: var(--hover); }
.menu-list button.danger { color: #dc2626; }

/* casella di scrittura: una riga che cresce, invio dentro la casella */
.compose { flex: 1; min-width: 0; }
.reply { padding: 10px 12px; border-top: 1px solid var(--line); }
.new { display: flex; gap: 8px; align-items: flex-start; padding: 10px 12px; }
.new > .avatar { margin-top: 8px; }
.field { position: relative; }
textarea { display: block; width: 100%; min-height: 38px; max-height: 160px; resize: none; padding: 9px 10px; border: 1px solid var(--input); border-radius: 10px;
  font-size: 14px; line-height: 1.4; color: var(--fg); background: var(--bg); }
textarea.with-send { padding-right: 40px; }
.send { position: absolute; right: 5px; bottom: 5px; width: 28px; height: 28px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 50%;
  background: var(--fg); color: var(--bg); }
.send:disabled { opacity: .25; cursor: default; }
.chip { padding: 2px 8px; border: 1px solid var(--line); border-radius: 999px; background: none; color: var(--muted); font-size: 12px; }
.chip:hover:not(:disabled) { color: var(--fg); border-color: var(--input); }
.chip:disabled { opacity: .5; cursor: default; }
.row { display: flex; gap: 8px; justify-content: flex-end; align-items: center; margin-top: 6px; }
.compose .row:has(.chip) { justify-content: flex-start; }
.row .hint { margin-right: auto; white-space: nowrap; }
.btn { padding: 6px 12px; border-radius: 8px; border: 1px solid var(--input); background: var(--bg); color: var(--fg); font-size: 13px; }
.btn.primary { background: var(--fg); border-color: var(--fg); color: var(--bg); }
.btn.ghost { border-color: transparent; }
.btn:disabled { opacity: .4; cursor: default; }
.hint { font-size: 12px; color: var(--muted); }

.dock { position: fixed; }
.bar { display: flex; align-items: center; gap: 4px; padding: 6px; background: #111; color: #fff; border-radius: 14px;
  box-shadow: 0 8px 24px rgb(0 0 0 / .25), 0 0 0 1px rgb(255 255 255 / .08); font-size: 13px; }
.bar .btn { background: transparent; color: #fff; border-color: transparent; display: inline-flex; align-items: center; }
.bar .btn.icon { padding: 6px; }
.bar .btn[aria-pressed="true"] { background: #fff; color: #111; }
.bar .btn:focus-visible { outline-color: #fff; }
.bar.mini { padding: 4px; border-radius: 50%; }
.bar.mini .btn { position: relative; padding: 9px; border-radius: 50%; cursor: pointer; touch-action: none; }
.bar kbd { margin-left: 4px; padding: 0 5px; border-radius: 4px; border: 1px solid currentColor; font: inherit; font-size: 11px; opacity: .6; }
.grip { display: grid; place-items: center; width: 18px; height: 28px; cursor: grab; opacity: .5; touch-action: none; }
.grip:active { cursor: grabbing; }
.avatars { display: flex; padding: 0 4px; }
.avatar { width: 26px; height: 26px; border-radius: 50%; background: var(--c); color: #111; border: 2px solid #111;
  display: grid; place-items: center; font-size: 10px; font-weight: 700; margin-left: -6px; }
.avatar:first-child { margin-left: 0; }
/* Claude: logo arancione su fondo chiaro, riconoscibile tra le iniziali delle persone */
.avatar.claude { background: #fff; }
.status { width: 8px; height: 8px; border-radius: 50%; background: #9ca3af; margin: 0 4px; flex: none; }
.status.connected { background: #22c55e; }

.name-form { display: flex; gap: 6px; align-items: center; }
.name-form input { padding: 6px 8px; border-radius: 8px; border: 0; font-size: 13px; width: 150px; color: #111; }

/* i pannelli si aprono sopra la barra; se la barra sta in alto, sotto; se sta a sinistra, allineati a sinistra */
.panel { position: absolute; right: 0; bottom: calc(100% + 8px); width: 320px; max-height: 60vh; overflow: auto; background: var(--bg); color: var(--fg);
  border-radius: 12px; box-shadow: 0 8px 32px rgb(0 0 0 / .18), 0 0 0 1px rgb(0 0 0 / .06); font-size: 14px; }
.dock.below .panel { bottom: auto; top: calc(100% + 8px); }
.dock.from-left .panel { right: auto; left: 0; }
.panel header { position: sticky; top: 0; background: var(--bg); display: flex; justify-content: space-between; align-items: center; padding: 6px 6px 6px 12px; border-bottom: 1px solid var(--line); }
.item { display: block; width: 100%; text-align: left; padding: 10px 12px; border: 0; border-bottom: 1px solid var(--line-soft); background: var(--bg); color: var(--fg); }
.item:hover { background: var(--hover); }
.tag { display: inline-block; margin-left: 6px; padding: 0 6px; border-radius: 6px; background: var(--tag-bg); color: var(--tag-fg); font-size: 11px; font-weight: 500; }
.tag.warn { background: var(--warn-bg); color: var(--warn-fg); }
.tag.in_progress { background: var(--prog-bg); color: var(--prog-fg); }
.tag.resolved { background: var(--ok-bg); color: var(--ok-fg); }
.empty { padding: 16px 12px; color: var(--muted); }

.settings .opt { display: flex; gap: 8px; align-items: flex-start; padding: 10px 12px; margin: 0; border: 0; border-bottom: 1px solid var(--line-soft); font-size: 13px; }
.settings fieldset.opt { flex-direction: column; }
.settings legend { padding: 0; margin-bottom: 6px; color: var(--muted); font-size: 12px; float: left; }
.settings input[type="checkbox"] { margin: 2px 0 0; accent-color: var(--fg); }
.segmented { display: flex; gap: 4px; clear: both; }
.segmented .btn[aria-pressed="true"] { background: var(--fg); border-color: var(--fg); color: var(--bg); }

.num { display: inline-grid; place-items: center; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 10px; background: var(--c); color: #111; font-size: 11px; font-weight: 700; }
.filters { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 12px; border-bottom: 1px solid var(--line); }
.filters .btn { padding: 4px 8px; font-size: 12px; }
.check { display: flex; align-items: center; gap: 4px; font-size: 12px; color: var(--muted); white-space: nowrap; }
.list-btn { position: relative; }
.badge { position: absolute; top: -3px; right: -4px; min-width: 16px; height: 16px; padding: 0 4px; border-radius: 8px; background: #ef4444; color: #fff;
  font-size: 10px; font-weight: 700; line-height: 16px; text-align: center; }
/* risposte di Claude non lette: stesso badge, nel colore di Claude; sulla barra a sinistra, sul pin un punto */
.badge.claude { background: #ff7d45; color: #111; }
.list-btn .badge.claude, .bar.mini .badge.claude { right: auto; left: -4px; }
.pin .badge.claude { top: -5px; right: -5px; min-width: 0; width: 10px; height: 10px; padding: 0; border: 1.5px solid #fff; }
.pin.unread { opacity: 1; }
.tag.new { background: #ff7d45; color: #111; }

/* avvisi: in basso al centro, sopra la pagina */
.toasts { position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%); display: flex; flex-direction: column; gap: 8px; align-items: center; }
.toast { display: flex; align-items: center; gap: 4px; padding: 4px; background: #111; color: #fff; border-radius: 10px;
  box-shadow: 0 8px 24px rgb(0 0 0 / .25); font-size: 13px; animation: lc-in .18s ease-out; }
.toast-main { padding: 6px 8px; border: 0; background: none; color: inherit; font-size: 13px; }
.toast-action { padding: 6px 10px; border: 0; border-radius: 8px; background: #fff; color: #111; font-size: 13px; font-weight: 600; }
.toast button:focus-visible { outline-color: #fff; }
@keyframes lc-in { from { opacity: 0; transform: translateY(6px); } }
@media (prefers-reduced-motion: reduce) { .toast { animation: none; } }

/* schermi stretti: barra ridotta, controlli secondari in una seconda riga, pannelli a tutta larghezza */
.bar.more { margin-bottom: 6px; width: max-content; margin-left: auto; }
.dock.below .bar.more { margin: 6px 0 0 auto; order: 2; }
.dock.below { display: flex; flex-direction: column; }
@media (max-width: 600px) {
  .panel { position: fixed; left: 8px; right: 8px; width: auto; bottom: 72px; top: auto; max-height: 55vh; }
  .card { width: min(320px, calc(100vw - 16px)); }
  .toasts { bottom: 76px; width: calc(100vw - 16px); }
  .pin { width: 24px; height: 24px; margin-top: -24px; border-radius: 12px 12px 12px 2px; font-size: 11px; }
}

.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
`
