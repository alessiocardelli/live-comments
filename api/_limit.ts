// Limite di richieste per IP, in memoria: vale per singola istanza della funzione.
// Con più istanze o dopo un riavvio il conto riparte: frena i tentativi in serie, non è un limite garantito.
type Rule = { windowMs: number; max: number }

const buckets = new Map<string, Map<string, number[]>>()

export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "sconosciuto"
}

// vero se la richiesta supera una delle regole; se passa, la conta
export function limited(bucket: string, key: string, rules: Rule[]): boolean {
  const map = buckets.get(bucket) ?? new Map<string, number[]>()
  buckets.set(bucket, map)
  const now = Date.now()
  const longest = Math.max(...rules.map((r) => r.windowMs))
  const recent = (map.get(key) ?? []).filter((t) => now - t < longest)
  const tooMany = rules.some((r) => recent.filter((t) => now - t < r.windowMs).length >= r.max)
  if (!tooMany) recent.push(now)
  map.set(key, recent)
  return tooMany
}
