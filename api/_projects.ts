// Progetti e codici. Ogni installazione serve solo i progetti di chi l'ha pubblicata:
// - LIVEBLOCKS_SECRET_KEY: la sua chiave Liveblocks
// - LC_PROJECTS: {"nome": {"codeHash": "<sha256>", "agentHash": "<sha256>", "hosts": ["sito.it", "localhost"]}}, si genera con "npm run setup"
// - LC_SIGNING_KEY: firma le risposte di Claude e gli id delle persone
// Due codici per progetto: il codice della pagina (sta nello script, quindi è pubblico nell'HTML)
// apre solo le stanze dalla barra; la chiave agente apre solo l'MCP.
// Ogni progetto vede solo le stanze che iniziano con lc:<progetto>/
import { createHash, createHmac, createPrivateKey, createPublicKey, sign, timingSafeEqual, verify, type KeyObject } from "node:crypto"
import { replyPayload } from "../src/comments.js"
import type { Reply } from "../src/room.js"

function equal(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b)
}

// Rotazione: chi cambia LC_SIGNING_KEY mette la vecchia in LC_SIGNING_KEY_PREVIOUS.
// Le firme nuove usano la nuova, quelle vecchie restano valide con la precedente; poi la precedente si toglie.
function masterKey(): string {
  const key = process.env.LC_SIGNING_KEY
  if (!key) throw new Error("Manca LC_SIGNING_KEY")
  return key
}

function masterKeys(): string[] {
  const previous = process.env.LC_SIGNING_KEY_PREVIOUS
  return previous ? [masterKey(), previous] : [masterKey()]
}

// hosts: domini da cui vale il codice della pagina. Senza elenco vale da qualsiasi sito (installazioni vecchie)
type Project = { codeHash: string; agentHash?: string; hosts?: string[] }

function entryOf(project: string): Project | undefined {
  return (JSON.parse(process.env.LC_PROJECTS ?? "{}") as Record<string, Project>)[project]
}

function unlock(kind: "page" | "agent", project: unknown, code: unknown): string | null {
  if (typeof project !== "string" || typeof code !== "string" || !/^[a-z0-9-]{1,48}$/.test(project)) return null
  const entry = entryOf(project)
  // progetto senza agentHash: l'MCP resta chiuso
  const hash = kind === "page" ? entry?.codeHash : entry?.agentHash
  if (!hash || !equal(createHash("sha256").update(code).digest(), Buffer.from(hash, "hex"))) return null
  return process.env.LIVEBLOCKS_SECRET_KEY ?? null
}

// chiave Liveblocks del progetto dal codice della pagina (per /api/auth), oppure null
export function projectSecret(project: unknown, code: unknown): string | null {
  return unlock("page", project, code)
}

// Un dominio dell'elenco vale così:
// - "sito.it" solo quel dominio, su qualsiasi porta ("localhost" = tutte le porte del computer)
// - "localhost:3000" solo quella porta
// - "*.sito.it" i sottodomini di sito.it (non sito.it stesso)
export function hostMatches(pattern: string, host: string): boolean {
  const p = pattern.trim().toLowerCase()
  const h = host.toLowerCase()
  const hostname = h.replace(/:\d+$/, "")
  if (p.startsWith("*.")) return hostname.endsWith(p.slice(1))
  return /:\d+$/.test(p) ? p === h : p === hostname
}

// null = nessun elenco, il codice vale ovunque
export function projectHosts(project: string): string[] | null {
  const hosts = entryOf(project)?.hosts
  return Array.isArray(hosts) && hosts.length ? hosts : null
}

// chiave Liveblocks del progetto dalla chiave agente (per /api/mcp), oppure null
export function agentSecret(project: unknown, key: unknown): string | null {
  return unlock("agent", project, key)
}

// Firma delle risposte di Claude: Ed25519, seme di 32 byte ricavato da LC_SIGNING_KEY con un'etichetta propria.
// La barra riceve la chiave pubblica da /api/auth e mostra come Claude solo le risposte firmate,
// perché author.agent lo può scrivere chiunque dal browser.
// PKCS8 di una chiave Ed25519 = questo prefisso fisso più il seme
const ED25519_PKCS8 = Buffer.from("302e020100300506032b657004220420", "hex")

function signingKey(key = masterKey()): KeyObject {
  const seed = createHash("sha256").update(`lc-agent-sign-v1:${key}`).digest()
  return createPrivateKey({ key: Buffer.concat([ED25519_PKCS8, seed]), format: "der", type: "pkcs8" })
}

// chiave pubblica grezza (32 byte) in base64url, da importare con WebCrypto
export function agentPublicKey(): string {
  const jwk = createPublicKey(signingKey()).export({ format: "jwk" })
  if (!jwk.x) throw new Error("Chiave pubblica non disponibile")
  return jwk.x
}

export function signReply(project: string, commentId: string, r: Omit<Reply, "sig" | "author">): string {
  return sign(null, Buffer.from(replyPayload(project, commentId, r)), signingKey()).toString("base64url")
}

export function isSignedReply(project: string, commentId: string, r: Reply): boolean {
  if (!r.author.agent || typeof r.sig !== "string") return false
  const sig = r.sig
  return masterKeys().some((key) => {
    try {
      return verify(null, Buffer.from(replyPayload(project, commentId, r)), createPublicKey(signingKey(key)), Buffer.from(sig, "base64url"))
    } catch {
      return false
    }
  })
}

// Id delle persone: lo propone il browser, il server lo firma la prima volta (con un limite di id nuovi per IP)
// e da lì in poi accetta solo id firmati. Così non si creano utenti attivi Liveblocks a raffica.
export const AGENT_USER_ID = "claude-agent"

export function validUserId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9-]{1,64}$/.test(id) && id !== AGENT_USER_ID
}

export function signUserId(project: string, userId: string, key = masterKey()): string {
  return createHmac("sha256", `lc-user-v1:${key}`).update(`${project}|${userId}`).digest("base64url")
}

export function validUserSig(project: string, userId: string, sig: unknown): boolean {
  return typeof sig === "string" && masterKeys().some((key) => equal(Buffer.from(sig), Buffer.from(signUserId(project, userId, key))))
}

export function roomPrefix(project: string): string {
  return `lc:${project}/`
}

// stessa regola della barra: una stanza per progetto + host + percorso
export function roomFor(project: string, url: string): string {
  const u = new URL(url)
  return `${roomPrefix(project)}${u.host}${u.pathname}`
}
