// Server MCP: fa entrare Claude nelle stanze dei commenti come partecipante.
// Claude compare negli avatar, il suo "cursore" si posa sul commento a cui sta lavorando,
// risponde nei thread e chiude i commenti, tutto in tempo reale per chi è sulla pagina.
// Avvio: node mcp/server.ts (Node 22+ esegue TypeScript da solo)
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { createClient, LiveList, LiveMap, LiveObject, type Lson } from "@liveblocks/client"
import { Liveblocks } from "@liveblocks/node"
import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { z } from "zod"
import type { CommentData, Presence } from "../src/room.ts"
import type { Person } from "../src/identity.ts"
import { asksClaude, describe, isClosed, mentionsClaude, type Status } from "../src/comments.ts"

const envFile = fileURLToPath(new URL("../.env.local", import.meta.url))
if (existsSync(envFile)) process.loadEnvFile(envFile)
const secret = process.env.LIVEBLOCKS_SECRET_KEY
if (!secret) throw new Error("Manca LIVEBLOCKS_SECRET_KEY")
const liveblocks = new Liveblocks({ secret })

const CLAUDE: Person = { id: "claude-agent", name: "Claude", color: "#334155", agent: true }
const IDLE_MS = 5 * 60 * 1000

// Claude entra con la chiave segreta: il token vale solo per la stanza richiesta
const client = createClient({
  throttle: 80,
  authEndpoint: async (room) => {
    const session = liveblocks.prepareSession(CLAUDE.id)
    if (room) session.allow(room, session.FULL_ACCESS)
    const { body } = await session.authorize()
    return JSON.parse(body)
  },
})

type CommentLive = LiveObject<{ resolved: boolean; status?: Status; replies: LiveList<Lson> } & Record<string, Lson>>

interface Joined {
  roomId: string
  room: ReturnType<typeof client.enterRoom>["room"]
  leave: () => void
  map: LiveMap<string, CommentLive>
  timer: NodeJS.Timeout
  // ascolti di lc_watch in corso: finché ce n'è uno, Claude non esce dalla stanza
  watching: number
}

const joined = new Map<string, Joined>()

// stessa regola della barra: una stanza per host + percorso
function roomIdFor(url: string): string {
  const u = new URL(url)
  return `lc:${u.host}${u.pathname}`
}

async function join(url: string): Promise<Joined> {
  const roomId = roomIdFor(url)
  const existing = joined.get(roomId)
  if (existing) {
    existing.timer.refresh()
    return existing
  }
  const { room, leave } = client.enterRoom(roomId, {
    initialPresence: { person: CLAUDE, cursor: null, focus: null, activity: null },
    initialStorage: { comments: new LiveMap() },
  })
  const { root } = await room.getStorage()
  const map = root.get("comments") as unknown as LiveMap<string, CommentLive>
  // dopo un po' di inattività Claude esce dalla stanza
  const timer = setTimeout(() => {
    if (j.watching > 0) {
      timer.refresh()
      return
    }
    leave()
    joined.delete(roomId)
  }, IDLE_MS)
  const j: Joined = { roomId, room, leave, map, timer, watching: 0 }
  joined.set(roomId, j)
  return j
}

function readComments(j: Joined): CommentData[] {
  return (Object.values(j.map.toJSON()) as unknown as CommentData[]).sort((a, b) => a.createdAt - b.createdAt)
}

function setFocus(j: Joined, focus: string | null, activity: string | null) {
  j.room.updatePresence({ focus, activity } satisfies Partial<Presence>)
}

function text(t: string) {
  return { content: [{ type: "text" as const, text: t }] }
}

function setStatus(c: CommentLive, status: Status) {
  c.update({ status, resolved: status === "resolved" || status === "dismissed" })
}

function find(j: Joined, commentId: string): CommentLive {
  const c = j.map.get(commentId)
  if (!c) throw new Error(`Commento ${commentId} non trovato in ${j.roomId}`)
  return c
}

const server = new McpServer({ name: "live-comments", version: "0.1.0" })
const urlArg = z.string().url().describe("Indirizzo completo della pagina, es. http://localhost:5179/")

server.registerTool(
  "lc_get_pending",
  {
    description:
      "Entra nella stanza della pagina e restituisce i commenti aperti, con la descrizione dell'elemento commentato (tag, selettore, testo, contesto) per trovarlo nel codice.",
    inputSchema: { url: urlArg },
  },
  async ({ url }) => {
    const j = await join(url)
    // prima quelli che chiamano @Claude
    const open = readComments(j)
      .filter((c) => !isClosed(c))
      .sort((a, b) => Number(asksClaude(b)) - Number(asksClaude(a)))
    if (!open.length) return text(`Nessun commento aperto su ${url}.`)
    return text(`${open.length} commenti aperti su ${url}\n\n${open.map(describe).join("\n\n")}`)
  },
)

