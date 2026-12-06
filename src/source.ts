// Componente e file sorgente dell'elemento commentato, letti dai dati che React e Vue
// lasciano sul DOM in modalità sviluppo. In produzione non ci sono: il campo resta vuoto.
// Servono all'agente per aprire subito il file giusto invece di cercarlo dal testo.

export type Source = {
  // componenti dal più vicino al più lontano, es. "Button < PricingCard < Pricing"
  component?: string
  // percorso dentro il progetto, con la riga solo dove è affidabile (React 18): "src/components/Pricing.tsx:42"
  file?: string
}

const CHAIN_MAX = 3
const NAME_MAX = 60
const FILE_MAX = 200

type Fiber = {
  type?: unknown
  return?: Fiber | null
  _debugOwner?: Fiber | null
  _debugSource?: { fileName?: string; lineNumber?: number }
  _debugStack?: { stack?: string }
}

type VueInstance = {
  type?: { __name?: string; name?: string; __file?: string }
  parent?: VueInstance | null
}

export function sourceOf(el: Element): Source | undefined {
  try {
    return fromReact(el) ?? fromVue(el)
  } catch {
    // strutture interne dei framework: se cambiano, il commento si salva lo stesso
    return undefined
  }
}

// --- React (16+) ---

function fiberOf(el: Element): Fiber | undefined {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const key = Object.keys(node).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"))
    if (key) return (node as unknown as Record<string, Fiber>)[key]
  }
  return undefined
}

function fromReact(el: Element): Source | undefined {
  const host = fiberOf(el)
  // _debugOwner c'è solo in sviluppo: in produzione i nomi sono minificati e non servono
  if (!host?._debugOwner) return undefined
  const names: string[] = []
  for (let f: Fiber | null | undefined = host._debugOwner; f && names.length < CHAIN_MAX; f = f._debugOwner) {
    const name = componentName(f.type)
    if (name) names.push(name)
  }
  // il file è quello dove sta scritto il JSX dell'elemento: React 18 lo dà diretto, React 19 nello stack
  const s = host._debugSource
  const file = s?.fileName ? withLine(cleanPath(s.fileName), s.lineNumber) : fileFromStack(host._debugStack?.stack)
  return pack(names, file)
}

function componentName(type: unknown): string | undefined {
  if (!type || typeof type === "string") return undefined
  const t = type as { displayName?: string; name?: string; render?: { displayName?: string; name?: string }; type?: unknown }
  // forwardRef e memo avvolgono il componente vero
  const name = t.displayName || t.name || t.render?.displayName || t.render?.name || (t.type ? componentName(t.type) : undefined)
  return name && /^[A-Z]/.test(name) ? name : undefined
}

type Frame = { url: string; line: number; column: number }

// prima riga dello stack che non è di React: è il componente che ha scritto il JSX dell'elemento
function frameOf(stack: string | undefined): Frame | undefined {
  for (const line of stack?.split("\n").slice(1) ?? []) {
    const m = line.match(/(?:\(|@|at )(\S+?):(\d+):(\d+)\)?\s*$/)
    if (!m || /react-dom|react_jsx|jsx-dev-runtime|react-stack|node_modules_/.test(m[1])) continue
    return { url: m[1], line: Number(m[2]), column: Number(m[3]) }
  }
  return undefined
}

