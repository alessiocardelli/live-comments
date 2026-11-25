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
    expect(md).toContain("## Commento c1")
    expect(md).toContain("(preso in carico)")
    expect(md).not.toContain("c3")
    expect(md).toContain("- selettore: main > h1")
  })
  it("pagina senza commenti aperti", () => {
    expect(toMarkdown([{ ...base, resolved: true }], "https://x.it/")).toBe("Nessun commento aperto su https://x.it/.")
  })
  it("riporta le risposte del thread", () => {
    const c = { ...base, replies: [{ id: "r", author: { id: "b", name: "Claude", color: "#333", agent: true }, text: "Fatto", createdAt: 2 }] }
    expect(describe(c)).toContain("- Claude: Fatto")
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
