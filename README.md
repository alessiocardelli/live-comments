# live-comments

Commenti in tempo reale su qualsiasi sito, fissati agli elementi della pagina, con Claude Code nella stanza.
Lo installi sul tuo server e sul tuo Liveblocks: costi, limiti e dati restano sui tuoi account.

## Cosa serve

- Node 22 o superiore
- un progetto su [Liveblocks](https://liveblocks.io) usato solo per live-comments, con la sua Secret key (`sk_...`)
- un posto dove far girare un server Node, o funzioni compatibili con lo standard Request/Response

Controlla le condizioni d'uso dei piani gratuiti dei servizi che scegli, soprattutto per lavori commerciali.

## Installazione

```bash
npm install
npm run setup -- nome-progetto https://il-tuo-server
```

Il secondo comando stampa le variabili, lo script per il sito e il comando per Claude Code.

| Variabile | Cos'è |
|---|---|
| `LIVEBLOCKS_SECRET_KEY` | la tua Secret key di Liveblocks |
| `LC_SIGNING_KEY` | firma le risposte di Claude e gli id delle persone |
| `LC_PROJECTS` | i tuoi progetti, solo le impronte dei codici |

### Server Node (VPS, container, servizi per app Node)

```bash
npm run build:server
npm start
```

Porta in `PORT` (predefinita 3000). Mettilo dietro HTTPS. Se c'è un proxy davanti che scrive `x-forwarded-for`, imposta `TRUST_PROXY=1`.

### Hosting a funzioni

Se il tuo servizio pubblica da solo i file di `api/` come funzioni, importa il repository (build `npm run build`, cartella `dist`) e aggiungi le tre variabili.

## Uso

La guida è sul tuo server, in `/guida/`. La skill per Claude Code è in `/skill/SKILL.md`.

L'ascolto continuo dei commenti (`lc_watch`) parte spento: acceso, interroga il server finché non lo spegni o passano 20 minuti senza attività, e consuma risorse del tuo hosting.

## Sviluppo

```bash
npm run dev
npm test
```

## Licenza

MIT
