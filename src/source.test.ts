// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest"
import { cleanPath, lookup, sourceOf } from "./source"
import { capture } from "./anchor"
import { describe as describeComment } from "./comments"
import type { CommentData } from "./room"

// finti dati interni di React e Vue, come li lasciano sul DOM in sviluppo
function Pricing() {}
function PricingCard() {}
const Button = { render: function Button() {} }

function fiberOn(el: Element, fiber: object) {
  ;(el as unknown as Record<string, object>)["__reactFiber$abc123"] = fiber
}

beforeEach(() => {
  document.body.innerHTML = `<main><button><span>Compra</span></button></main>`
})

describe("React", () => {
  const pricing = { type: Pricing, _debugOwner: null }
  const card = { type: PricingCard, _debugOwner: pricing }
  const button = { type: Button, _debugOwner: card }

  it("React 18: componente e file con riga da _debugSource", () => {
    fiberOn(document.querySelector("button")!, {
      type: "button",
      _debugOwner: button,
      _debugSource: { fileName: "/Users/mario/sito/src/components/Button.tsx", lineNumber: 12 },
    })
    expect(sourceOf(document.querySelector("span")!)).toEqual({
      component: "Button < PricingCard < Pricing",
      file: "src/components/Button.tsx:12",
    })
  })

  it("React 19: file (senza riga) dalla prima riga dello stack che non è di React", () => {
    const stack = [
      "Error: react-stack-top-frame",
      "    at jsxDEV (http://localhost:5173/node_modules/.vite/deps/react_jsx-dev-runtime.js?v=1:200:10)",
      "    at PricingCard (http://localhost:5173/src/components/PricingCard.tsx?t=17:8:5)",
    ].join("\n")
    fiberOn(document.querySelector("button")!, { type: "button", _debugOwner: card, _debugStack: { stack } })
    expect(sourceOf(document.querySelector("button")!)).toEqual({
      component: "PricingCard < Pricing",
      file: "src/components/PricingCard.tsx",
    })
  })

  it("produzione: senza _debugOwner non salva niente", () => {
    fiberOn(document.querySelector("button")!, { type: "button", return: { type: PricingCard } })
    expect(sourceOf(document.querySelector("button")!)).toBeUndefined()
  })

  it("finisce nell'aggancio e nella descrizione per l'agente", () => {
    fiberOn(document.querySelector("button")!, {
      type: "button",
      _debugOwner: card,
      _debugSource: { fileName: "src/components/PricingCard.tsx", lineNumber: 8 },
    })
    const anchor = capture(document.querySelector("button")!)
    const c: CommentData = { id: "c1", author: { id: "a", name: "Ada", color: "#000" }, text: "Più grande", createdAt: 1, resolved: false, anchor, replies: [] }
    const md = describeComment(c)
    expect(md).toContain("- componente: PricingCard < Pricing")
    expect(md).toContain("- file sorgente: src/components/PricingCard.tsx:8")
  })
})

describe("Vue 3", () => {
  it("componente e file da __vueParentComponent", () => {
    const page = { type: { __name: "PricingPage", __file: "/home/mario/sito/src/pages/PricingPage.vue" }, parent: null }
    const card = { type: { __name: "PricingCard", __file: "/home/mario/sito/src/components/PricingCard.vue" }, parent: page }
    ;(document.querySelector("button") as unknown as Record<string, object>).__vueParentComponent = card
    expect(sourceOf(document.querySelector("span")!)).toEqual({
      component: "PricingCard < PricingPage",
      file: "src/components/PricingCard.vue",
    })
  })
})

describe("nessun framework", () => {
  it("HTML semplice: niente campo", () => {
    expect(sourceOf(document.querySelector("span")!)).toBeUndefined()
    expect(capture(document.querySelector("span")!).source).toBeUndefined()
  })
})

describe("cleanPath", () => {
  it.each([
    ["http://localhost:5173/src/App.tsx?t=123", "src/App.tsx"],
    ["webpack-internal:///(app-pages-browser)/./src/app/page.tsx", "src/app/page.tsx"],
    ["/Users/mario/progetti/sito/app/page.tsx", "app/page.tsx"],
    ["C:\\Users\\mario\\sito\\src\\Hero.tsx", "src/Hero.tsx"],
    ["http://localhost:5173/@fs/Users/mario/x/src/a.tsx", "src/a.tsx"],
  ])("%s", (raw, clean) => expect(cleanPath(raw)).toBe(clean))
})

describe("mappe sorgente", () => {
  // riga 0 -> a.tsx riga 1; riga 1 colonna 0 -> a.tsx riga 2, colonna 10 -> b.tsx riga 41
  const map = { sources: ["a.tsx", "b.tsx"], mappings: "AAAA;AACA,UCuCA" }

  it("trova file e riga del codice trasformato", () => {
    expect(lookup(map, 0, 5)).toEqual({ source: "a.tsx", line: 1 })
    expect(lookup(map, 1, 3)).toEqual({ source: "a.tsx", line: 2 })
    expect(lookup(map, 1, 12)).toEqual({ source: "b.tsx", line: 41 })
    expect(lookup(map, 7, 0)).toBeUndefined()
  })

  it("mappe a sezioni (Turbopack)", () => {
    const sectioned = { sections: [
      { offset: { line: 0, column: 0 }, map: { sources: ["x.tsx"], mappings: "AAAA" } },
      { offset: { line: 10, column: 0 }, map },
    ] }
    expect(lookup(sectioned, 0, 0)).toEqual({ source: "x.tsx", line: 1 })
    expect(lookup(sectioned, 11, 12)).toEqual({ source: "b.tsx", line: 41 })
  })
})
