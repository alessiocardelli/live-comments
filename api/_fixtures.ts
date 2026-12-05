// Solo per i test: un progetto finto con codice "codice-pagina" e chiave agente "chiave-agente"
import { createHash } from "node:crypto"

const hash = (v: string) => createHash("sha256").update(v).digest("hex")

export function setProject(name: string) {
  process.env.LC_SIGNING_KEY = "chiave-di-prova"
  process.env.LIVEBLOCKS_SECRET_KEY = "sk_dev_abcdefghijklmnopqrstuvwxyz0123456789"
  process.env.LC_PROJECTS = JSON.stringify({ [name]: { codeHash: hash("codice-pagina"), agentHash: hash("chiave-agente") } })
}
