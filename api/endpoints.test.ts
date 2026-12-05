import { beforeEach, describe, expect, it } from "vitest"
import { POST as auth } from "./auth.js"
import { POST as mcp } from "./mcp.js"
import { setProject } from "./_fixtures.js"

beforeEach(() => {
  setProject("rossi-abc123")
})

describe("chi entra dove", () => {
  it("l'MCP rifiuta il codice della pagina", async () => {
    const res = await mcp(
      new Request("https://x.test/api/mcp", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "x-lc-key": "rossi-abc123:codice-pagina" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      }),
    )
    expect(res.status).toBe(401)
  })

  it("/api/auth rifiuta la chiave agente", async () => {
    const res = await auth(
      new Request("https://x.test/api/auth", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ project: "rossi-abc123", code: "chiave-agente", room: "lc:rossi-abc123/x/" }),
      }),
    )
    expect(res.status).toBe(403)
  })
})
