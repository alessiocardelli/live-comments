import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "preact/hooks"
import type { RefObject } from "preact"
import { capture, resolve, type Anchor } from "../anchor"
import { preciseFile } from "../source"
import { CLAUDE_ORANGE, colorOf, initials, loadIdentity, saveIdentity, type Person } from "../identity"
import type { CommentData, Connection, Reply, RoomState } from "../room"
import { isClosed, statusOf, STATUS_LABEL, toMarkdown, unreadAgentReplies } from "../comments"
import { clampBar, loadBarPos, loadCollapsed, loadRead, loadSettings, saveBarPos, saveCollapsed, saveRead, saveSettings, type BarPos, type ReadMarks, type Settings } from "../settings"
import { verifyReply } from "../signature"
import { setPaused } from "../pause"
import { pageContext } from "../page-context"

interface Props {
  conn: Connection
  host: HTMLElement
  subscribe: (fn: (s: RoomState) => void) => () => void
}

// rettangolo dell'elemento commentato, in coordinate della pagina
type Box = { left: number; top: number; right: number; bottom: number }

type Placed = { comment: CommentData; n: number; x: number; y: number; box: Box } | { comment: CommentData; n: number; x: null; y: null; box: null }

type Draft = { anchor: Anchor; x: number; y: number; box: Box }

type Toast = { id: number; text: string; action?: { label: string; run: () => void }; onClick?: () => void }

type ListFilter = "todo" | "closed" | "all"

const TOAST_MS = 5000
const CLAUDE_TOAST_MS = 10000

