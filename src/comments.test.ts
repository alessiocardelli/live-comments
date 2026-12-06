import { describe as group, expect, it } from "vitest"
import { describe, isClosed, statusOf, toMarkdown } from "./comments"
import { clampBar } from "./settings"
import type { CommentData } from "./room"

const base: CommentData = {
  id: "c1",
  author: { id: "a", name: "Alessio", color: "#000" },
  text: "Titolo troppo lungo",
  createdAt: 1,
  resolved: false,
  anchor: { tag: "h1", attrs: {}, path: "main > h1", text: "Disegna con l'AI", context: "", url: "https://x.it/", viewport: 1440 } as unknown as CommentData["anchor"],
  replies: [],
}

group("stati", () => {
  it("i commenti vecchi senza stato si leggono da resolved", () => {
    expect(statusOf({ resolved: false })).toBe("open")
    expect(statusOf({ resolved: true })).toBe("resolved")
  })
  it("risolti e scartati sono chiusi, aperti e presi in carico no", () => {
    expect(isClosed({ resolved: true, status: "dismissed" })).toBe(true)
    expect(isClosed({ resolved: true, status: "resolved" })).toBe(true)
    expect(isClosed({ resolved: false, status: "in_progress" })).toBe(false)
  })
})

group("markdown per l'agente", () => {
  it("mette solo i commenti non chiusi, con elemento e stato", () => {
    const md = toMarkdown(
      [base, { ...base, id: "c2", status: "in_progress" }, { ...base, id: "c3", resolved: true, status: "dismissed" }],
      "https://x.it/",
    )
    expect(md).toContain("# 2 commenti aperti su https://x.it/")
    expect(md).toContain("## Commento 1 (id c1)")
    expect(md).toContain("(preso in carico)")
    expect(md).not.toContain("id c3")
    expect(md).toContain("- selettore: main > h1")
  })
  it("pagina senza commenti aperti", () => {
    expect(toMarkdown([{ ...base, resolved: true }], "https://x.it/")).toBe("Nessun commento aperto su https://x.it/.")
  })
  it("riporta le risposte del thread", () => {
    const c = { ...base, replies: [{ id: "r", author: { id: "b", name: "Claude", color: "#333", agent: true }, text: "Fatto", createdAt: 2 }] }
    expect(describe(c)).toContain("- Claude (agente): Fatto")
  })
})

group("barra trascinabile", () => {
  const size = { w: 400, h: 44 }
  const view = { w: 1000, h: 800 }
  it("resta dentro lo schermo", () => {
    expect(clampBar({ x: -50, y: 900 }, size, view)).toEqual({ x: 8, y: 748 })
    expect(clampBar({ x: 900, y: -10 }, size, view)).toEqual({ x: 592, y: 8 })
  })
  it("non tocca una posizione già valida", () => {
    expect(clampBar({ x: 100, y: 200 }, size, view)).toEqual({ x: 100, y: 200 })
  })
})

import { needsAttention, unreadAgentReplies } from "./comments"
import type { Reply } from "./room"

group("commenti che aspettano l'agente", () => {
  const alessio = base.author
  const marta = { id: "m", name: "Marta", color: "#111" }
  const claude = { id: "claude-agent", name: "Claude", color: "#ff7d45", agent: true }
  let n = 0
  const reply = (author: Reply["author"], text = "ok"): Reply => ({ id: `r${++n}`, author, text, createdAt: n })
  // agente = solo le risposte "firmate": qui quelle con id che inizia per s
  const signed = (r: Reply) => r.id.startsWith("s")
  const agentReply = (text = "fatto"): Reply => ({ ...reply(claude, text), id: `s${n}` })

  it("commento aperto senza risposte", () => {
    expect(needsAttention(base, signed)).toBe(true)
  })
  it("non torna dopo una risposta dell'agente", () => {
    expect(needsAttention({ ...base, replies: [agentReply("domanda?")] }, signed)).toBe(false)
  })
  it("torna se chi ha scritto il commento risponde dopo l'agente", () => {
    expect(needsAttention({ ...base, replies: [agentReply(), reply(alessio, "no, più grande")] }, signed)).toBe(true)
  })
  it("una risposta di un'altra persona senza @Claude non lo riapre", () => {
    expect(needsAttention({ ...base, replies: [agentReply(), reply(marta, "concordo")] }, signed)).toBe(false)
  })
  it("una risposta con agent:true ma senza firma non conta come agente", () => {
    expect(needsAttention({ ...base, replies: [reply(claude, "fatto, finto")] }, signed)).toBe(true)
  })
  it("preso in carico, risolto o scartato: non chiede attenzione da solo", () => {
    expect(needsAttention({ ...base, status: "in_progress" }, signed)).toBe(false)
    expect(needsAttention({ ...base, status: "resolved", resolved: true }, signed)).toBe(false)
  })
  it("ultimo messaggio di una persona che chiama @Claude, anche su un commento chiuso", () => {
    const c = { ...base, status: "resolved" as const, resolved: true, replies: [agentReply(), reply(marta, "@Claude anche il sottotitolo")] }
    expect(needsAttention(c, signed)).toBe(true)
  })
  it("@Claude seguito da una risposta dell'agente non torna", () => {
    const c = { ...base, status: "resolved" as const, resolved: true, replies: [reply(marta, "@Claude anche qui"), agentReply()] }
    expect(needsAttention(c, signed)).toBe(false)
  })
  it("@Claude nel commento ma non nell'ultima risposta: conta la regola del commento aperto", () => {
    const c = { ...base, status: "in_progress" as const, replies: [reply(marta, "@Claude vai"), reply(marta, "grazie")] }
    expect(needsAttention(c, signed)).toBe(false)
  })
})

group("risposte di Claude da leggere", () => {
  const claude = { id: "claude-agent", name: "Claude", color: "#ff7d45", agent: true }
  const r = (id: string, agent: boolean): Reply => ({ id, author: agent ? claude : base.author, text: id, createdAt: 1 })
  const c = { ...base, replies: [r("a", true), r("b", false), r("c", true), r("d", true)] }
  it("senza letture contano tutte", () => expect(unreadAgentReplies(c, undefined)).toBe(3))
  it("contano solo quelle dopo l'ultima vista", () => {
    expect(unreadAgentReplies(c, "b")).toBe(2)
    expect(unreadAgentReplies(c, "d")).toBe(0)
  })
})
