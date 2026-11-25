import { describe, expect, it } from "vitest"
import { cardPos } from "./app"

// la card (320px) si apre dove non copre l'elemento commentato
describe("cardPos", () => {
  const view = { x: 0, y: 0, w: 1280, h: 800 }
  const pin = { x: 100, y: 100 }
  it("a destra dell'elemento se c'è spazio", () => {
    expect(cardPos(pin, { left: 50, top: 80, right: 400, bottom: 130 }, 200, view).left).toBe(412)
  })
  it("a sinistra se a destra non c'è spazio", () => {
    expect(cardPos({ x: 1000, y: 100 }, { left: 900, top: 80, right: 1200, bottom: 130 }, 200, view).left).toBe(568)
  })
  it("sotto se l'elemento è largo quanto lo schermo", () => {
    expect(cardPos(pin, { left: 0, top: 80, right: 1280, bottom: 130 }, 200, view).top).toBe(142)
  })
  it("sopra se sotto non c'è spazio", () => {
    expect(cardPos({ x: 100, y: 700 }, { left: 0, top: 650, right: 1280, bottom: 760 }, 200, view).top).toBe(438)
  })
  it("senza elemento resta dentro lo schermo", () => {
    expect(cardPos({ x: 1270, y: 100 }, null, 200, view).left).toBe(952)
  })
})
