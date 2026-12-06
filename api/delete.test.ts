// lc_delete: elimina solo commenti chiusi, uno per chiamata, solo nelle stanze del progetto della chiave agente.
// Liveblocks è finto: lo Storage sta in memoria, una stanza per id.
import { beforeEach, describe, expect, it, vi } from "vitest"
import { LiveList, LiveMap, LiveObject } from "@liveblocks/client"
import { setProject } from "./_fixtures.js"

const rooms = new Map<string, LiveObject<{ comments: LiveMap<string, LiveObject<Record<string, never>>> }>>()

vi.mock("@liveblocks/node", () => ({
  Liveblocks: class {
    async mutateStorage(roomId: string, fn: (s: { root: unknown }) => void) {
      fn({ root: rooms.get(roomId) ?? new LiveObject({ comments: new LiveMap() }) })
    }
    async getStorageDocument(roomId: string) {
      const map = rooms.get(roomId)?.get("comments")
      return { comments: Object.fromEntries([...(map?.entries() ?? [])].map(([k, v]) => [k, v.toJSON()])) }
    }
    async getRoom() {
      return { metadata: {} }
    }
    async setPresence() {}
  },
}))

const { POST: mcp } = await import("./mcp.js")
const P = "rossi-abc123"
const URL_A = "http://localhost:3000/"
const ROOM_A = `lc:${P}/localhost:3000/`

function comment(id: string, extra: Record<string, unknown>) {
  return new LiveObject({ id, text: "x", createdAt: 1, author: { id: "u1", name: "Anna", color: "#000" }, replies: new LiveList([]), anchor: { tag: "p", path: "p", attrs: {}, url: "/", viewport: 1280 }, ...extra } as never)
}

async function call(name: string, args: Record<string, unknown>, key = `${P}:chiave-agente`) {
  const res = await mcp(
    new Request("https://x.test/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "x-lc-key": key },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    }),
  )
  return { status: res.status, body: (await res.json()) as { result?: { isError?: boolean; content: { text: string }[] } } }
}

const ids = () => [...rooms.get(ROOM_A)!.get("comments").keys()]

beforeEach(() => {
  setProject(P)
  rooms.clear()
  rooms.set(
    ROOM_A,
    new LiveObject({
      comments: new LiveMap([
        ["risolto", comment("risolto", { status: "resolved", resolved: true })],
        ["scartato", comment("scartato", { status: "dismissed", resolved: true })],
        ["vecchio-risolto", comment("vecchio-risolto", { resolved: true })],
        ["aperto", comment("aperto", { status: "open", resolved: false })],
        ["in-carico", comment("in-carico", { status: "in_progress", resolved: false })],
      ] as never),
    }),
  )
})

describe("lc_delete", () => {
  it("elimina un commento risolto, uno scartato e uno nato prima degli stati", async () => {
    for (const id of ["risolto", "scartato", "vecchio-risolto"]) {
      const { body } = await call("lc_delete", { url: URL_A, commentId: id })
      expect(body.result?.isError).toBeFalsy()
    }
    expect(ids()).toEqual(["aperto", "in-carico"])
  })

  it("rifiuta i commenti aperti o presi in carico e non tocca niente", async () => {
    for (const id of ["aperto", "in-carico"]) {
      const { body } = await call("lc_delete", { url: URL_A, commentId: id })
      expect(body.result?.isError).toBe(true)
      expect(body.result?.content[0].text).toMatch(/non chiuso/)
    }
    expect(ids()).toHaveLength(5)
  })

  it("rifiuta un commento che non esiste", async () => {
    const { body } = await call("lc_delete", { url: URL_A, commentId: "nessuno" })
    expect(body.result?.isError).toBe(true)
    expect(ids()).toHaveLength(5)
  })

  it("lavora solo nella stanza del progetto della chiave agente", async () => {
    // stessa pagina, altro progetto nella stessa stanza finta: la chiave di rossi non la raggiunge
    rooms.set(`lc:bianchi-xyz/localhost:3000/`, new LiveObject({ comments: new LiveMap([["altrui", comment("altrui", { status: "resolved", resolved: true })]] as never) }))
    const { body } = await call("lc_delete", { url: URL_A, commentId: "altrui" })
    expect(body.result?.isError).toBe(true)
    expect([...rooms.get(`lc:bianchi-xyz/localhost:3000/`)!.get("comments").keys()]).toEqual(["altrui"])
  })

  it("con il codice della pagina invece della chiave agente risponde 401", async () => {
    const { status } = await call("lc_delete", { url: URL_A, commentId: "risolto" }, `${P}:codice-pagina`)
    expect(status).toBe(401)
    expect(ids()).toHaveLength(5)
  })
})

describe("lc_get_pending con closed", () => {
  it("elenca solo i commenti chiusi", async () => {
    const { body } = await call("lc_get_pending", { url: URL_A, closed: true })
    const out = body.result!.content[0].text
    expect(out).toMatch(/^3 commenti chiusi/)
    expect(out).toContain("Commento risolto")
    expect(out).not.toContain("Commento aperto")
  })
})
