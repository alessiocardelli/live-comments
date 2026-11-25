// Punto di ingresso:
// <script src=".../live-comments.js" data-project="nome" data-code="codice"></script>
// Il server (api/auth) controlla il codice del progetto e apre solo le stanze di quel progetto.
// La barra vive in uno Shadow DOM appeso al body, isolata dal CSS del sito.
import { render } from "preact"
import { connect, roomIdFor, type Auth, type Connection, type RoomState } from "./room"
import { loadIdentity } from "./identity"
import { watchErrors } from "./page-context"
import { styles } from "./ui/styles"
import { App } from "./ui/app"

function readConfig(): Auth | null {
  const script = (document.currentScript as HTMLScriptElement | null) ?? document.querySelector<HTMLScriptElement>("script[data-project][src*='live-comments']")
  const project = script?.dataset.project ?? (import.meta.env.DEV ? import.meta.env.VITE_LC_PROJECT : undefined)
  const code = script?.dataset.code ?? (import.meta.env.DEV ? import.meta.env.VITE_LC_CODE : undefined)
  if (!project || !code) return null
  // l'indirizzo di autenticazione sta accanto allo script; in sviluppo si usa quello online
  const endpoint =
    script?.dataset.auth ??
    (import.meta.env.DEV ? import.meta.env.VITE_LC_AUTH_URL : script?.src ? new URL("/api/auth", script.src).href : undefined)
  if (!endpoint) return null
  return { endpoint, project, code, userId: () => loadIdentity()?.id ?? "anonimo" }
}

function start() {
  const auth = readConfig()
  if (!auth) {
    console.warn("[live-comments] mancano data-project e data-code sullo script")
    return
  }
  watchErrors()

  const host = document.createElement("live-comments")
  host.style.cssText = "position:absolute;top:0;left:0;width:0;height:0;z-index:2147483647;"
  document.body.append(host)
  const shadow = host.attachShadow({ mode: "open" })
  const style = document.createElement("style")
  style.textContent = styles
  shadow.append(style)
  const mount = document.createElement("div")
  shadow.append(mount)

  let roomId = ""
  let conn: Connection | null = null

  // una stanza per pagina: entro in quella dell'indirizzo attuale
  const enter = () => {
    conn?.leave()
    roomId = roomIdFor(location)
    // lo stato della stanza arriva prima che la UI sia pronta: tengo l'ultimo e lo passo a chi si iscrive
    let last: RoomState | null = null
    let listener: ((s: RoomState) => void) | null = null
    conn = connect(auth, roomId, (s) => {
      last = s
      listener?.(s)
    })
    const subscribe = (fn: (s: RoomState) => void) => {
      listener = fn
      if (last) fn(last)
      return () => {
        listener = null
      }
    }
    // key: cambiando pagina la barra riparte pulita (bozze, card aperte, elementi trovati)
    render(<App key={roomId} conn={conn} host={host} subscribe={subscribe} />, mount)
  }
  enter()

  // siti a pagina singola (Next, React Router...): l'indirizzo cambia senza ricaricare la pagina
  setInterval(() => {
    if (roomIdFor(location) !== roomId) enter()
  }, 500)
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start)
else start()
