// Collegamento alla stanza Liveblocks: una stanza per pagina (progetto + host + percorso).
// I commenti stanno nello Storage (non nel prodotto Comments di Liveblocks,
// che sul piano gratuito si ferma a 200 commenti).
import { createClient, LiveList, LiveMap, LiveObject, type Lson, type Room } from "@liveblocks/client"
import type { Anchor } from "./anchor"
import { newId, type Person } from "./identity"
import type { Status } from "./comments"
import { importAgentKey } from "./signature"

export type Reply = {
  id: string
  author: Person
  text: string
  createdAt: number
  editedAt?: number
  // firma del server MCP sulle risposte di Claude (vedi api/_projects.ts)
  sig?: string
}

// cosa vedeva chi ha commentato, utile all'agente per riprodurre il problema
export type PageContext = {
  viewport: { w: number; h: number }
  scrollY: number
  errors: string[]
}

export interface CommentData {
  id: string
  author: Person
  text: string
  createdAt: number
  // resolved resta vero anche per "scartato": i client vecchi lo leggono così
  resolved: boolean
  status?: Status
  editedAt?: number
  page?: PageContext
  anchor: Anchor
  replies: Reply[]
}

export type Presence = {
  person: Person | null
  cursor: { x: number; y: number } | null
  // id del commento su cui sta lavorando (lo usa l'agente) e cosa sta facendo
  focus?: string | null
  activity?: string | null
}

type CommentLive = LiveObject<{
  id: string
  author: Person
  text: string
  createdAt: number
  resolved: boolean
  status?: Status
  editedAt?: number
  page?: PageContext
  anchor: Anchor
  replies: LiveList<Lson>
}>

type Storage = { comments: LiveMap<string, CommentLive> }

export interface Other {
  connectionId: number
  presence: Presence
}

export interface RoomState {
  status: string
  // vero quando i commenti sono arrivati dal server (prima la lista vuota non vuol dire "nessun commento")
  loaded: boolean
  comments: CommentData[]
  others: Other[]
}

// le stanze sono separate per progetto: due siti su localhost:3000 di progetti diversi non si vedono
export function roomIdFor(project: string, location: Location): string {
  return `lc:${project}/${location.host}${location.pathname}`
}

// Claude in presenza solo se l'id della connessione, che arriva dal token firmato dal server, è quello dell'agente:
// "agent" nella presenza lo può scrivere chiunque dal browser
export const AGENT_USER_ID = "claude-agent"
export function trustedPresence(userId: string | undefined, p: Presence): Presence {
  if (!p.person) return p
  const agent = userId === AGENT_USER_ID
  return p.person.agent === agent ? p : { ...p, person: { ...p.person, agent } }
}

// firma dell'id della persona data da /api/auth: senza, ogni visita conta come persona nuova
const SIG_KEY = "live-comments:user-sig"
function loadUserSig(project: string, userId: string): string | undefined {
  try {
    return (JSON.parse(localStorage.getItem(SIG_KEY) ?? "{}") as Record<string, string>)[`${project}|${userId}`]
  } catch {
    return undefined
  }
}
function saveUserSig(project: string, userId: string, sig: string) {
  try {
    const all = JSON.parse(localStorage.getItem(SIG_KEY) ?? "{}") as Record<string, string>
    all[`${project}|${userId}`] = sig
    localStorage.setItem(SIG_KEY, JSON.stringify(all))
  } catch {
    // archivio non disponibile: la firma vale solo per questa visita
  }
}

export type Auth = { endpoint: string; project: string; code: string; userId: () => string }

