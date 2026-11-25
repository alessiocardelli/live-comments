// Autenticazione delle stanze: la barra manda progetto e codice, qui controllo il codice
// (ne tengo solo l'impronta SHA-256) e do un token valido solo per le stanze di quel progetto.
// Configurazione in LC_PROJECTS (variabile Vercel), esempio:
// {"design-code": {"codeHash": "…", "rooms": ["lc:design-code.alessiocardelli.com"]}}
import { Liveblocks } from "@liveblocks/node"
import { createHash, timingSafeEqual } from "node:crypto"

type Project = { codeHash: string; rooms: string[] }

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
}

function reply(status: number, body: string) {
  return new Response(body, { status, headers: { ...CORS, "content-type": "application/json" } })
}

function sameHash(code: string, expected: string): boolean {
  const got = createHash("sha256").update(code).digest()
  const want = Buffer.from(expected, "hex")
  return want.length === got.length && timingSafeEqual(got, want)
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

export async function POST(request: Request) {
  const secret = process.env.LIVEBLOCKS_SECRET_KEY
  const projects = JSON.parse(process.env.LC_PROJECTS ?? "{}") as Record<string, Project>
  if (!secret) return reply(500, '{"error":"configurazione mancante"}')

  const input = (await request.json().catch(() => null)) as { room?: string; project?: string; code?: string; userId?: string } | null
  const project = input?.project ? projects[input.project] : undefined
  if (!project || typeof input?.code !== "string" || !sameHash(input.code, project.codeHash)) {
    return reply(403, '{"error":"codice non valido"}')
  }
  if (input.room && !project.rooms.some((prefix) => input.room!.startsWith(prefix))) {
    return reply(403, '{"error":"stanza fuori dal progetto"}')
  }

  const userId = (input.userId ?? "anonimo").slice(0, 64)
  const session = new Liveblocks({ secret }).prepareSession(userId)
  for (const prefix of project.rooms) session.allow(`${prefix}*`, session.FULL_ACCESS)
  const { status, body } = await session.authorize()
  return reply(status, body)
}