export function App({ conn, host, subscribe }: Props) {
  const [me, setMe] = useState<Person | null>(loadIdentity)
  const [state, setState] = useState<RoomState>({ status: "initial", loaded: false, comments: [], others: [] })
  const [commenting, setCommenting] = useState(false)
  const [hovered, setHovered] = useState<DOMRect | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [panel, setPanel] = useState<"list" | "settings" | null>(null)
  const [settings, setSettingsState] = useState<Settings>(loadSettings)
  const [pinsHidden, setPinsHidden] = useState(false)
  const [paused, setPausedState] = useState(false)
  const [copied, setCopied] = useState(false)
  const [barPos, setBarPos] = useState<BarPos | null>(loadBarPos)
  const [listFilter, setListFilter] = useState<ListFilter>("todo")
  const [onlyMine, setOnlyMine] = useState(false)
  const [toasts, setToasts] = useState<Toast[]>([])
  const [compact, setCompact] = useState(() => window.matchMedia("(max-width: 600px)").matches)
  const [moreOpen, setMoreOpen] = useState(false)
  const [collapsed, setCollapsedState] = useState(loadCollapsed)
  const dockRef = useRef<HTMLDivElement>(null)
  const [tick, setTick] = useState(0)
  // commenti come li mostra la barra: una risposta resta di Claude solo se la firma del server è valida
  const [view, setView] = useState<{ loaded: boolean; comments: CommentData[] }>({ loaded: false, comments: [] })
  const [readMarks, setReadMarks] = useState<ReadMarks>(() => (me ? loadRead(me.id) : {}))

  const setSettings = (patch: Partial<Settings>) =>
    setSettingsState((s) => {
      const next = { ...s, ...patch }
      saveSettings(next)
      return next
    })

  const toast = (t: Omit<Toast, "id">, ms = TOAST_MS) => {
    const id = Date.now() + Math.random()
    setToasts((all) => [...all.slice(-2), { ...t, id }])
    setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), ms)
  }
  const dropToast = (id: number) => setToasts((all) => all.filter((x) => x.id !== id))

  useEffect(() => setPaused(paused), [paused])

  useEffect(() => setEditingId(null), [openId])

  useEffect(() => subscribe(setState), [])

  useEffect(() => {
    let stale = false
    conn.agentKey.then(async (key) => {
      const comments = await Promise.all(
        state.comments.map(async (c) => ({
          ...c,
          replies: await Promise.all(
            c.replies.map(async (r) =>
              r.author.agent && !(key && (await verifyReply(key, conn.project, c.id, r))) ? { ...r, author: { ...r.author, agent: false } } : r,
            ),
          ),
        })),
      )
      if (!stale) setView({ loaded: state.loaded, comments })
    })
    return () => {
      stale = true
    }
  }, [state.comments, state.loaded])

  useEffect(() => setReadMarks(me ? loadRead(me.id) : {}), [me?.id])

  useEffect(() => {
    conn.setPresence({ person: me })
  }, [me])

  // schermi stretti: barra ridotta
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 600px)")
    const on = () => setCompact(mq.matches)
    mq.addEventListener("change", on)
    return () => mq.removeEventListener("change", on)
  }, [])

  // la pagina cambia: le modifiche alla struttura chiedono di ricercare gli elementi persi,
  // tutto il resto (scroll, dimensioni, animazioni su style e class) chiede solo di rileggere le posizioni
  const domDirty = useRef(true)
  useEffect(() => {
    let frame = 0
    const bump = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setTick((t) => t + 1))
    }
    const mo = new MutationObserver((records) => {
      if (records.some((r) => r.type !== "attributes" || (r.attributeName !== "style" && r.attributeName !== "class"))) domDirty.current = true
      bump()
    })
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
    const ro = new ResizeObserver(bump)
    ro.observe(document.documentElement)
    window.addEventListener("resize", bump)
    // anche sullo scroll: elementi sticky o fissi si spostano rispetto alla pagina senza cambiare il DOM
    document.addEventListener("scroll", bump, { capture: true, passive: true })
    return () => {
      cancelAnimationFrame(frame)
      mo.disconnect()
      ro.disconnect()
      window.removeEventListener("resize", bump)
      document.removeEventListener("scroll", bump, { capture: true })
    }
  }, [])

  // cursore condiviso con gli altri
  useEffect(() => {
    const move = (e: PointerEvent) => conn.setPresence({ cursor: { x: e.pageX, y: e.pageY } })
    const out = () => conn.setPresence({ cursor: null })
    document.addEventListener("pointermove", move, { passive: true })
    document.documentElement.addEventListener("pointerleave", out)
    return () => {
      document.removeEventListener("pointermove", move)
      document.documentElement.removeEventListener("pointerleave", out)
    }
  }, [])

  // tasti C (commenta), P (pausa animazioni), H (nascondi pin): non mentre si scrive in un campo
  // e non se il sito ha già usato quel tasto per sé
  useEffect(() => {
    if (!me) return
    const keys: Record<string, () => void> = {
      c: () => setCommenting((c) => !c),
      p: () => setPausedState((v) => !v),
      h: () => setPinsHidden((v) => !v),
    }
    const toggle = (e: KeyboardEvent) => {
      const action = keys[e.key.toLowerCase()]
      if (!action || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      const target = e.composedPath()[0]
      if (target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      e.preventDefault()
      action()
    }
    document.addEventListener("keydown", toggle)
    return () => document.removeEventListener("keydown", toggle)
  }, [me])

  // modalità commento: evidenzio l'elemento sotto il mouse e il clic (o il tocco) crea una bozza
  useEffect(() => {
    if (!commenting) {
      setHovered(null)
      return
    }
    const isOurs = (e: Event) => e.composedPath().includes(host)
    const move = (e: PointerEvent) => {
      if (isOurs(e) || !(e.target instanceof Element)) return setHovered(null)
      setHovered(e.target.getBoundingClientRect())
    }
    const block = (e: Event) => {
      if (isOurs(e)) return
      e.preventDefault()
      e.stopPropagation()
    }
    const click = (e: MouseEvent) => {
      if (isOurs(e) || !(e.target instanceof Element)) return
      e.preventDefault()
      e.stopPropagation()
      const anchor = capture(e.target, { x: e.clientX, y: e.clientY })
      setDraft({ anchor, x: e.pageX, y: e.pageY, box: pageBox(e.target.getBoundingClientRect()) })
      // React 19: file e riga veri arrivano dalla mappa sorgente, di solito prima che il commento sia scritto
      preciseFile(e.target).then((file) => {
        if (file) setDraft((d) => (d && d.anchor === anchor ? { ...d, anchor: { ...anchor, source: { ...anchor.source, file } } } : d))
      })
      setOpenId(null)
      setPanel(null)
      setMoreOpen(false)
      setCommenting(false)
    }
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setCommenting(false)
    document.addEventListener("pointermove", move, true)
    document.addEventListener("pointerdown", block, true)
    document.addEventListener("mousedown", block, true)
    document.addEventListener("click", click, true)
    document.addEventListener("keydown", esc)
    document.documentElement.style.cursor = "crosshair"
    return () => {
      document.removeEventListener("pointermove", move, true)
      document.removeEventListener("pointerdown", block, true)
      document.removeEventListener("mousedown", block, true)
      document.removeEventListener("click", click, true)
      document.removeEventListener("keydown", esc)
      document.documentElement.style.cursor = ""
    }
  }, [commenting])

  // avvisi per i commenti e le risposte che arrivano dagli altri mentre sei sulla pagina
  const seen = useRef<Set<string> | null>(null)
  useEffect(() => {
    if (!view.loaded) return
    const ids = (c: CommentData) => [c.id, ...c.replies.map((r) => r.id)]
    if (!seen.current) {
      seen.current = new Set(view.comments.flatMap(ids))
      return
    }
    for (const c of view.comments) {
      if (!seen.current.has(c.id) && c.author.id !== me?.id) {
        toast({ text: `${c.author.name} ha commentato`, onClick: () => openById(c.id) })
      }
      for (const r of c.replies) {
        if (seen.current.has(r.id) || r.author.id === me?.id || !seen.current.has(c.id)) continue
        if (r.author.agent) {
          toast({ text: isClosed(c) ? "Claude ha chiuso il commento" : "Claude ha risposto", onClick: () => openById(c.id) }, CLAUDE_TOAST_MS)
        } else {
          toast({ text: `${r.author.name} ha risposto`, onClick: () => openById(c.id) })
        }
      }
      ids(c).forEach((id) => seen.current!.add(id))
    }
  }, [view])

  // dove sta ogni commento: l'elemento trovato resta in memoria e si ricerca solo se esce dalla pagina
  const found = useRef(new Map<string, Element | null>())
  const placed: Placed[] = useMemo(() => {
    const recheck = domDirty.current
    domDirty.current = false
    return view.comments.map((comment, i) => {
      let el = found.current.get(comment.id)
      if (el ? !el.isConnected : recheck || el === undefined) {
        const res = resolve(comment.anchor)
        el = res.status === "detached" ? null : res.element
        found.current.set(comment.id, el)
      }
      if (!el) return { comment, n: i + 1, x: null, y: null, box: null }
      const r = el.getBoundingClientRect()
      return {
        comment,
        n: i + 1,
        x: r.left + window.scrollX + r.width * comment.anchor.offset.x,
        y: r.top + window.scrollY + r.height * comment.anchor.offset.y,
        box: pageBox(r),
      }
    })
  }, [view.comments, tick])

  const unread = (c: CommentData) => unreadAgentReplies(c, readMarks[c.id])
  const unreadTotal = placed.reduce((n, p) => n + unread(p.comment), 0)
  // un commento con risposte di Claude non lette resta sulla pagina, anche se chiuso, finché la persona non lo apre
  const onPage = placed.filter(
    (p) =>
      unread(p.comment) > 0 ||
      (!(settings.hideClosed && isClosed(p.comment)) && !(settings.hideTaken && statusOf(p.comment) === "in_progress")),
  )
  const listed = placed.filter((p) => {
    if (onlyMine && p.comment.author.id !== me?.id) return false
    if (listFilter === "todo") return !isClosed(p.comment) || unread(p.comment) > 0
    if (listFilter === "closed") return isClosed(p.comment)
    return true
  })
  const openComment = placed.find((p) => p.comment.id === openId)
  const people = [me, ...state.others.map((o) => o.presence.person)].filter((p): p is Person => p !== null)
  const isMine = (c: { author: Person }) => !!me && c.author.id === me.id
  const todo = placed.filter((p) => !isClosed(p.comment)).length

  function openById(id: string) {
    const p = placedRef.current.find((x) => x.comment.id === id)
    setPanel(null)
    setDraft(null)
    setOpenId(id)
    if (p && p.y !== null) window.scrollTo({ top: Math.max(0, p.y - window.innerHeight / 3), behavior: "smooth" })
  }
  const placedRef = useRef(placed)
  placedRef.current = placed

  // aprire un commento segna come lette le sue risposte, anche quelle che arrivano mentre resta aperto
  const lastReplyId = openComment?.comment.replies.at(-1)?.id
  useEffect(() => {
    if (!me || !openId || !lastReplyId || readMarks[openId] === lastReplyId) return
    const next = { ...readMarks, [openId]: lastReplyId }
    setReadMarks(next)
    saveRead(me.id, next)
  }, [openId, lastReplyId, me])

  // eliminare non chiede conferma: per 5 secondi si può annullare
  const remove = (c: CommentData) => {
    // si rimette l'originale della stanza, con le risposte di Claude ancora segnate come sue
    const original = state.comments.find((x) => x.id === c.id) ?? c
    conn.deleteComment(c.id)
    if (openId === c.id) setOpenId(null)
    toast({ text: "Commento eliminato", action: { label: "Annulla", run: () => conn.restoreComment(original) } })
  }

  const copy = async () => {
    await navigator.clipboard.writeText(toMarkdown(view.comments, location.href))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  // barra trascinabile dalla maniglia; la posizione resta per le visite successive
  const moved = useRef(false)
  const startDrag = (e: PointerEvent) => {
    const dock = dockRef.current
    if (!dock) return
    e.preventDefault()
    moved.current = false
    const r = dock.getBoundingClientRect()
    const dx = e.clientX - r.left
    const dy = e.clientY - r.top
    const handle = e.currentTarget as HTMLElement
    handle.setPointerCapture(e.pointerId)
    let last: BarPos = { x: r.left, y: r.top }
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - dx - r.left) + Math.abs(ev.clientY - dy - r.top) > 4) moved.current = true
      last = clampBar({ x: ev.clientX - dx, y: ev.clientY - dy }, { w: r.width, h: r.height }, { w: window.innerWidth, h: window.innerHeight })
      setBarPos(last)
    }
    const up = () => {
      handle.removeEventListener("pointermove", move)
      handle.removeEventListener("pointerup", up)
      handle.removeEventListener("pointercancel", up)
      saveBarPos(last)
    }
    handle.addEventListener("pointermove", move)
    handle.addEventListener("pointerup", up)
    handle.addEventListener("pointercancel", up)
  }

  // posizione iniziale sopra il marchio di Liveblocks (piano Free, in basso a destra)
  // posizione della barra, tenuta dentro lo schermo anche se la finestra si stringe (tick si aggiorna sul resize)
  const dockSize = dockRef.current?.getBoundingClientRect()
  const pos = barPos && dockSize ? clampBar(barPos, { w: dockSize.width, h: dockSize.height }, { w: window.innerWidth, h: window.innerHeight }) : barPos
  const dockStyle = pos ? { left: `${pos.x}px`, top: `${pos.y}px` } : { right: "16px", bottom: "64px" }
  // i pannelli si aprono verso il centro dello schermo
  const dockClass = `dock${pos && pos.y < window.innerHeight / 2 ? " below" : ""}${pos && pos.x < window.innerWidth / 2 ? " from-left" : ""}`

  const setCollapsed = (v: boolean) => {
    setCollapsedState(v)
    saveCollapsed(v)
    if (v) {
      setPanel(null)
      setMoreOpen(false)
    }
  }

  const togglePanel = (p: "list" | "settings") => {
    setMoreOpen(false)
    setPanel(panel === p ? null : p)
  }

  const secondary = me && (
    <>
      <button class="btn icon" aria-pressed={paused} onClick={() => setPausedState(!paused)} aria-label="Pausa animazioni" title="Pausa animazioni (P)">
        {paused ? <Icon d="M7 4l13 8-13 8z" /> : <Icon d="M8 5v14M16 5v14" />}
      </button>
      <button class="btn icon" aria-pressed={pinsHidden} onClick={() => setPinsHidden(!pinsHidden)} aria-label="Nascondi i pin" title="Nascondi i pin (H)">
        {pinsHidden ? (
          <Icon d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c5 0 9 4.5 10 7-.4 1-1.2 2.3-2.4 3.5M6.6 6.6C4.3 8 2.7 10.2 2 12c1 2.5 5 7 10 7 1.9 0 3.6-.6 5-1.5M9.9 9.9a3 3 0 0 0 4.2 4.2" />
        ) : (
          <Icon d="M2 12c1-2.5 5-7 10-7s9 4.5 10 7c-1 2.5-5 7-10 7S3 14.5 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z" />
        )}
      </button>
      <button class="btn icon" onClick={copy} aria-label={copied ? "Copiato" : "Copia i commenti per l'agente"} title="Copia i commenti aperti in markdown, da incollare a un agente">
        {copied ? <Icon d="M5 12l5 5L20 7" /> : <Icon d="M9 9h11v11H9zM5 15H4V4h11v1" />}
      </button>
      <button class="btn icon" aria-pressed={panel === "settings"} onClick={() => togglePanel("settings")} aria-label="Impostazioni" title="Impostazioni">
        <Icon d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
      </button>
    </>
  )

  return (
    <div class={`lc theme-${settings.theme}`}>
      <div class="layer">
        {hovered && me && (
          <div
            class="highlight"
            style={{
              "--c": me.color,
              left: `${hovered.left + window.scrollX}px`,
              top: `${hovered.top + window.scrollY}px`,
              width: `${hovered.width}px`,
              height: `${hovered.height}px`,
            }}
          />
        )}

        {!pinsHidden &&
          onPage.map((p) => {
            if (p.x === null) return null
            const deletes = settings.pinClick === "delete" && isMine(p.comment)
            const fresh = unread(p.comment) > 0
            return (
              <button
                key={p.comment.id}
                data-pin={p.comment.id}
                class={`pin ${statusOf(p.comment)}${deletes ? " deletable" : ""}${fresh ? " unread" : ""}`}
                style={{ "--c": colorOf(p.comment.author), left: `${p.x}px`, top: `${p.y}px` }}
                aria-expanded={openId === p.comment.id}
                aria-label={`${deletes ? "Elimina il commento" : "Commento"} ${p.n} di ${p.comment.author.name} (${STATUS_LABEL[statusOf(p.comment)]}${fresh ? ", risposta nuova di Claude" : ""}): ${p.comment.text}`}
                title={`${p.comment.author.name}: ${p.comment.text}`}
                onClick={() => {
                  setDraft(null)
                  setPanel(null)
                  // in modalità elimina il clic cancella solo i propri commenti, gli altri si aprono
                  if (deletes) return remove(p.comment)
                  setOpenId(openId === p.comment.id ? null : p.comment.id)
                }}
              >
                {p.n}
                {fresh && <span class="badge claude" aria-hidden="true" />}
              </button>
            )
          })}

        {state.others.map(
          (o) =>
            o.presence.cursor &&
            o.presence.person && (
              <div
                key={o.connectionId}
                class="cursor"
                style={{ "--c": colorOf(o.presence.person), transform: `translate(${o.presence.cursor.x}px, ${o.presence.cursor.y}px)` }}
              >
                <CursorMark person={o.presence.person} />
                <span class="label">{o.presence.person.name}</span>
              </div>
            ),
        )}

        {/* l'agente non ha un mouse: il suo cursore si posa sul pin del commento a cui lavora */}
        {state.others.map((o) => {
          const person = o.presence.person
          const target = o.presence.focus ? placed.find((p) => p.comment.id === o.presence.focus) : undefined
          if (!person || !target || target.x === null) return null
          return (
            <div
              key={`focus-${o.connectionId}`}
              class="cursor agent"
              style={{ "--c": colorOf(person), transform: `translate(${target.x + 18}px, ${target.y - 30}px)` }}
            >
              <CursorMark person={person} />
              <span class="label">
                {person.name}
                {o.presence.activity ? ` · ${o.presence.activity}` : ""}
              </span>
            </div>
          )
        })}

        {/* l'elemento del commento aperto resta evidenziato, così si vede cosa si sta commentando */}
        {(draft?.box ?? openComment?.box) && me && (
          <Highlight box={(draft?.box ?? openComment?.box)!} color={draft ? me.color : colorOf(openComment!.comment.author)} />
        )}

        {draft && me && (
          <Card x={draft.x} y={draft.y} box={draft.box} label="Nuovo commento" onClose={() => setDraft(null)}>
            <div class="new">
              <Avatar person={me} />
              <Composer
                placeholder="Scrivi un commento…"
                submitLabel="Commenta"
                autoFocus
                onSubmit={(text) => {
                  const id = conn.addComment(me, text, draft.anchor, pageContext())
                  setDraft(null)
                  if (id) setOpenId(id)
                }}
              />
            </div>
          </Card>
        )}

        {openComment && me && (
          <Card
            x={openComment.x ?? window.scrollX + window.innerWidth / 2 - CARD_W / 2}
            y={openComment.y ?? window.scrollY + 80}
            box={openComment.box}
            label={`Commento ${openComment.n}`}
            onClose={() => setOpenId(null)}
            header={
              <>
                <strong class="title">
                  #{openComment.n}
                  {openComment.x === null && <span class="tag warn">staccato</span>}
                  <StatusTag comment={openComment.comment} />
                </strong>
                <span class="actions">
                  <button
                    class={`btn icon${isClosed(openComment.comment) ? " on" : ""}`}
                    aria-label={isClosed(openComment.comment) ? "Riapri" : "Risolvi"}
                    title={isClosed(openComment.comment) ? "Riapri" : "Risolvi"}
                    onClick={() => conn.setStatus(openComment.comment.id, isClosed(openComment.comment) ? "open" : "resolved")}
                  >
                    <Icon d="M5 12l5 5L20 7" />
                  </button>
                  <button class="btn icon" onClick={() => setOpenId(null)} aria-label="Chiudi" title="Chiudi">
                    <Icon d="M6 6l12 12M18 6L6 18" />
                  </button>
                </span>
              </>
            }
          >
            <div class="body">
              <Message
                person={openComment.comment.author}
                text={openComment.comment.text}
                at={openComment.comment.createdAt}
                edited={!!openComment.comment.editedAt}
                editing={editingId === openComment.comment.id}
                onStartEdit={isMine(openComment.comment) ? () => setEditingId(openComment.comment.id) : undefined}
                onEndEdit={() => setEditingId(null)}
                onEdit={(t) => conn.editComment(openComment.comment.id, t)}
                onDelete={isMine(openComment.comment) ? () => remove(openComment.comment) : undefined}
              />
              {openComment.comment.replies.map((r: Reply) => (
                <Message
                  key={r.id}
                  person={r.author}
                  text={r.text}
                  at={r.createdAt}
                  edited={!!r.editedAt}
                  editing={editingId === r.id}
                  onStartEdit={isMine(r) ? () => setEditingId(r.id) : undefined}
                  onEndEdit={() => setEditingId(null)}
                  onEdit={(t) => conn.editReply(openComment.comment.id, r.id, t)}
                />
              ))}
            </div>
            {/* mentre si modifica un messaggio la risposta sparisce: una sola casella di testo alla volta */}
            {!editingId && (
              <div class="reply">
                <Composer placeholder="Rispondi…" submitLabel="Rispondi" onSubmit={(text) => conn.addReply(openComment.comment.id, me, text)} />
              </div>
            )}
          </Card>
        )}
      </div>

      {toasts.length > 0 && (
        <div class="toasts" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} class="toast">
              {t.onClick ? (
                <button
                  class="toast-main"
                  onClick={() => {
                    t.onClick!()
                    dropToast(t.id)
                  }}
                >
                  {t.text}
                </button>
              ) : (
                <span class="toast-main">{t.text}</span>
              )}
              {t.action && (
                <button
                  class="toast-action"
                  onClick={() => {
                    t.action!.run()
                    dropToast(t.id)
                  }}
                >
                  {t.action.label}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      <div ref={dockRef} class={dockClass} style={dockStyle}>
        {panel === "list" && (
          <Dialog class="panel" label="Tutti i commenti" onClose={() => setPanel(null)}>
            <header>
              <strong>Commenti</strong>
              <button class="btn ghost" onClick={() => setPanel(null)} aria-label="Chiudi">✕</button>
            </header>
            <div class="filters">
              <Segmented
                value={listFilter}
                options={[["todo", "Da fare"], ["closed", "Chiusi"], ["all", "Tutti"]]}
                onChange={setListFilter}
              />
              <label class="check">
                <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.currentTarget.checked)} />
                Solo i miei
              </label>
            </div>
            {listed.length === 0 && <p class="empty">{placed.length === 0 ? "Nessun commento su questa pagina." : "Nessun commento con questi filtri."}</p>}
            {listed.map((p) => (
              <button key={p.comment.id} class="item" onClick={() => openById(p.comment.id)}>
                <span class="who">
                  <span class="num" style={{ "--c": colorOf(p.comment.author) }}>{p.n}</span>
                  {p.comment.author.name}
                  {p.x === null && <span class="tag warn">staccato</span>}
                  <StatusTag comment={p.comment} />
                  {unread(p.comment) > 0 && <span class="tag new">nuovo</span>}
                  {p.comment.replies.length > 0 && <span class="tag">{p.comment.replies.length === 1 ? "1 risposta" : `${p.comment.replies.length} risposte`}</span>}
                </span>
                <span class="text">{p.comment.text}</span>
              </button>
            ))}
          </Dialog>
        )}

        {panel === "settings" && (
          <Dialog class="panel settings" label="Impostazioni" onClose={() => setPanel(null)}>
            <header>
              <strong>Impostazioni</strong>
              <button class="btn ghost" onClick={() => setPanel(null)} aria-label="Chiudi">✕</button>
            </header>
            <label class="opt">
              <input type="checkbox" checked={settings.hideClosed} onChange={(e) => setSettings({ hideClosed: e.currentTarget.checked })} />
              Togli dalla pagina i risolti e gli scartati
            </label>
            <label class="opt">
              <input type="checkbox" checked={settings.hideTaken} onChange={(e) => setSettings({ hideTaken: e.currentTarget.checked })} />
              Togli dalla pagina i presi in carico da Claude
            </label>
            <fieldset class="opt">
              <legend>Clic sul pin</legend>
              <Segmented
                value={settings.pinClick}
                options={[["open", "Apre"], ["delete", "Elimina i miei"]]}
                onChange={(v) => setSettings({ pinClick: v })}
              />
            </fieldset>
            <fieldset class="opt">
              <legend>Tema</legend>
              <Segmented value={settings.theme} options={[["light", "Chiaro"], ["dark", "Scuro"]]} onChange={(v) => setSettings({ theme: v })} />
            </fieldset>
          </Dialog>
        )}

        {compact && moreOpen && (
          <div class="bar more" role="toolbar" aria-label="Altri controlli">
            {secondary}
          </div>
        )}

        {collapsed ? (
          <div class="bar mini">
            <button
              class="btn icon"
              onPointerDown={startDrag}
              onClick={() => { if (!moved.current) setCollapsed(false) }}
              aria-label={`Apri la barra dei commenti, ${todo} da fare${unreadTotal ? `, ${unreadTotal} risposte di Claude da leggere` : ""}`}
              title="Apri la barra (trascina per spostarla)"
            >
              <Icon d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
              {todo > 0 && <span class="badge">{todo}</span>}
              {unreadTotal > 0 && <span class="badge claude">{unreadTotal}</span>}
            </button>
          </div>
        ) : (
        <div class="bar" role="toolbar" aria-label="Commenti live">
          <span class="grip" onPointerDown={startDrag} title="Trascina per spostare la barra" aria-hidden="true">
            <Icon d="M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01" />
          </span>
          <span
            class={`status${state.status === "connected" ? " connected" : ""}`}
            title={state.status === "connected" ? "Collegato" : "Collegamento in corso"}
          />
          {!me ? (
            <NameForm onSave={(name) => setMe(saveIdentity(name))} />
          ) : (
            <>
              <div class="avatars" aria-label={`${people.length} persone sulla pagina`}>
                {people.slice(0, compact ? 2 : 5).map((p, i) => (
                  <span key={`${p.id}-${i}`} class={p.agent ? "avatar claude" : "avatar"} style={{ "--c": colorOf(p) }} title={p.name}>
                    {p.agent ? <ClaudeLogo size={16} /> : initials(p.name)}
                  </span>
                ))}
              </div>
              <button class="btn" aria-pressed={commenting} onClick={() => setCommenting(!commenting)} title="Clic su un elemento per commentarlo (tasto C per accendere e spegnere, Esc per uscire)">
                Commenta {!compact && <kbd>C</kbd>}
              </button>
              <button
                class="btn icon list-btn"
                aria-pressed={panel === "list"}
                onClick={() => togglePanel("list")}
                aria-label={`Commenti, ${todo} da fare${unreadTotal ? `, ${unreadTotal} risposte di Claude da leggere` : ""}`}
                title={`${todo} da fare${unreadTotal ? `, ${unreadTotal} risposte di Claude da leggere` : ""}`}
              >
                <Icon d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
                {todo > 0 && <span class="badge">{todo}</span>}
                {unreadTotal > 0 && <span class="badge claude">{unreadTotal}</span>}
              </button>
              {compact ? (
                <button class="btn icon" aria-pressed={moreOpen} aria-label="Altri controlli" onClick={() => { setPanel(null); setMoreOpen(!moreOpen) }}>
                  <Icon d="M5 12h.01M12 12h.01M19 12h.01" />
                </button>
              ) : (
                secondary
              )}
            </>
          )}
          <button class="btn icon" onClick={() => setCollapsed(true)} aria-label="Riduci la barra" title="Riduci la barra">
            <Icon d="M6 12h12" />
          </button>
        </div>
        )}
      </div>
    </div>
  )
}

