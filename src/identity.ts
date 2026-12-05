// Chi sei: id, nome e colore restano nel browser, così ritorni con la stessa identità.

export type Person = {
  id: string
  name: string
  color: string
  // vero per Claude e gli altri agenti che entrano dal server MCP
  agent?: boolean
}

// colori accesi e pastello: reggono testo scuro (#111, contrasto >= 7:1), nessuno vicino all'arancio di Claude
const PALETTE = ["#7c9cff", "#ff7ab6", "#4ade80", "#ffd23f", "#b794ff", "#38d6e0", "#ff8f8f", "#a3e635"]

const KEY = "live-comments:identity"

export function loadIdentity(): Person | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (isPerson(parsed)) return parsed
  } catch {
    // dato rovinato: si riparte da zero
  }
  return null
}

export function saveIdentity(name: string): Person {
  const existing = loadIdentity()
  const id = existing?.id ?? newId()
  const person: Person = { id, name: name.trim(), color: colorFor(id) }
  localStorage.setItem(KEY, JSON.stringify(person))
  return person
}

export function colorFor(id: string): string {
  let hash = 0
  for (const ch of id) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0
  return PALETTE[hash % PALETTE.length]
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("")
}

function isPerson(v: unknown): v is Person {
  if (typeof v !== "object" || v === null) return false
  const o = v as Record<string, unknown>
  return typeof o.id === "string" && typeof o.name === "string" && typeof o.color === "string" && o.name.length > 0
}

// crypto.randomUUID esiste solo su https e localhost: sui siti in http (es. un IP di rete) serve un'alternativa
export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("")
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

// Claude ha sempre il suo arancione, diverso dalle persone: logo nel colore del marchio,
// stesso arancio acceso del sito, con testo scuro sopra (contrasto circa 7.6:1)
export const CLAUDE_ORANGE = "#D97757"
export const CLAUDE_COLOR = "#ff7d45"

export function colorOf(p: Person): string {
  // il colore si ricava sempre dall'id: chi aveva un colore vecchio salvato prende quello nuovo
  return p.agent ? CLAUDE_COLOR : colorFor(p.id)
}
