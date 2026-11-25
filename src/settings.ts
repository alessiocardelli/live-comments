// Preferenze di chi usa la barra: restano nel suo browser, non nella stanza.

export type Settings = {
  hideClosed: boolean // togli dalla pagina risolti e scartati
  hideTaken: boolean // togli dalla pagina quelli presi in carico da Claude
  pinClick: "open" | "delete"
  theme: "light" | "dark"
}

export type BarPos = { x: number; y: number }

const DEFAULTS: Settings = { hideClosed: true, hideTaken: false, pinClick: "open", theme: "light" }
const SETTINGS_KEY = "live-comments:settings"
const BAR_KEY = "live-comments:bar"

function read<T>(key: string): Partial<T> | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as Partial<T>) : null
  } catch {
    return null
  }
}

export function loadSettings(): Settings {
  return { ...DEFAULTS, ...read<Settings>(SETTINGS_KEY) }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
}

export function loadBarPos(): BarPos | null {
  const p = read<BarPos>(BAR_KEY)
  return p && typeof p.x === "number" && typeof p.y === "number" ? { x: p.x, y: p.y } : null
}

export function saveBarPos(p: BarPos) {
  localStorage.setItem(BAR_KEY, JSON.stringify(p))
}

// la barra non deve mai finire fuori dallo schermo, neanche dopo un ridimensionamento
export function clampBar(p: BarPos, size: { w: number; h: number }, view: { w: number; h: number }): BarPos {
  return {
    x: Math.min(Math.max(8, p.x), Math.max(8, view.w - size.w - 8)),
    y: Math.min(Math.max(8, p.y), Math.max(8, view.h - size.h - 8)),
  }
}