// Senza mappa: il file solo se l'indirizzo è già quello del sorgente (Vite), senza riga
// perché lo stack si riferisce al codice trasformato. I pacchetti compilati (Next) non dicono niente.
function fileFromStack(stack: string | undefined): string | undefined {
  const f = frameOf(stack)
  if (!f || /node_modules|\/_next\/static\//.test(f.url)) return undefined
  return cleanPath(f.url) || undefined
}

// --- mappe sorgente (React 19) ---

// Con la mappa sorgente che il server di sviluppo serve accanto al codice si risale a file e riga veri.
// Solo stesso dominio e con un tetto di tempo: se non arriva, resta quello che c'era.
export async function preciseFile(el: Element): Promise<string | undefined> {
  try {
    const host = fiberOf(el)
    if (!host?._debugOwner || host._debugSource) return undefined
    const frame = frameOf(host._debugStack?.stack)
    if (!frame || new URL(frame.url, location.href).origin !== location.origin) return undefined
    const hit = await withTimeout(mapFrame(frame), 3000)
    if (!hit || /node_modules/.test(hit.source)) return undefined
    // le mappe di Vite danno nomi relativi al modulo: si risolvono sul suo indirizzo
    return withLine(cleanPath(new URL(hit.source, frame.url).href), hit.line).slice(0, FILE_MAX)
  } catch {
    return undefined
  }
}

type RawMap = { sources?: string[]; mappings?: string; sections?: { offset: { line: number; column: number }; map: RawMap }[] }

const maps = new Map<string, Promise<RawMap | null>>()

function mapFor(url: string): Promise<RawMap | null> {
  let p = maps.get(url)
  if (!p) {
    p = (async () => {
      const code = await (await fetch(url)).text()
      const ref = code.match(/\/\/[#@] sourceMappingURL=(\S+)\s*$/)?.[1]
      if (!ref) return null
      if (ref.startsWith("data:")) return JSON.parse(atob(ref.slice(ref.indexOf(",") + 1)))
      const mapUrl = new URL(ref, url)
      if (mapUrl.origin !== location.origin) return null
      return (await fetch(mapUrl)).json()
    })().catch(() => null)
    maps.set(url, p)
  }
  return p
}

async function mapFrame(f: Frame): Promise<{ source: string; line: number } | undefined> {
  const map = await mapFor(f.url)
  return map ? lookup(map, f.line - 1, f.column - 1) : undefined
}

// righe e colonne da 0; le mappe a sezioni (Turbopack) si scorrono fino alla sezione che contiene la riga
export function lookup(map: RawMap, line: number, column: number): { source: string; line: number } | undefined {
  if (map.sections) {
    const sec = [...map.sections].reverse().find((s) => s.offset.line < line || (s.offset.line === line && s.offset.column <= column))
    if (!sec) return undefined
    return lookup(sec.map, line - sec.offset.line, sec.offset.line === line ? column - sec.offset.column : column)
  }
  const rows = (map.mappings ?? "").split(";")
  if (line >= rows.length) return undefined
  // i valori sono relativi: vanno sommati dall'inizio, riga per riga
  let src = 0
  let origLine = 0
  let best: { source: string; line: number } | undefined
  for (let i = 0; i <= line; i++) {
    let col = 0
    for (const seg of rows[i] ? rows[i].split(",") : []) {
      const v = vlq(seg)
      col += v[0]
      if (v.length < 4) continue
      src += v[1]
      origLine += v[2]
      if (i === line && col <= column) best = { source: map.sources?.[src] ?? "", line: origLine + 1 }
    }
  }
  return best
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

function vlq(seg: string): number[] {
  const out: number[] = []
  let value = 0
  let shift = 0
  for (const ch of seg) {
    const d = B64.indexOf(ch)
    value += (d & 31) << shift
    if (d & 32) shift += 5
    else {
      out.push(value & 1 ? -(value >>> 1) : value >>> 1)
      value = 0
      shift = 0
    }
  }
  return out
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([p, new Promise<undefined>((r) => setTimeout(() => r(undefined), ms))])
}

// --- Vue 3 ---

function fromVue(el: Element): Source | undefined {
  let inst: VueInstance | undefined
  for (let node: Element | null = el; node && !inst; node = node.parentElement) {
    inst = (node as unknown as { __vueParentComponent?: VueInstance }).__vueParentComponent
  }
  if (!inst) return undefined
  const names: string[] = []
  let file: string | undefined
  for (let i: VueInstance | null | undefined = inst; i && names.length < CHAIN_MAX; i = i.parent) {
    const name = i.type?.__name || i.type?.name || (i.type?.__file ? baseName(i.type.__file) : undefined)
    if (name) names.push(name)
    if (!file && i.type?.__file) file = cleanPath(i.type.__file)
  }
  return pack(names, file)
}

// --- utilità ---

function pack(names: string[], file: string | undefined): Source | undefined {
  const component = names.map((n) => n.slice(0, NAME_MAX)).join(" < ") || undefined
  if (!component && !file) return undefined
  return { ...(component && { component }), ...(file && { file: file.slice(0, FILE_MAX) }) }
}

function withLine(path: string, line?: number): string {
  return line ? `${path}:${line}` : path
}

function baseName(path: string): string {
  return (path.split(/[\\/]/).pop() ?? "").replace(/\.\w+$/, "")
}

// percorso dentro il progetto: niente indirizzo del server, query string né cartelle del computer di chi sviluppa
export function cleanPath(raw: string): string {
  let p = raw.replace(/^file:\/\//, "").replace(/[?#].*$/, "").replace(/\\/g, "/")
  p = p.replace(/^webpack-internal:\/\/\/(\([^)]*\)\/)?/, "").replace(/^[a-z]+:\/\/[^/]*/i, "").replace(/^\/@fs/, "")
  p = p.replace(/^\.\//, "").replace(/^\//, "")
  // percorso assoluto (es. /Users/nome/progetto/src/x.tsx): si tiene da una cartella tipica del codice
  if (/^([A-Za-z]:\/|Users\/|home\/|var\/|private\/)/.test(p)) {
    const m = p.match(/\/((?:src|app|pages|components|lib)\/.*)$/)
    p = m ? m[1] : p.split("/").slice(-2).join("/")
  }
  return p
}
