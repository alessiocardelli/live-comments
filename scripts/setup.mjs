// Genera i codici di un progetto e le variabili da mettere sul proprio hosting.
// Uso: npm run setup -- <nome-progetto> <indirizzo-del-tuo-server> [domini ammessi, separati da virgola]
// Domini: dove vale il codice della pagina, es. "staging.sito.it,localhost". Predefinito: localhost
// Per aggiungere un progetto a quelli che hai già, passa LC_PROJECTS attuale nell'ambiente.
import { createHash, randomBytes } from "node:crypto"

const [name, url, hostList = "localhost"] = process.argv.slice(2)
const hosts = hostList.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean)
if (!name || !/^[a-z0-9-]{1,48}$/.test(name) || !url || !hosts.every((h) => /^(\*\.)?[a-z0-9.-]+(:\d+)?$/.test(h))) {
  console.error("Uso: npm run setup -- <nome-progetto: minuscole, numeri, trattini> <https://il-tuo-server> [sito.it,*.anteprime.it,localhost]")
  process.exit(1)
}
const origin = new URL(url).origin
const random = () => randomBytes(24).toString("base64url")
const hash = (v) => createHash("sha256").update(v).digest("hex")
const code = random()
const agentKey = random()
const projects = { ...JSON.parse(process.env.LC_PROJECTS || "{}"), [name]: { codeHash: hash(code), agentHash: hash(agentKey), hosts } }

console.log(`
Variabili sul server (segrete):
LIVEBLOCKS_SECRET_KEY=<la tua Secret key, sk_...>
${process.env.LC_PROJECTS ? "LC_SIGNING_KEY: lascia quella che hai" : `LC_SIGNING_KEY=${random()}`}
LC_PROJECTS=${JSON.stringify(projects)}

Domini ammessi per ${name}: ${hosts.join(", ")} (il codice della pagina vale solo lì; per cambiarli modifica "hosts" in LC_PROJECTS)

Script da mettere nel sito (solo sviluppo e anteprime):
<script src="${origin}/live-comments.js" data-project="${name}" data-code="${code}" defer></script>

Comando per Claude Code (la chiave agente non va mai nel sito):
claude mcp add --transport http live-comments ${origin}/api/mcp --header "X-LC-Key: ${name}:${agentKey}"

I codici non si recuperano: salvali ora.
`)