export function connect(auth: Auth, roomId: string, onChange: (s: RoomState) => void) {
  // chiave pubblica per verificare le risposte di Claude: arriva con il primo token
  let gotKey: (k: CryptoKey | null) => void = () => {}
  const agentKey = new Promise<CryptoKey | null>((r) => (gotKey = r))
  const client = createClient({
    throttle: 32,
    // il token arriva dal nostro server solo con il codice giusto del progetto
    authEndpoint: async (room) => {
      const userId = auth.userId()
      const res = await fetch(auth.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ room, project: auth.project, code: auth.code, userId, userSig: loadUserSig(auth.project, userId) }),
      })
      if (!res.ok) throw new Error(`[live-comments] accesso negato (${res.status})`)
      const { token, agentKey: raw, userSig } = (await res.json()) as { token: string; agentKey?: string; userSig?: string }
      if (typeof userSig === "string") saveUserSig(auth.project, userId, userSig)
      gotKey(typeof raw === "string" ? await importAgentKey(raw) : null)
      return { token }
    },
  })
  const { room, leave } = client.enterRoom(roomId, {
    initialPresence: { person: null, cursor: null } as Presence,
    initialStorage: { comments: new LiveMap() },
  }) as unknown as { room: Room<Presence, Storage>; leave: () => void }

  let comments: CommentData[] = []
  let map: LiveMap<string, CommentLive> | null = null

  const emit = () =>
    onChange({
      status: room.getStatus(),
      loaded: map !== null,
      comments,
      others: room.getOthers().map((o) => ({ connectionId: o.connectionId, presence: trustedPresence(o.id, o.presence as Presence) })),
    })

  const readComments = () => {
    if (!map) return
    const plain = Object.values(map.toJSON()) as unknown as CommentData[]
    // i commenti li scrivono solo le persone (Claude risponde e basta): un autore "agent" scritto dal browser non vale
    comments = plain.map((c) => (c.author.agent ? { ...c, author: { ...c.author, agent: false } } : c)).sort((a, b) => a.createdAt - b.createdAt)
  }

  const unsubs = [room.subscribe("others", emit), room.subscribe("status", emit)]

  room.getStorage().then(({ root }) => {
    map = root.get("comments")
    readComments()
    emit()
    unsubs.push(
      room.subscribe(map, () => {
        readComments()
        emit()
      }, { isDeep: true }),
    )
  })

  return {
    project: auth.project,
    agentKey,
    setPresence(patch: Partial<Presence>) {
      room.updatePresence(patch)
    },
    addComment(author: Person, text: string, anchor: Anchor, page?: PageContext) {
      if (!map) return
      const id = newId()
      map.set(
        id,
        new LiveObject({ id, author, text, createdAt: Date.now(), resolved: false, status: "open", page, anchor, replies: new LiveList<Lson>([]) }),
      )
      return id
    },
    // rimette un commento eliminato (Annulla), con lo stesso id e le sue risposte
    restoreComment(c: CommentData) {
      if (!map) return
      const { replies, ...rest } = c
      map.set(c.id, new LiveObject({ ...rest, replies: new LiveList<Lson>(replies as unknown as Lson[]) }) as CommentLive)
    },
    editComment(commentId: string, text: string) {
      map?.get(commentId)?.update({ text, editedAt: Date.now() })
    },
    editReply(commentId: string, replyId: string, text: string) {
      const list = map?.get(commentId)?.get("replies")
      if (!list) return
      const i = list.findIndex((r) => (r as unknown as Reply).id === replyId)
      if (i >= 0) list.set(i, { ...(list.get(i) as unknown as Reply), text, editedAt: Date.now() })
    },
    addReply(commentId: string, author: Person, text: string) {
      map?.get(commentId)?.get("replies").push({ id: newId(), author, text, createdAt: Date.now() } satisfies Reply)
    },
    setStatus(commentId: string, status: Status) {
      map?.get(commentId)?.update({ status, resolved: status === "resolved" || status === "dismissed" })
    },
    deleteComment(commentId: string) {
      map?.delete(commentId)
    },
    leave() {
      unsubs.forEach((u) => u())
      leave()
      client.logout()
    },
  }
}

export type Connection = ReturnType<typeof connect>
