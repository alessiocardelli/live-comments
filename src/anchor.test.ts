// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest"
import { capture, resolve, textSimilarity } from "./anchor"

const page = `
  <header><nav><a href="/">Home</a><a href="/prezzi">Prezzi</a></nav></header>
  <main>
    <section class="hero"><h1>Disegna con l'AI</h1><p>Un corso per designer che lavorano già.</p></section>
    <ul class="cards">
      <li><h3>Piano base</h3><button>Compra</button></li>
      <li><h3>Piano pro</h3><button>Compra</button></li>
    </ul>
    <div id=":r3:"><span>Elemento con id generato da React</span></div>
    <img src="/logo.svg" alt="Logo">
    <div class="vuoto"></div>
  </main>
`

function grab(selector: string) {
  const el = document.querySelector(selector)
  if (!el) throw new Error(`manca ${selector}`)
  return el
}

function expectAttachedTo(anchor: ReturnType<typeof capture>, expected: Element) {
  const res = resolve(anchor)
  expect(res.status).toBe("attached")
  if (res.status === "attached") expect(res.element).toBe(expected)
  return res
}

beforeEach(() => {
  document.body.innerHTML = page
})

describe("aggancio con DOM invariato", () => {
  it("ritrova ogni elemento", () => {
    for (const sel of ["h1", "main p", ".cards li:nth-child(2) button", "img", ".vuoto"]) {
      const el = grab(sel)
      expectAttachedTo(capture(el), el)
    }
  })

  it("non usa gli id generati da React", () => {
    const anchor = capture(grab("span"))
    expect(anchor.path).not.toContain(":r3:")
  })
})

describe("aggancio dopo che la pagina cambia", () => {
  it("un elemento inserito prima sposta il percorso ma il commento resta sul titolo giusto", () => {
    const anchor = capture(grab("h1"))
    grab(".hero").insertAdjacentHTML("afterbegin", "<h1>Banner promo</h1>")
    expectAttachedTo(anchor, grab(".hero h1:nth-of-type(2)"))
  })

  it("distingue due bottoni uguali in card diverse anche se l'ordine cambia", () => {
    const anchor = capture(grab(".cards li:nth-child(2) button")) // piano pro
    const list = grab(".cards")
    list.prepend(list.lastElementChild!) // pro diventa primo
    const res = expectAttachedTo(anchor, grab(".cards li:nth-child(1) button"))
    expect(res.status === "attached" && res.strategy).toBe("fingerprint")
  })

  it("regge una piccola modifica al testo", () => {
    const anchor = capture(grab("main p"))
    grab("main p").textContent = "Un corso per designer che lavorano già, dal vivo."
    expectAttachedTo(anchor, grab("main p"))
  })

  it("regge un wrapper aggiunto attorno al contenuto", () => {
    const anchor = capture(grab("h1"))
    const hero = grab(".hero")
    hero.innerHTML = `<div class="container">${hero.innerHTML}</div>`
    expectAttachedTo(anchor, grab(".container h1"))
  })

  it("aggancia per attributi stabili un'immagine spostata", () => {
    const anchor = capture(grab("img"))
    grab("header").append(grab("img"))
    const res = expectAttachedTo(anchor, grab("header img"))
    expect(res.status === "attached" && res.strategy).toBe("attrs")
  })

  it("se l'elemento sparisce il commento resta staccato, non finisce su un altro", () => {
    const anchor = capture(grab("main p"))
    grab("main p").remove()
    expect(resolve(anchor).status).toBe("detached")
  })

  it("se il testo cambia del tutto non si aggancia a caso", () => {
    const anchor = capture(grab("h1"))
    grab("h1").textContent = "Tutt'altra cosa"
    grab(".hero p").textContent = "Altro testo ancora"
    expect(resolve(anchor).status).toBe("detached")
  })
})

describe("textSimilarity", () => {
  it("1 per testi uguali, 0 per testi senza niente in comune", () => {
    expect(textSimilarity("compra", "compra")).toBe(1)
    expect(textSimilarity("abc", "xyz")).toBe(0)
  })
})

import { newId } from "./identity"
import { test as t2, expect as e2 } from "vitest"
t2("newId funziona anche senza crypto.randomUUID (siti in http)", () => {
  const original = crypto.randomUUID
  Object.defineProperty(crypto, "randomUUID", { value: undefined, configurable: true })
  const id = newId()
  Object.defineProperty(crypto, "randomUUID", { value: original, configurable: true })
  e2(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
})

describe("dati mascherati", () => {
  it("salva link senza query string e testo senza email, e riaggancia lo stesso", async () => {
    const { capture, resolve } = await import("./anchor")
    document.body.innerHTML = `<div><a href="/reset?token=abc123">Scrivi a mario.rossi@example.com</a><p>altro</p></div>`
    const a = capture(document.querySelector("a")!)
    expect(a.attrs.href).toBe("/reset")
    expect(a.text).toBe("scrivi a [email]")
    expect(JSON.stringify(a)).not.toMatch(/abc123|mario\.rossi/)
    const r = resolve(a)
    expect(r.status).toBe("attached")
  })
})
