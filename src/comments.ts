// Regole sui commenti condivise da barra e server MCP: stati e descrizione in markdown per l'agente.
import type { CommentData } from "./room"

export type Status = "open" | "in_progress" | "resolved" | "dismissed"

export const STATUS_LABEL: Record<Status, string> = {
  open: "aperto",
  in_progress: "preso in carico",
  resolved: "risolto",
  dismissed: "scartato",
}

// i commenti nati prima degli stati hanno solo "resolved"
export function statusOf(c: Pick<CommentData, "status" | "resolved">): Status {
  return c.status ?? (c.resolved ? "resolved" : "open")
}

// chiuso = risolto o scartato: non serve più lavorarci
export function isClosed(c: Pick<CommentData, "status" | "resolved">): boolean {
  const s = statusOf(c)
  return s === "resolved" || s === "dismissed"
}

// "@Claude" in un commento o in una risposta di una persona: chiede l'intervento dell'agente
export function mentionsClaude(text: string): boolean {
  return /(^|\W)@claude\b/i.test(text)
}

export function asksClaude(c: CommentData): boolean {
  return mentionsClaude(c.text) || c.replies.some((r) => !r.author.agent && mentionsClaude(r.text))
}

export function describe(c: CommentData): string {
  const a = c.anchor
  const attrs = Object.entries(a.attrs).map(([k, v]) => `${k}="${v}"`).join(" ")
  const lines = [
    `## Commento ${c.id}`,
    `Autore: ${c.author.name} (${STATUS_LABEL[statusOf(c)]})${asksClaude(c) ? ", chiede a @Claude" : ""}`,
    `Testo: ${c.text}`,
    "",
    "Elemento commentato:",
    `- tag: <${a.tag}>${attrs ? ` ${attrs}` : ""}`,
    `- selettore: ${a.path}`,
    a.text ? `- testo dell'elemento: "${a.text}"` : "- elemento senza testo",
    a.context ? `- contesto intorno: "${a.context}"` : "",
    `- pagina: ${a.url}, larghezza schermo di chi ha commentato: ${a.viewport}px`,
  ]
  if (c.page) {
    lines.push(`- finestra: ${c.page.viewport.w}x${c.page.viewport.h}px, scroll a ${c.page.scrollY}px`)
    if (c.page.errors.length) lines.push("- errori in console prima del commento:", ...c.page.errors.map((e) => `  - ${e}`))
  }
  if (c.replies.length) {
    lines.push("", "Risposte:")
    for (const r of c.replies) lines.push(`- ${r.author.name}: ${r.text}`)
  }
  return lines.filter((l) => l !== "").join("\n")
}

// testo da incollare a un agente: tutti i commenti non chiusi della pagina
export function toMarkdown(comments: CommentData[], url: string): string {
  const open = comments.filter((c) => !isClosed(c))
  if (!open.length) return `Nessun commento aperto su ${url}.`
  return `# ${open.length === 1 ? "1 commento aperto" : `${open.length} commenti aperti`} su ${url}\n\n${open.map(describe).join("\n\n")}`
}