server.registerTool(
  "lc_start",
  {
    description:
      "Prende in carico un commento: lo stato diventa 'preso in carico' e il tuo cursore si posa sul suo pin per tutte le persone sulla pagina. Chiamalo prima di modificare il codice.",
    inputSchema: { url: urlArg, commentId: z.string(), activity: z.string().max(40).optional().describe("Cosa stai facendo, es. 'sta correggendo'") },
  },
  async ({ url, commentId, activity }) => {
    const j = await join(url)
    setStatus(find(j, commentId), "in_progress")
    setFocus(j, commentId, activity ?? "sta lavorando")
    return text(`Commento ${commentId} preso in carico.`)
  },
)

server.registerTool(
  "lc_reply",
  {
    description: "Risponde nel thread di un commento, come Claude.",
    inputSchema: { url: urlArg, commentId: z.string(), text: z.string().min(1) },
  },
  async ({ url, commentId, text: body }) => {
    const j = await join(url)
    setFocus(j, commentId, "sta scrivendo")
    find(j, commentId).get("replies").push({ id: crypto.randomUUID(), author: CLAUDE, text: body, createdAt: Date.now() })
    return text("Risposta pubblicata.")
  },
)

server.registerTool(
  "lc_resolve",
  {
    description: "Chiude un commento dopo averlo sistemato. Con 'text' lascia prima una risposta che spiega cosa hai fatto.",
    inputSchema: { url: urlArg, commentId: z.string(), text: z.string().optional() },
  },
  async ({ url, commentId, text: body }) => {
    const j = await join(url)
    const c = find(j, commentId)
    if (body) c.get("replies").push({ id: crypto.randomUUID(), author: CLAUDE, text: body, createdAt: Date.now() })
    setStatus(c, "resolved")
    setFocus(j, null, null)
    return text("Commento risolto.")
  },
)

server.registerTool(
  "lc_dismiss",
  {
    description:
      "Scarta un commento che non va fatto (già a posto, fuori scope, non chiaro, in contrasto con altre decisioni). Il motivo resta nel thread come tua risposta.",
    inputSchema: { url: urlArg, commentId: z.string(), reason: z.string().min(1).describe("Perché lo scarti, in una frase") },
  },
  async ({ url, commentId, reason }) => {
    const j = await join(url)
    const c = find(j, commentId)
    c.get("replies").push({ id: crypto.randomUUID(), author: CLAUDE, text: `Scartato: ${reason}`, createdAt: Date.now() })
    setStatus(c, "dismissed")
    setFocus(j, null, null)
    return text("Commento scartato.")
  },
)

server.registerTool(
  "lc_watch",
  {
    description:
      "Resta in ascolto sulla pagina e torna appena arriva un nuovo commento aperto di una persona, oppure una risposta che chiama @Claude in un thread esistente. Usalo in ciclo per lavorare in diretta mentre il team commenta: chi scrive @Claude ti sta chiedendo di intervenire.",
    inputSchema: { url: urlArg, timeoutSeconds: z.number().int().min(5).max(600).default(120) },
  },
  async ({ url, timeoutSeconds }) => {
    const j = await join(url)
    const seen = new Set(readComments(j).flatMap((c) => [c.id, ...c.replies.map((r) => r.id)]))
    setFocus(j, null, "in ascolto")
    j.watching++
    let why = "Nuovo commento"
    const found = await new Promise<CommentData | null>((done) => {
      const stop = j.room.subscribe(
        j.map,
        () => {
          const all = readComments(j)
          let fresh = all.find((c) => !seen.has(c.id) && !isClosed(c) && !c.author.agent)
          if (fresh && mentionsClaude(fresh.text)) why = "Nuovo commento che chiama @Claude"
          if (!fresh) {
            fresh = all.find((c) => c.replies.some((r) => !seen.has(r.id) && !r.author.agent && mentionsClaude(r.text)))
            if (fresh) why = "Risposta che chiama @Claude in questo thread"
          }
          if (fresh) {
            stop()
            clearTimeout(t)
            done(fresh)
          }
        },
        { isDeep: true },
      )
      const t = setTimeout(() => {
        stop()
        done(null)
      }, timeoutSeconds * 1000)
    })
    j.watching--
    setFocus(j, null, null)
    j.timer.refresh()
    return text(found ? `${why}:\n\n${describe(found)}` : `Nessun nuovo commento in ${timeoutSeconds} secondi.`)
  },
)

await server.connect(new StdioServerTransport())

// quando Claude Code chiude la sessione, Claude esce da tutte le stanze
process.stdin.on("end", () => {
  for (const j of joined.values()) j.leave()
  process.exit(0)
})
