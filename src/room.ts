// Collegamento alla stanza Liveblocks: una stanza per pagina (host + percorso).
// I commenti stanno nello Storage (non nel prodotto Comments di Liveblocks,
// che sul piano gratuito si ferma a 200 commenti).
import { createClient, LiveList, LiveMap, LiveObject, type Lson, type Room } from "@liveblocks/client"
import type { Anchor } from "./anchor"
import type { Person } from "./identity"
import type { Status } from "./comments"

export type Reply = {
  id: string
  author: Person
  text: string
  createdAt: number
  editedAt?: number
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

export function roomIdFor(location: Location): string {
  return `lc:${location.host}${location.pathname}`
}

export type Auth = { endpoint: string; project: string; code: string; userId: () => string }

export function connect(auth: Auth, roomId: string, onChange: (s: RoomState) => void) {
  const client = createClient({
    throttle: 32,
    // il token arriva dal nostro server solo con il codice giusto del progetto
    authEndpoint: async (room) => {
      const res = await fetch(auth.endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ room, project: auth.project, code: auth.code, userId: auth.userId() }),
      })
      if (!res.ok) throw new Error(`[live-comments] accesso negato (${res.status})`)
      return res.json()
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
      others: room.getOthers().map((o) => ({ connectionId: o.connectionId, presence: o.presence as Presence })),
    })

  const readComments = () => {
    if (!map) return
    const plain = Object.values(map.toJSON()) as unknown as CommentData[]
    comments = plain.sort((a, b) => a.createdAt - b.createdAt)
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
    setPresence(patch: Partial<Presence>) {
      room.updatePresence(patch)
    },
    addComment(author: Person, text: string, anchor: Anchor, page?: PageContext) {
      if (!map) return
      const id = crypto.randomUUID()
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
      map?.get(commentId)?.get("replies").push({ id: crypto.randomUUID(), author, text, createdAt: Date.now() } satisfies Reply)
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
