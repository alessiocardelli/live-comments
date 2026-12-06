// Spunti da Magic Comment: elenco delle pagine (lc_pages), domini ammessi su /api/auth, numeri dei pin nell'MCP.
// Liveblocks è finto: lo Storage sta in memoria, una stanza per id.
import { beforeEach, describe, expect, it, vi } from "vitest"
import { LiveList, LiveMap, LiveObject } from "@liveblocks/client"
import { createHash } from "node:crypto"
import { setProject } from "./_fixtures.js"
import { hostMatches } from "./_projects.js"
import { describe as describeComment, pinNumbers, toMarkdown } from "../src/comments.js"
import type { CommentData } from "../src/room.js"

const rooms = new Map<string, LiveObject<{ comments: LiveMap<string, LiveObject<Record<string, never>>> }>>()
const allowed: string[] = []

vi.mock("@liveblocks/node", () => ({
  Liveblocks: class {
    async mutateStorage(roomId: string, fn: (s: { root: unknown }) => void) {
      fn({ root: rooms.get(roomId) ?? new LiveObject({ comments: new LiveMap() }) })
    }
    async getStorageDocument(roomId: string) {
      const map = rooms.get(roomId)?.get("comments")
      return { comments: Object.fromEntries([...(map?.entries() ?? [])].map(([k, v]) => [k, v.toJSON()])) }
    }
    async *iterRooms({ query }: { query: { roomId: { startsWith: string } } }) {
      for (const id of [...rooms.keys(), "lc:rossi-abc123/_ascolto"]) if (id.startsWith(query.roomId.startsWith)) yield { id, createdAt: new Date(0) }
    }
    async getRoom() {
      return { metadata: {} }
    }
    async setPresence() {}
    prepareSession() {
      return {
        FULL_ACCESS: ["room:write"],
        allow: (pattern: string) => allowed.push(pattern),
        authorize: async () => ({ status: 200, body: '{"token":"t"}' }),
      }
    }
  },
}))

const { POST: mcp } = await import("./mcp.js")
const { POST: auth } = await import("./auth.js")
const P = "rossi-abc123"
const URL_A = "http://localhost:3000/"
const ROOM_A = `lc:${P}/localhost:3000/`
const ROOM_B = `lc:${P}/localhost:3000/prezzi`
const ROOM_C = `lc:${P}/sito.it/`

function comment(id: string, createdAt: number, extra: Record<string, unknown> = {}) {
  return new LiveObject({ id, text: `testo ${id}`, createdAt, resolved: false, status: "open", author: { id: "u1", name: "Anna", color: "#000" }, replies: new LiveList([]), anchor: { tag: "p", path: "p", attrs: {}, url: "/", viewport: 1280 }, ...extra } as never)
}
const closed = { status: "resolved", resolved: true }

