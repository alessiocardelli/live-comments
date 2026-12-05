import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { isSignedReply, signReply, signUserId, validUserSig } from "./_projects.js"
import { POST as auth } from "./auth.js"
import { setProject } from "./_fixtures.js"
import { trustedPresence } from "../src/room.js"

const P = "rossi-abc123"

beforeEach(() => {
  setProject(P)
  process.env.LC_SIGNING_KEY = "chiave-nuova"
  delete process.env.LC_SIGNING_KEY_PREVIOUS
})
afterEach(() => delete process.env.LC_SIGNING_KEY_PREVIOUS)

describe("rotazione della chiave", () => {
  it("le firme fatte con la chiave vecchia valgono finché c'è LC_SIGNING_KEY_PREVIOUS", () => {
    process.env.LC_SIGNING_KEY = "chiave-vecchia"
    const userSig = signUserId(P, "u1")
    const reply = { id: "r1", text: "fatto", createdAt: 1 }
    const sig = signReply(P, "c1", reply)
    setProject(P)
  process.env.LC_SIGNING_KEY = "chiave-nuova"
    expect(validUserSig(P, "u1", userSig)).toBe(false)
    process.env.LC_SIGNING_KEY_PREVIOUS = "chiave-vecchia"
    expect(validUserSig(P, "u1", userSig)).toBe(true)
    expect(isSignedReply(P, "c1", { ...reply, sig, author: { id: "claude-agent", name: "Claude", color: "#000", agent: true } })).toBe(true)
  })
})

describe("id delle persone", () => {
  it("la firma vale solo per quel progetto e quell'id", () => {
    const sig = signUserId(P, "u1")
    expect(validUserSig(P, "u1", sig)).toBe(true)
    expect(validUserSig(P, "u2", sig)).toBe(false)
    expect(validUserSig("bianchi-abc123", "u1", sig)).toBe(false)
  })

  const call = (ip: string, body: Record<string, unknown>) =>
    auth(new Request("https://x.test/api/auth", { method: "POST", headers: { "x-forwarded-for": ip }, body: JSON.stringify({ project: P, code: "codice-pagina", ...body }) }))

  it("rifiuta l'id dell'agente", async () => {
    expect((await call("10.1.0.1", { userId: "claude-agent" })).status).toBe(403)
  })

  it("all'undicesimo id nuovo in un'ora dallo stesso IP risponde 429", async () => {
    // i primi 10 passano il limite e arrivano a Liveblocks (che qui non risponde): conta solo che non siano 429
    for (let i = 0; i < 10; i++) expect((await call("10.1.0.2", { userId: `u${i}` })).status).not.toBe(429)
    expect((await call("10.1.0.2", { userId: "u10" })).status).toBe(429)
    // un id già firmato passa ancora
    expect((await call("10.1.0.2", { userId: "u0", userSig: signUserId(P, "u0") })).status).not.toBe(429)
  }, 30_000)
})

describe("Claude in presenza", () => {
  const person = { id: "x", name: "Claude", color: "#000", agent: true }
  it("vale solo se l'id del token è quello dell'agente", () => {
    expect(trustedPresence("u1", { person, cursor: null }).person?.agent).toBe(false)
    expect(trustedPresence("claude-agent", { person, cursor: null }).person?.agent).toBe(true)
  })
})
