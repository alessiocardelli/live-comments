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
  isolateFromModals(host)
  followModalDialogs(host)

  let roomId = ""
  let conn: Connection | null = null

  // una stanza per pagina: entro in quella dell'indirizzo attuale
  const enter = () => {
    conn?.leave()
    roomId = roomIdFor(auth.project, location)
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
    if (roomIdFor(auth.project, location) !== roomId) enter()
  }, 500)
}

// Modali delle librerie (Radix, shadcn...): ascoltano sul document i clic e il focus "fuori"
// per chiudersi o riprendersi il focus. I nostri eventi si fermano sull'host, così la barra
// si usa senza chiudere la modale. La pagina non perde nulla: sono eventi nati nella barra.
function isolateFromModals(host: HTMLElement) {
  for (const type of ["pointerdown", "mousedown", "touchstart", "focusin", "wheel", "touchmove"]) {
    host.addEventListener(type, (e) => e.stopPropagation(), { passive: true })
  }
  // il focus che lascia la modale per entrare nella barra: la trappola del focus lo riporterebbe indietro
  window.addEventListener(
    "focusout",
    (e) => {
      if (e.relatedTarget === host) e.stopImmediatePropagation()
    },
    true,
  )
}

// Modale nativa (<dialog> aperta con showModal): sta nel top layer e rende inerte tutto il resto,
// barra compresa. Finché è aperta l'host vive dentro la modale, posizionato rispetto alla finestra
// come se fosse ancora sul body; quando si chiude torna sul body.
function followModalDialogs(host: HTMLElement) {
  const BASE = host.style.cssText
  const place = () => {
    if (host.style.position === "fixed") {
      host.style.left = `${-window.scrollX}px`
      host.style.top = `${-window.scrollY}px`
    }
  }
  const check = () => {
    const modals = Array.from(document.querySelectorAll("dialog")).filter((d) => d.matches(":modal"))
    const target = modals[modals.length - 1]
    if (target) {
      if (host.parentElement !== target) {
        target.append(host)
        // fixed (non absolute): così la modale, che ha overflow auto, non taglia la barra
        host.style.cssText = BASE + "position:fixed;"
        place()
      }
    } else if (host.parentElement !== document.body || !host.isConnected) {
      document.body.append(host)
      host.style.cssText = BASE
    }
  }
  new MutationObserver(check).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["open"] })
  window.addEventListener("scroll", place, { passive: true })
  check()
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start)
else start()
