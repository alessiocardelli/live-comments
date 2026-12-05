import { createHash } from "node:crypto"
import { beforeEach, describe, expect, it } from "vitest"
import { agentPublicKey, agentSecret, isSignedReply, projectSecret, signReply } from "./_projects.js"
import { importAgentKey, verifyReply } from "../src/signature.js"
import type { Reply } from "../src/room.js"

const KEY = "sk_dev_proprietario_0000000000"

describe("codice della pagina e chiave agente", () => {
  beforeEach(() => {
    const h = (s: string) => createHash("sha256").update(s).digest("hex")
    process.env.LC_SIGNING_KEY = "chiave-di-prova"
    process.env.LIVEBLOCKS_SECRET_KEY = KEY
    process.env.LC_PROJECTS = JSON.stringify({ demo: { codeHash: h("pagina"), agentHash: h("agente") }, vecchio: { codeHash: h("pagina") } })
  })

  it("ognuno apre solo la sua porta", () => {
    expect(projectSecret("demo", "pagina")).toBe(KEY)
    expect(agentSecret("demo", "agente")).toBe(KEY)
    expect(agentSecret("demo", "pagina")).toBeNull()
    expect(projectSecret("demo", "agente")).toBeNull()
  })

  it("rifiuta codici sbagliati e progetti non elencati", () => {
    expect(projectSecret("demo", "sbagliato")).toBeNull()
    expect(projectSecret("altro", "pagina")).toBeNull()
  })

  it("senza agentHash l'MCP resta chiuso", () => {
    expect(projectSecret("vecchio", "pagina")).toBe(KEY)
    expect(agentSecret("vecchio", "pagina")).toBeNull()
  })
})

describe("firma delle risposte di Claude", () => {
  beforeEach(() => {
    process.env.LC_SIGNING_KEY = "chiave-di-prova"
  })
  const claude = { id: "claude-agent", name: "Claude", color: "#ff7d45", agent: true }
  const signed = (): Reply => {
    const r = { id: "r1", text: "Fatto: titolo a 48px", createdAt: 1700000000000 }
    return { ...r, author: claude, sig: signReply("demo", "c1", r) }
  }

  it("il server riconosce la sua firma e rifiuta le altre", () => {
    const r = signed()
    expect(isSignedReply("demo", "c1", r)).toBe(true)
    expect(isSignedReply("demo", "c1", { ...r, text: "testo cambiato" })).toBe(false)
    expect(isSignedReply("demo", "c2", r)).toBe(false)
    expect(isSignedReply("altro", "c1", r)).toBe(false)
    expect(isSignedReply("demo", "c1", { ...r, sig: undefined })).toBe(false)
    expect(isSignedReply("demo", "c1", { ...r, author: { ...claude, agent: false } })).toBe(false)
  })

  it("la barra verifica con WebCrypto e la chiave pubblica di /api/auth", async () => {
    const key = await importAgentKey(agentPublicKey())
    expect(key).not.toBeNull()
    const r = signed()
    expect(await verifyReply(key!, "demo", "c1", r)).toBe(true)
    expect(await verifyReply(key!, "demo", "c1", { ...r, createdAt: r.createdAt + 1 })).toBe(false)
    expect(await verifyReply(key!, "demo", "c1", { ...r, sig: "finta" })).toBe(false)
  })

  it("con un'altra LC_SIGNING_KEY la firma non vale", async () => {
    const r = signed()
    process.env.LC_SIGNING_KEY = "altra"
    expect(isSignedReply("demo", "c1", r)).toBe(false)
    expect(await verifyReply((await importAgentKey(agentPublicKey()))!, "demo", "c1", r)).toBe(false)
  })
})
