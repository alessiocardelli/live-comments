// Server autonomo (server/standalone.ts) per chi non usa Vercel: serve i file di dist/ e le due funzioni di api/.
// Costruzione e avvio: npm run build:server && npm start
// Variabili: vedi README. PORT (predefinita 3000). TRUST_PROXY=1 se sta dietro un proxy che scrive x-forwarded-for.
import { readFile } from "node:fs/promises"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import { extname, join, normalize, resolve, sep } from "node:path"
import * as auth from "../api/auth"
import * as mcp from "../api/mcp"

type Handlers = Record<string, ((request: Request) => Response | Promise<Response>) | undefined>
const API: Record<string, Handlers> = { "/api/auth": auth as Handlers, "/api/mcp": mcp as Handlers }
const TYPES: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
}
const STATIC = resolve("dist")
const MAX_BODY = 100_000

async function toRequest(req: IncomingMessage, url: URL): Promise<Request | null> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY) return null
    chunks.push(chunk as Buffer)
  }
  const headers = new Headers()
  for (const [key, value] of Object.entries(req.headers)) {
    if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value)
  }
  // senza un proxy fidato l'IP è quello della connessione, non quello che dichiara chi chiama
  if (process.env.TRUST_PROXY !== "1") headers.set("x-forwarded-for", req.socket.remoteAddress ?? "sconosciuto")
  const hasBody = req.method !== "GET" && req.method !== "HEAD"
  return new Request(url, { method: req.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined })
}

async function serveFile(path: string, res: ServerResponse) {
  const file = join(STATIC, normalize(path.endsWith("/") ? `${path}index.html` : path))
  if (!file.startsWith(STATIC + sep)) return res.writeHead(404).end()
  try {
    const body = await readFile(file)
    res.writeHead(200, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      "cache-control": "public, max-age=0, must-revalidate",
    })
    res.end(body)
  } catch {
    // /guida senza barra finale
    if (!extname(path) && !path.endsWith("/")) return res.writeHead(308, { location: `${path}/` }).end()
    res.writeHead(404).end()
  }
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`)
    const handlers = API[url.pathname]
    if (!handlers) return void (await serveFile(url.pathname, res))
    const handler = handlers[req.method ?? "GET"]
    if (!handler) return void res.writeHead(405).end()
    const request = await toRequest(req, url)
    if (!request) return void res.writeHead(413).end()
    const response = await handler(request)
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  } catch (e) {
    console.error(e)
    if (!res.headersSent) res.writeHead(500)
    res.end()
  }
}).listen(Number(process.env.PORT ?? 3000), () => console.log(`live-comments su http://localhost:${process.env.PORT ?? 3000}`))