// finestra accessibile: il Tab resta dentro, Esc chiude, alla chiusura il focus torna da dove era partito
function useDialogFocus(ref: RefObject<HTMLElement | null>, onClose: () => void, focusFirst: boolean) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const root = el.getRootNode() as ShadowRoot | Document
    const before = root.activeElement as HTMLElement | null
    const focusables = () => [...el.querySelectorAll<HTMLElement>("button, textarea, input, [tabindex]")].filter((x) => !x.hasAttribute("disabled"))
    if (focusFirst && !el.contains(root.activeElement)) focusables()[0]?.focus()
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return
      const list = focusables()
      if (!list.length) return
      const first = list[0]!
      const last = list[list.length - 1]!
      const active = root.activeElement
      if (e.shiftKey && active === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && active === last) {
        e.preventDefault()
        first.focus()
      }
    }
    el.addEventListener("keydown", key)
    document.addEventListener("keydown", esc)
    return () => {
      el.removeEventListener("keydown", key)
      document.removeEventListener("keydown", esc)
      if (before?.isConnected) before.focus()
    }
  }, [])
}

function Dialog(props: { class: string; label: string; onClose: () => void; children: preact.ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null)
  useDialogFocus(ref, props.onClose, true)
  return (
    <div ref={ref} class={props.class} role="dialog" aria-label={props.label}>
      {props.children}
    </div>
  )
}

