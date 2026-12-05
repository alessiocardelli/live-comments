import { describe, expect, it } from "vitest"
import { redact, stripQuery } from "./redact"

describe("redact", () => {
  it("maschera token, chiavi, email, numeri lunghi", () => {
    const out = redact("GET /api?access_token=xyz123&x=1 Bearer abcdefghijk eyJhbGciOiJIUzI1.eyJzdWIiOiIxMjM0.sig sk_live_abcdef1234567 info@x.it 4111 1111 1111 1111 IT60 X054 2811 1010 0000 0123 456")
    expect(out).not.toMatch(/xyz123|abcdefghijk|eyJhbG|sk_live|info@x|4111|X054/)
  })
  it("lascia il testo normale", () => {
    expect(redact("Piano Pro, 29 euro al mese")).toBe("Piano Pro, 29 euro al mese")
  })
  it("toglie query e frammento", () => {
    expect(stripQuery("https://a.it/p?q=1#x")).toBe("https://a.it/p")
  })
})
