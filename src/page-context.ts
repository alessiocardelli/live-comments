// Contesto della pagina al momento del commento: dimensioni, scroll ed errori recenti della console.
// Gli errori si raccolgono da quando parte lo script, gli ultimi 5 finiscono nel commento per l'agente.
import type { PageContext } from "./room"
import { redact } from "./redact"

const MAX = 5
const errors: string[] = []

function push(msg: string) {
  const line = redact(msg.replace(/\s+/g, " ").trim()).slice(0, 300)
  if (!line || errors[errors.length - 1] === line) return
  errors.push(line)
  if (errors.length > MAX) errors.shift()
}

export function watchErrors() {
  window.addEventListener("error", (e) => push(e.message || String(e.error)))
  window.addEventListener("unhandledrejection", (e) => push(`Promise rifiutata: ${e.reason instanceof Error ? e.reason.message : String(e.reason)}`))
  const original = console.error
  console.error = (...args: unknown[]) => {
    push(args.map((a) => (a instanceof Error ? a.message : typeof a === "string" ? a : safeJson(a))).join(" "))
    original.apply(console, args)
  }
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v)
  } catch {
    return String(v)
  }
}

export function pageContext(): PageContext {
  return { viewport: { w: window.innerWidth, h: window.innerHeight }, scrollY: Math.round(window.scrollY), errors: [...errors] }
}
