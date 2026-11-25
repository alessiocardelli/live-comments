// Chi sei: id, nome e colore restano nel browser, così ritorni con la stessa identità.

export type Person = {
  id: string
  name: string
  color: string
  // vero per Claude e gli altri agenti che entrano dal server MCP
  agent?: boolean
}

// colori scuri abbastanza da reggere testo bianco (contrasto >= 4.5:1)
const PALETTE = ["#6d28d9", "#be123c", "#047857", "#b45309", "#1d4ed8", "#a21caf", "#0f766e", "#c2410c"]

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
  const id = existing?.id ?? crypto.randomUUID()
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
