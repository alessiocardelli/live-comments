// Autenticazione delle stanze: la barra manda progetto e codice, qui li controllo
// e do un token valido solo per le stanze di quel progetto (lc:<progetto>/...),
// firmato con la chiave Liveblocks del progetto. Accetta solo il codice della pagina, mai la chiave agente.
// Se il progetto ha l'elenco dei domini, il codice vale solo dalle pagine di quei domini (intestazione Origin,
// che il browser scrive da solo) e il token apre solo le stanze del dominio da cui arriva la richiesta.
// È una barriera per i browser: uno script fuori dal browser può falsare Origin, e resta il limite per IP.
// Insieme al token manda la chiave pubblica con cui la barra verifica le risposte di Claude
// e la firma dell'id della persona (vedi signUserId).
import { Liveblocks } from "@liveblocks/node"
import { clientIp, limited } from "./_limit.js"
import { agentPublicKey, hostMatches, projectHosts, projectSecret, roomPrefix, signUserId, validUserId, validUserSig } from "./_projects.js"

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
}

function reply(status: number, body: string) {
  return new Response(body, { status, headers: { ...CORS, "content-type": "application/json" } })
}

const TOO_MANY = '{"error":"troppe richieste"}'

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS })
}

export async function POST(request: Request) {
  const ip = clientIp(request)
  // ogni cambio di pagina chiede un token: 60 al minuto bastano a chi naviga
  if (limited("auth", ip, [{ windowMs: 60_000, max: 60 }])) return reply(429, TOO_MANY)

  const input = (await request.json().catch(() => null)) as
    | { room?: string; project?: string; code?: string; userId?: string; userSig?: string }
    | null
  // la chiave Liveblocks è quella del progetto: dello studente, o di Alessio per i progetti storici
  const secret = projectSecret(input?.project, input?.code)
  if (!secret || !input?.project) return reply(403, '{"error":"codice non valido"}')
  let prefix = roomPrefix(input.project)
  const hosts = projectHosts(input.project)
  if (hosts) {
    let host = ""
    try {
      host = new URL(request.headers.get("origin") ?? "").host
    } catch {}
    if (!host || !hosts.some((h) => hostMatches(h, host))) return reply(403, '{"error":"dominio non ammesso per questo progetto"}')
    prefix = `${prefix}${host}/`
  }
  if (input.room && !input.room.startsWith(prefix)) return reply(403, '{"error":"stanza fuori dal progetto"}')

  // l'id dell'agente non si prende dal browser; un id non firmato è una persona nuova: massimo 10 all'ora per IP
  if (input.userId === "claude-agent") return reply(403, '{"error":"id riservato"}')
  const userId = validUserId(input.userId) ? input.userId : "anonimo"
  if (!validUserSig(input.project, userId, input.userSig) && limited("auth-new-user", ip, [{ windowMs: 3_600_000, max: 10 }])) {
    return reply(429, TOO_MANY)
  }

  const session = new Liveblocks({ secret }).prepareSession(userId)
  session.allow(`${prefix}*`, session.FULL_ACCESS)
  const { status, body } = await session.authorize()
  if (status !== 200) return reply(status, body)
  return reply(200, JSON.stringify({ ...JSON.parse(body), agentKey: agentPublicKey(), userSig: signUserId(input.project, userId) }))
}
