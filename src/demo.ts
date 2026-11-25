// Pagina di prova: contenuto finto e bottoni che cambiano la pagina,
// per vedere i commenti restare agganciati. La barra arriva da embed.tsx.

const PAGE = `
  <section class="hero"><h1>Disegna con l'AI</h1><p>Un corso per designer che lavorano già.</p></section>
  <ul class="cards">
    <li><h3>Piano base</h3><button>Compra</button></li>
    <li><h3>Piano pro</h3><button>Compra</button></li>
  </ul>`

const content = document.getElementById("content")!

const actions: Record<string, () => void> = {
  "add-banner": () => content.querySelector(".hero")?.insertAdjacentHTML("afterbegin", "<h1>Banner promo</h1>"),
  "swap-cards": () => {
    const ul = content.querySelector(".cards")!
    ul.prepend(ul.lastElementChild!)
  },
  "wrap-hero": () => {
    const hero = content.querySelector(".hero")!
    hero.innerHTML = `<div class="container">${hero.innerHTML}</div>`
  },
  "remove-p": () => content.querySelector(".hero p")?.remove(),
  reset: () => {
    content.innerHTML = PAGE
  },
}
for (const [id, fn] of Object.entries(actions)) document.getElementById(id)!.addEventListener("click", fn)

content.innerHTML = PAGE