async function call(name: string, args: Record<string, unknown>) {
  const res = await mcp(
    new Request("https://x.test/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "x-lc-key": `${P}:chiave-agente` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }),
  )
  const body = (await res.json()) as { result: { isError?: boolean; content: { text: string }[] } }
  return { error: !!body.result.isError, out: body.result.content[0].text }
}

beforeEach(() => {
  setProject(P)
  rooms.clear()
  allowed.length = 0
  // in A i pin sono 1 = primo (chiuso), 2 = secondo, 3 = terzo; l'ordine della mappa non conta, conta createdAt
  rooms.set(ROOM_A, new LiveObject({ comments: new LiveMap([["terzo", comment("terzo", 30)], ["primo", comment("primo", 10, closed)], ["secondo", comment("secondo", 20, { status: "in_progress" })]] as never) }))
  rooms.set(ROOM_B, new LiveObject({ comments: new LiveMap([["vecchio", comment("vecchio", 5, closed)]] as never) }))
  rooms.set(ROOM_C, new LiveObject({ comments: new LiveMap() }))
})

describe("lc_pages", () => {
  it("elenca le pagine con commenti, prima quelle con lavoro da fare, senza la stanza di servizio né le pagine vuote", async () => {
    const { out } = await call("lc_pages", {})
    expect(out).toMatch(/^2 pagine con commenti, 1 con commenti da fare/)
    const lines = out.split("\n").filter((l) => l.startsWith("- "))
    expect(lines).toEqual(["- http://localhost:3000/: 1 aperti, 1 presi in carico, 1 chiusi", "- http://localhost:3000/prezzi: 0 aperti, 1 chiusi"])
    expect(out).not.toContain("_ascolto")
    expect(out).not.toContain("sito.it")
  })

  it("con site guarda solo quel sito e usa il suo protocollo", async () => {
    rooms.set(ROOM_C, new LiveObject({ comments: new LiveMap([["x", comment("x", 1)]] as never) }))
    const { out } = await call("lc_pages", { site: "https://sito.it/chi-siamo" })
    expect(out).toContain("- https://sito.it/: 1 aperti, 0 chiusi")
    expect(out).not.toContain("localhost")
    expect((await call("lc_pages", {})).out).toContain("- https://sito.it/")
  })
})

describe("numeri dei pin", () => {
  it("pinNumbers segue l'ordine di creazione, chiusi compresi, come la barra", () => {
    const list = [{ id: "b", createdAt: 2 }, { id: "a", createdAt: 1 }] as CommentData[]
    expect([...pinNumbers(list)]).toEqual([["a", 1], ["b", 2]])
  })

  it("lc_get_pending mostra numero e id", async () => {
    const { out } = await call("lc_get_pending", { url: URL_A })
    expect(out).toContain("## Commento 2 (id secondo)")
    expect(out).toContain("## Commento 3 (id terzo)")
    expect(out).not.toContain("id primo")
  })

  it("gli strumenti accettano il numero del pin al posto dell'id", async () => {
    const { error, out } = await call("lc_resolve", { url: URL_A, commentId: "3" })
    expect(error).toBe(false)
    expect(out).toBe("Commento 3 risolto.")
    expect(rooms.get(ROOM_A)!.get("comments").get("terzo")!.toJSON()).toMatchObject({ status: "resolved" })
    expect((await call("lc_delete", { url: URL_A, commentId: "#1" })).out).toMatch(/^Commento 1 eliminato \(id primo\)/)
  })

  it("l'id funziona ancora e un numero inesistente dà errore", async () => {
    expect((await call("lc_start", { url: URL_A, commentId: "terzo" })).out).toBe("Commento 3 preso in carico.")
    const miss = await call("lc_reply", { url: URL_A, commentId: "9", text: "ok" })
    expect(miss.error).toBe(true)
    expect(miss.out).toMatch(/non trovato/)
  })

  it("il markdown copiato dalla barra porta gli stessi numeri", () => {
    const list = [comment("primo", 10, closed), comment("secondo", 20)].map((c) => c.toJSON() as unknown as CommentData)
    expect(toMarkdown(list, "/")).toContain("## Commento 2 (id secondo)")
    expect(describeComment(list[1])).toContain("## Commento secondo")
  })
})

describe("domini ammessi", () => {
  it("hostMatches: dominio su ogni porta, porta precisa, sottodomini", () => {
    expect(hostMatches("localhost", "localhost:3000")).toBe(true)
    expect(hostMatches("localhost:3000", "localhost:3000")).toBe(true)
    expect(hostMatches("localhost:3000", "localhost:4000")).toBe(false)
    expect(hostMatches("sito.it", "sito.it")).toBe(true)
    expect(hostMatches("sito.it", "altro-sito.it")).toBe(false)
    expect(hostMatches("*.sito.it", "staging.sito.it")).toBe(true)
    expect(hostMatches("*.sito.it", "sito.it")).toBe(false)
    expect(hostMatches("*.sito.it", "malesito.it")).toBe(false)
  })

  const hash = (v: string) => createHash("sha256").update(v).digest("hex")
  const withHosts = (hosts?: string[]) =>
    (process.env.LC_PROJECTS = JSON.stringify({ [P]: { codeHash: hash("codice-pagina"), agentHash: hash("chiave-agente"), hosts } }))
  const login = (origin: string | null, room?: string) =>
    auth(
      new Request("https://x.test/api/auth", {
        method: "POST",
        headers: { "x-forwarded-for": "10.9.0.1", ...(origin ? { origin } : {}) },
        body: JSON.stringify({ project: P, code: "codice-pagina", room }),
      }),
    )

  it("con l'elenco: il codice vale solo dai domini ammessi e apre solo le stanze di quel dominio", async () => {
    withHosts(["sito.it", "localhost"])
    expect((await login("https://sito.it", `lc:${P}/sito.it/`)).status).toBe(200)
    expect(allowed.at(-1)).toBe(`lc:${P}/sito.it/*`)
    expect((await login("http://localhost:5173")).status).toBe(200)
    expect(allowed.at(-1)).toBe(`lc:${P}/localhost:5173/*`)
    expect((await login("https://ladro.it")).status).toBe(403)
    expect((await login(null)).status).toBe(403)
    // da un dominio ammesso non si chiede la stanza di un altro dominio
    expect((await login("https://sito.it", `lc:${P}/localhost:3000/`)).status).toBe(403)
  })

  it("senza elenco vale come prima, da qualsiasi sito", async () => {
    withHosts(undefined)
    expect((await login("https://ovunque.it")).status).toBe(200)
    expect(allowed.at(-1)).toBe(`lc:${P}/*`)
  })
})
