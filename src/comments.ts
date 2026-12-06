// Regole sui commenti condivise da barra e server MCP: stati e descrizione in markdown per l'agente.
import type { CommentData, Reply } from "./room"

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

// chi è l'agente lo decide chi chiama: il server MCP e la barra contano solo le risposte con firma valida
export type IsAgent = (r: Reply) => boolean
const flaggedAgent: IsAgent = (r) => !!r.author.agent

export function asksClaude(c: CommentData, isAgent: IsAgent = flaggedAgent): boolean {
  return mentionsClaude(c.text) || c.replies.some((r) => !isAgent(r) && mentionsClaude(r.text))
}

// testo firmato per ogni risposta di Claude: lega la risposta a progetto, commento, id e momento
export function replyPayload(project: string, commentId: string, r: Pick<Reply, "id" | "text" | "createdAt">): string {
  return `${project}|${commentId}|${r.id}|${r.text}|${r.createdAt}`
}

// Un commento chiede attenzione all'agente se:
// 1. è aperto e dopo l'ultimo messaggio di chi l'ha scritto non c'è una risposta dell'agente, oppure
// 2. l'ultimo messaggio del thread è una risposta di una persona che chiama @Claude.
// L'ordine è quello del thread, non gli orari: browser e server hanno orologi diversi.
// I commenti li scrivono sempre le persone: l'agente risponde soltanto.
export function needsAttention(c: CommentData, isAgent: IsAgent): boolean {
  let lastAgent = -1
  let lastAuthor = 0
  c.replies.forEach((r, i) => {
    if (isAgent(r)) lastAgent = i + 1
    else if (r.author.id === c.author.id) lastAuthor = i + 1
  })
  if (statusOf(c) === "open" && lastAgent < lastAuthor) return true
  const last = c.replies[c.replies.length - 1]
  return !!last && !isAgent(last) && mentionsClaude(last.text)
}

// risposte dell'agente arrivate dopo l'ultima risposta che la persona ha visto in questo thread
export function unreadAgentReplies(c: CommentData, lastReadId: string | undefined, isAgent: IsAgent = flaggedAgent): number {
  const from = lastReadId ? c.replies.findIndex((r) => r.id === lastReadId) + 1 : 0
  return c.replies.slice(from).filter(isAgent).length
}

// numero del pin: posizione del commento sulla pagina, in ordine di creazione, chiusi compresi (come nella barra)
export function pinNumbers(comments: CommentData[]): Map<string, number> {
  return new Map([...comments].sort((a, b) => a.createdAt - b.createdAt).map((c, i) => [c.id, i + 1]))
}

export function describe(c: CommentData, isAgent: IsAgent = flaggedAgent, n?: number): string {
  const a = c.anchor
  const attrs = Object.entries(a.attrs).map(([k, v]) => `${k}="${v}"`).join(" ")
  const lines = [
    n ? `## Commento ${n} (id ${c.id})` : `## Commento ${c.id}`,
    `Autore: ${c.author.name} (${STATUS_LABEL[statusOf(c)]})${asksClaude(c, isAgent) ? ", chiede a @Claude" : ""}`,
    `Testo: ${c.text}`,
    "",
    "Elemento commentato:",
    `- tag: <${a.tag}>${attrs ? ` ${attrs}` : ""}`,
    `- selettore: ${a.path}`,
    a.source?.component ? `- componente: ${a.source.component}` : "",
    a.source?.file ? `- file sorgente: ${a.source.file}` : "",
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
    for (const r of c.replies) lines.push(`- ${isAgent(r) ? `${r.author.name} (agente)` : r.author.name}: ${r.text}`)
  }
  return lines.filter((l) => l !== "").join("\n")
}

// testo da incollare a un agente: tutti i commenti non chiusi della pagina
export function toMarkdown(comments: CommentData[], url: string): string {
  const open = comments.filter((c) => !isClosed(c))
  if (!open.length) return `Nessun commento aperto su ${url}.`
  const pins = pinNumbers(comments)
  return `# ${open.length === 1 ? "1 commento aperto" : `${open.length} commenti aperti`} su ${url}\n\n${open.map((c) => describe(c, flaggedAgent, pins.get(c.id))).join("\n\n")}`
}
