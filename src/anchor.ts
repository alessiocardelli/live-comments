// Aggancio dei commenti agli elementi della pagina.
// Un commento salva più "impronte" dell'elemento; quando la pagina cambia
// (deploy, contenuti dinamici, responsive) le proviamo in ordine e
// verifichiamo sempre che l'elemento trovato sia davvero quello giusto.

import { redact, stripQuery } from "./redact"
import { sourceOf, type Source } from "./source"

export type Anchor = {
  tag: string
  id?: string
  attrs: Record<string, string>
  path: string
  text: string
  context: string
  // punto del clic dentro l'elemento, in frazioni 0..1
  offset: { x: number; y: number }
  viewport: number
  url: string
  // componente e file sorgente, solo se la pagina gira in sviluppo (React o Vue)
  source?: Source
}

export type Strategy = "id" | "attrs" | "path" | "fingerprint"

export type Resolution =
  | { status: "attached"; element: Element; strategy: Strategy; confidence: number }
  | { status: "detached" }

// attributi che di solito restano stabili tra un deploy e l'altro
// indirizzi: si salvano senza query string e si cercano per prefisso
const URL_ATTRS = new Set(["href", "src"])

const STABLE_ATTRS = ["data-lc", "data-testid", "data-test", "data-cy", "name", "aria-label", "href", "src", "alt"]

const TEXT_MAX = 120
const CONTEXT_MAX = 200

export function capture(el: Element, point?: { x: number; y: number }): Anchor {
  const rect = el.getBoundingClientRect()
  const offset =
    point && rect.width > 0 && rect.height > 0
      ? { x: clamp((point.x - rect.left) / rect.width), y: clamp((point.y - rect.top) / rect.height) }
      : { x: 0.5, y: 0.5 }

  const attrs: Record<string, string> = {}
  for (const name of STABLE_ATTRS) {
    const value = el.getAttribute(name)
    if (value) attrs[name] = URL_ATTRS.has(name) ? stripQuery(value) : redact(value)
  }

  const source = sourceOf(el)
  return {
    ...(source && { source }),
    tag: el.tagName.toLowerCase(),
    id: isStableId(el.id) ? el.id : undefined,
    attrs,
    path: cssPath(el),
    text: ownText(el),
    context: contextText(el),
    offset,
    viewport: el.ownerDocument.defaultView?.innerWidth ?? 0,
    url: el.ownerDocument.location?.pathname ?? "",
  }
}

export function resolve(anchor: Anchor, root: ParentNode = document): Resolution {
  // 1. id stabile
  if (anchor.id) {
    const el = root.querySelector(`#${cssEscape(anchor.id)}`)
    if (el && matchesTag(el, anchor) && textSimilarity(ownText(el), anchor.text) >= 0.5) {
      return { status: "attached", element: el, strategy: "id", confidence: 1 }
    }
  }

  // 2. attributi stabili: valgono solo se identificano un elemento unico
  const attrEntries = Object.entries(anchor.attrs)
  if (attrEntries.length > 0) {
    const selector = anchor.tag + attrEntries.map(([k, v]) => `[${k}${URL_ATTRS.has(k) ? "^=" : "="}"${cssEscapeAttr(v)}"]`).join("")
    const found = root.querySelectorAll(selector)
    if (found.length === 1) {
      return { status: "attached", element: found[0], strategy: "attrs", confidence: 0.95 }
    }
  }

  // 3. percorso nel DOM, verificato sul testo
  const byPath = safeQuery(root, anchor.path)
  // senza testo non possiamo verificare: ci fidiamo del percorso con meno sicurezza
  if (byPath && matchesTag(byPath, anchor) && !anchor.text && !anchor.context) {
    return { status: "attached", element: byPath, strategy: "path", confidence: 0.6 }
  }

  // 4. impronta: tra tutti gli elementi dello stesso tipo vince il più simile.
  // Il percorso decide solo i pareggi, così un elemento spostato non ruba il posto
  // a quello giusto (due bottoni "Compra" che si scambiano di ordine)
  if (anchor.text || anchor.context) {
    const candidates = Array.from(root.querySelectorAll(anchor.tag))
    let best: { el: Element; score: number; pathScore: number } | null = null
    for (const el of candidates) {
      const score = scoreCandidate(el, anchor)
      if (score < 0.6) continue
      const pathScore = pathSimilarity(cssPath(el), anchor.path)
      if (!best || score > best.score + 0.001 || (Math.abs(score - best.score) <= 0.001 && pathScore > best.pathScore)) {
        best = { el, score, pathScore }
      }
    }
    if (best) {
      const samePlace = best.el === byPath
      return {
        status: "attached",
        element: best.el,
        strategy: samePlace ? "path" : "fingerprint",
        confidence: samePlace ? best.score : best.score * 0.9,
      }
    }
  }

  // nessuna impronta regge: il commento resta "staccato", non si perde
  return { status: "detached" }
}