function Icon({ d }: { d: string }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  )
}

function StatusTag({ comment }: { comment: CommentData }) {
  const s = statusOf(comment)
  if (s === "open") return null
  return <span class={`tag ${s}`}>{STATUS_LABEL[s]}</span>
}

function Segmented<T extends string>(props: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div class="segmented">
      {props.options.map(([v, label]) => (
        <button key={v} type="button" class="btn" aria-pressed={props.value === v} onClick={() => props.onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}

const CARD_W = 320
const GAP = 12

function pageBox(r: DOMRect): Box {
  return { left: r.left + window.scrollX, top: r.top + window.scrollY, right: r.right + window.scrollX, bottom: r.bottom + window.scrollY }
}

// dove aprire la card, in ordine: accanto all'elemento (a destra, poi a sinistra), sotto, sopra;
// se non entra da nessuna parte, accanto al pin. Così non copre quello che si sta commentando
export function cardPos(
  pin: { x: number; y: number },
  box: Box | null,
  height: number,
  view: { x: number; y: number; w: number; h: number },
  width = CARD_W,
): { left: number; top: number } {
  const minX = view.x + 8
  const maxX = view.x + view.w - width - 8
  const minY = view.y + 8
  const maxY = view.y + view.h - 8
  const clampX = (x: number) => Math.min(Math.max(minX, x), Math.max(minX, maxX))
  // in verticale accanto al pin; se sotto non c'è spazio sale
  const nearPinTop = height && pin.y - 20 + height > maxY ? Math.max(minY, maxY - height) : Math.max(minY, pin.y - 20)
  if (box) {
    if (box.right + GAP <= maxX) return { left: Math.max(minX, box.right + GAP), top: nearPinTop }
    if (box.left - GAP - width >= minX) return { left: box.left - GAP - width, top: nearPinTop }
    if (box.bottom + GAP + height <= maxY) return { left: clampX(pin.x - 16), top: box.bottom + GAP }
    if (box.top - GAP - height >= minY) return { left: clampX(pin.x - 16), top: box.top - GAP - height }
  }
  return { left: clampX(pin.x + 16), top: nearPinTop }
}

function Card(props: { x: number; y: number; box: Box | null; label: string; onClose: () => void; header?: preact.ComponentChildren; children: preact.ComponentChildren }) {
  const ref = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: CARD_W, h: 0 })
  useDialogFocus(ref, props.onClose, false)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    // misura subito, prima che la card si veda nel posto sbagliato; poi segue i cambi di dimensione
    const measure = () => setSize({ w: el.offsetWidth, h: el.offsetHeight })
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const { left, top } = cardPos(
    { x: props.x, y: props.y },
    props.box,
    size.h,
    { x: window.scrollX, y: window.scrollY, w: window.innerWidth, h: window.innerHeight },
    size.w,
  )
  return (
    <div ref={ref} class="card" role="dialog" aria-label={props.label} style={{ left: `${left}px`, top: `${top}px` }}>
      {props.header && <header>{props.header}</header>}
      {props.children}
    </div>
  )
}

function Highlight({ box, color }: { box: Box; color: string }) {
  return (
    <div
      class="highlight"
      style={{ "--c": color, left: `${box.left}px`, top: `${box.top}px`, width: `${box.right - box.left}px`, height: `${box.bottom - box.top}px` }}
    />
  )
}

function Avatar({ person }: { person: Person }) {
  return (
    <span class={person.agent ? "avatar sm claude" : "avatar sm"} style={{ "--c": colorOf(person) }} aria-hidden="true">
      {person.agent ? <ClaudeLogo size={14} /> : initials(person.name)}
    </span>
  )
}

// logo di Claude (la scintilla), nel suo arancione
const CLAUDE_PATH =
  "m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z"

function ClaudeLogo({ size, outline }: { size: number; outline?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {/* contorno bianco per staccarsi da qualsiasi sfondo della pagina */}
      {outline && <path d={CLAUDE_PATH} fill="#fff" stroke="#fff" stroke-width="3" stroke-linejoin="round" />}
      <path d={CLAUDE_PATH} fill={CLAUDE_ORANGE} />
    </svg>
  )
}

// cursore: freccia triangolare piena nel colore della persona, anche per Claude
function CursorMark({ person }: { person: Person }) {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <path d="M3.5 2.5 L19.5 10.5 L11.6 12.6 L8.5 19.5 Z" fill={colorOf(person)} stroke="#fff" stroke-width="1.6" stroke-linejoin="round" />
    </svg>
  )
}

// menu "⋯" di un messaggio: Esc e il clic fuori lo chiudono senza chiudere la card.
// La lista è fissa sullo schermo, così non la taglia lo scorrimento della card
function Menu({ items }: { items: [string, () => void][] }) {
  const [at, setAt] = useState<{ top: number; right: number } | null>(null)
  const open = at !== null
  const setOpen = (v: boolean) => {
    const r = ref.current?.getBoundingClientRect()
    setAt(v && r ? { top: r.bottom + 4, right: window.innerWidth - r.right } : null)
  }
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const out = (e: PointerEvent) => !e.composedPath().includes(ref.current!) && setOpen(false)
    document.addEventListener("pointerdown", out, true)
    return () => document.removeEventListener("pointerdown", out, true)
  }, [open])
  return (
    <div
      ref={ref}
      class={`menu${open ? " open" : ""}`}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation()
          setOpen(false)
        }
      }}
    >
      <button class="btn icon" aria-label="Altre azioni" aria-expanded={open} title="Altre azioni" onClick={() => setOpen(!open)}>
        <Icon d="M5 12h.01M12 12h.01M19 12h.01" />
      </button>
      {open && (
        <div class="menu-list" role="menu" style={{ top: `${at.top}px`, right: `${at.right}px` }}>
          {items.map(([label, run]) => (
            <button
              key={label}
              role="menuitem"
              class={label === "Elimina" ? "danger" : ""}
              onClick={() => {
                setOpen(false)
                run()
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function Message(props: {
  person: Person
  text: string
  at: number
  edited: boolean
  editing: boolean
  onStartEdit?: () => void
  onEndEdit: () => void
  onEdit: (t: string) => void
  onDelete?: () => void
}) {
  const { person, text, at } = props
  const items: [string, () => void][] = []
  if (props.onStartEdit) items.push(["Modifica", props.onStartEdit])
  if (props.onDelete) items.push(["Elimina", props.onDelete])
  return (
    <div class="msg">
      <Avatar person={person} />
      <div class="msg-main">
        <div class="who">
          {person.name}
          {person.agent && <span class="tag">AI</span>}
          <time dateTime={new Date(at).toISOString()}>
            {formatTime(at)}
            {props.edited ? " · modificato" : ""}
          </time>
          {items.length > 0 && !props.editing && <Menu items={items} />}
        </div>
        {props.editing ? (
          <Composer
            initial={text}
            placeholder="Modifica il testo"
            submitLabel="Salva"
            autoFocus
            onCancel={props.onEndEdit}
            onSubmit={(t) => {
              if (t !== text) props.onEdit(t)
              props.onEndEdit()
            }}
          />
        ) : (
          <div class="text">{text}</div>
        )}
      </div>
    </div>
  )
}

const CLAUDE_MENTION = "@Claude "

// casella di scrittura: parte da una riga e cresce col testo; Cmd/Ctrl+Invio manda
function Composer(props: {
  placeholder: string
  submitLabel: string
  initial?: string
  autoFocus?: boolean
  onSubmit: (t: string) => void
  onCancel?: () => void
}) {
  const [text, setText] = useState(props.initial ?? "")
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (props.autoFocus) {
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    }
  }, [])
  // altezza che segue il testo, fino a un massimo oltre il quale scorre
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`
  }, [text])
  const submit = () => {
    if (!text.trim()) return
    props.onSubmit(text.trim())
    setText("")
  }
  const askClaude = () => {
    if (!/@claude\b/i.test(text)) setText(CLAUDE_MENTION + text)
    ref.current?.focus()
  }
  const editing = !!props.onCancel
  return (
    <div class="compose">
      <div class="field">
        <textarea
          ref={ref}
          class={editing ? "" : "with-send"}
          rows={1}
          value={text}
          placeholder={props.placeholder}
          aria-label={props.placeholder}
          onInput={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit()
          }}
        />
        {!editing && (
          <button class="send" disabled={!text.trim()} onClick={submit} aria-label={props.submitLabel} title={`${props.submitLabel} (⌘ Invio)`}>
            <Icon d="M12 19V5M5 12l7-7 7 7" />
          </button>
        )}
      </div>
      {editing ? (
        <div class="row">
          <span class="hint">⌘ Invio per salvare</span>
          <button class="btn" onClick={props.onCancel}>
            Annulla
          </button>
          <button class="btn primary" disabled={!text.trim()} onClick={submit}>
            {props.submitLabel}
          </button>
        </div>
      ) : (
        <div class="row">
          <button type="button" class="chip" onClick={askClaude} disabled={/@claude\b/i.test(text)}>
            @ Chiedi a Claude
          </button>
        </div>
      )}
    </div>
  )
}

function NameForm({ onSave }: { onSave: (name: string) => void }) {
  const [name, setName] = useState("")
  return (
    <form
      class="name-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) onSave(name)
      }}
    >
      <label class="sr" for="lc-name">Il tuo nome</label>
      <input id="lc-name" placeholder="Il tuo nome" value={name} onInput={(e) => setName(e.currentTarget.value)} />
      <button class="btn" type="submit" disabled={!name.trim()}>
        Entra
      </button>
    </form>
  )
}

function formatTime(at: number): string {
  const d = new Date(at)
  const sameDay = d.toDateString() === new Date().toDateString()
  return sameDay
    ? d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("it-IT", { day: "numeric", month: "short" })
}
