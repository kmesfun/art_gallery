import { CLOSE_ICON, addToCart } from "./cart";
import {
  closeOnBackdrop,
  escapeHtml,
  formatMoney,
  guardImage,
  sizePrice,
  type Artwork,
  type SizeSet,
} from "./shop";

/** Size picker plus an add button that always shows the price being added. */
function buyForm(art: Artwork, sizes: SizeSet, scope: string): HTMLFormElement {
  const form = document.createElement("form");
  form.className = "buy";
  const name = `${scope}-${art.id}`;
  form.innerHTML = `
    <fieldset class="sizes">
      <legend class="sr-only">Size for ${escapeHtml(art.title)}</legend>
      ${Object.keys(sizes)
        .map(
          (size, i) =>
            `<label><input type="radio" name="${escapeHtml(name)}" value="${size}"${i ? "" : " checked"} /><span>${size}</span></label>`,
        )
        .join("")}
    </fieldset>
    <button class="btn" type="submit">Add to cart <span class="price"></span></button>`;

  const price = form.querySelector<HTMLElement>(".price")!;
  const selected = () => form.querySelector<HTMLInputElement>("input:checked")!.value;
  const update = () => {
    price.textContent = formatMoney(sizePrice(art.basePrice, sizes[selected()]));
  };
  update();
  form.addEventListener("change", update);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const size = selected();
    form.closest("dialog")?.close();
    addToCart({ artId: art.id, title: art.title, size, unitPrice: sizePrice(art.basePrice, sizes[size]) });
  });
  return form;
}

export function openArtwork(art: Artwork, sizes: SizeSet): void {
  let dialog = document.querySelector<HTMLDialogElement>("#art-dialog");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "art-dialog";
    dialog.className = "modal art-dialog";
    dialog.setAttribute("aria-labelledby", "art-dialog-title");
    closeOnBackdrop(dialog);
    document.body.appendChild(dialog);
  }
  const box = dialog;
  box.innerHTML = `
    <button class="icon-btn" type="button" aria-label="Close">${CLOSE_ICON}</button>
    <div class="art-dialog-image"><img src="${escapeHtml(art.imageUrl)}" alt="${escapeHtml(art.title)}" /></div>
    <div class="art-dialog-body">
      <h2 id="art-dialog-title">${escapeHtml(art.title)}</h2>
      <p>${escapeHtml(art.description)}</p>
    </div>`;
  guardImage(box.querySelector("img")!);
  box.querySelector("button")!.addEventListener("click", () => box.close());
  box.querySelector(".art-dialog-body")!.appendChild(buyForm(art, sizes, "detail"));
  box.showModal();
}

export function renderCatalog(target: HTMLElement, artworks: Artwork[], sizes: SizeSet): void {
  target.removeAttribute("aria-busy");
  target.innerHTML = "";
  for (const art of artworks) {
    const card = document.createElement("article");
    card.className = "art-card";
    card.innerHTML = `
      <button class="art-open" type="button" aria-label="View ${escapeHtml(art.title)}">
        <img src="${escapeHtml(art.imageUrl)}" alt="" loading="lazy" />
      </button>
      <h3>${escapeHtml(art.title)}</h3>
      <p>${escapeHtml(art.description)}</p>`;
    guardImage(card.querySelector("img")!);
    card.querySelector(".art-open")!.addEventListener("click", () => openArtwork(art, sizes));
    card.appendChild(buyForm(art, sizes, "card"));
    target.appendChild(card);
  }
}

export function renderSkeleton(target: HTMLElement, count: number): void {
  target.setAttribute("aria-busy", "true");
  target.innerHTML = '<div class="skeleton" aria-hidden="true"></div>'.repeat(count);
}

export function renderMessage(target: HTMLElement, message: string, action?: { label: string; run: () => void }): void {
  target.removeAttribute("aria-busy");
  target.innerHTML = "";
  const box = document.createElement("div");
  box.className = "empty";
  const text = document.createElement("p");
  text.textContent = message;
  box.appendChild(text);
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn";
    button.textContent = action.label;
    button.addEventListener("click", action.run);
    box.appendChild(button);
  }
  target.appendChild(box);
}