// --- impronte ---

export function cssPath(el: Element): string {
  const parts: string[] = []
  let node: Element | null = el
  while (node && node.tagName.toLowerCase() !== "html") {
    const tag = node.tagName.toLowerCase()
    if (tag === "body") {
      parts.unshift("body")
      break
    }
    if (isStableId(node.id)) {
      parts.unshift(`#${cssEscape(node.id)}`)
      break
    }
    const parent: Element | null = node.parentElement
    if (!parent) {
      parts.unshift(tag)
      break
    }
    const sameTag = Array.from(parent.children).filter((c) => c.tagName === node!.tagName)
    parts.unshift(sameTag.length > 1 ? `${tag}:nth-of-type(${sameTag.indexOf(node) + 1})` : tag)
    node = parent
  }
  return parts.join(" > ")
}

function ownText(el: Element): string {
  return normalize(redact(textOf(el))).slice(0, TEXT_MAX)
}

// testo dei nodi uniti da spazi: textContent attaccherebbe "Piano pro" e "Compra" in "Piano proCompra"
function textOf(el: Element): string {
  const parts: string[] = []
  const walker = el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) parts.push(n.nodeValue ?? "")
  return parts.join(" ")
}

// testo del primo antenato che dice qualcosa in più dell'elemento:
// distingue due bottoni "Compra" in due card diverse
function contextText(el: Element): string {
  const own = normalize(redact(textOf(el)))
  let node = el.parentElement
  while (node && node.tagName.toLowerCase() !== "body") {
    const text = normalize(redact(textOf(node)))
    if (text.length > own.length) return text.slice(0, CONTEXT_MAX)
    node = node.parentElement
  }
  return ""
}

function scoreCandidate(el: Element, anchor: Anchor): number {
  const textScore = textSimilarity(ownText(el), anchor.text)
  if (!anchor.context) return textScore
  const contextScore = textSimilarity(contextText(el), anchor.context)
  if (!anchor.text) return contextScore
  return textScore * 0.7 + contextScore * 0.3
}

// coefficiente di Dice sui bigrammi: robusto a piccole modifiche del testo
export function textSimilarity(a: string, b: string): number {
  if (a === b) return 1
  if (a.length < 2 || b.length < 2) return 0
  const bigrams = new Map<string, number>()
  for (let i = 0; i < a.length - 1; i++) {
    const g = a.slice(i, i + 2)
    bigrams.set(g, (bigrams.get(g) ?? 0) + 1)
  }
  let overlap = 0
  for (let i = 0; i < b.length - 1; i++) {
    const g = b.slice(i, i + 2)
    const count = bigrams.get(g) ?? 0
    if (count > 0) {
      bigrams.set(g, count - 1)
      overlap++
    }
  }
  return (2 * overlap) / (a.length + b.length - 2)
}

function pathSimilarity(a: string, b: string): number {
  const pa = a.split(" > ")
  const pb = b.split(" > ")
  let same = 0
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) if (pa[i] === pb[i]) same++
  return same / Math.max(pa.length, pb.length)
}

// --- utilità ---

// scarta gli id generati dai framework (React useId, hash, numeri lunghi)
function isStableId(id: string): boolean {
  if (!id) return false
  if (/^:r[0-9a-z]+:$/i.test(id) || /^«r/.test(id)) return false
  if (/\d{4,}/.test(id)) return false
  if (/^[a-f0-9]{8,}$/i.test(id)) return false
  return true
}

function matchesTag(el: Element, anchor: Anchor): boolean {
  return el.tagName.toLowerCase() === anchor.tag
}

function normalize(s: string): string {
  return s.replace(/\s+/g, " ").trim().toLowerCase()
}

function clamp(n: number): number {
  return Math.min(1, Math.max(0, n))
}

function safeQuery(root: ParentNode, selector: string): Element | null {
  try {
    return root.querySelector(selector)
  } catch {
    return null
  }
}

function cssEscape(s: string): string {
  return typeof CSS !== "undefined" && CSS.escape ? CSS.escape(s) : s.replace(/([^a-zA-Z0-9_-])/g, "\\$1")
}

function cssEscapeAttr(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')
}
