// Dati che non devono uscire dalla pagina: i commenti finiscono nello Storage condiviso e nel contesto dell'agente.
// Si maschera prima di salvare, e con la stessa funzione si confronta il testo quando si riaggancia un commento.

// indirizzo senza query string né frammento: lì stanno token, email e id di sessione
export function stripQuery(value: string): string {
  const cut = value.search(/[?#]/)
  return cut === -1 ? value : value.slice(0, cut)
}

export function redact(text: string): string {
  return text
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, "[token]")
    .replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [token]")
    .replace(/\b(token|access_token|id_token|key|api[_-]?key|secret|password|pwd|auth|session|sid|sig|signature|code)=[^\s&"'#]+/gi, "$1=[nascosto]")
    .replace(/\b(sk|pk|rk)_(live|test|dev|prod)_[A-Za-z0-9]{8,}/g, "[chiave]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}(?:\s?[A-Z0-9]{1,3})?\b/g, "[iban]")
    .replace(/\b\d(?:[ -]?\d){11,}\b/g, "[numero]")
}
