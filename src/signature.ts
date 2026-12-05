// Verifica nel browser delle risposte di Claude, con WebCrypto (Ed25519).
// La chiave pubblica arriva da /api/auth insieme al token.
import { replyPayload } from "./comments"
import type { Reply } from "./room"

function fromBase64url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"))
  return Uint8Array.from(bin, (ch) => ch.charCodeAt(0))
}

// null se il browser non conosce Ed25519: in quel caso nessuna risposta si mostra come Claude
export async function importAgentKey(raw: string): Promise<CryptoKey | null> {
  try {
    return await crypto.subtle.importKey("raw", fromBase64url(raw), { name: "Ed25519" }, false, ["verify"])
  } catch {
    return null
  }
}

export async function verifyReply(key: CryptoKey, project: string, commentId: string, r: Reply): Promise<boolean> {
  if (!r.author.agent || typeof r.sig !== "string") return false
  try {
    return await crypto.subtle.verify("Ed25519", key, fromBase64url(r.sig), new TextEncoder().encode(replyPayload(project, commentId, r)))
  } catch {
    return false
  }
}
