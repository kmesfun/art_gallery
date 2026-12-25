import { pb } from "./pocketbase";
import {
  ORDERS_COLLECTION,
  closeOnBackdrop,
  escapeHtml,
  formatMoney,
  getEl,
  guardImage,
  loadArtworks,
  priceForSize,
  toast,
  type Artwork,
} from "./shop";

interface CartItem {
  artId: string;
  title: string;
  size: string;
  unitPrice: number;
}

const STORAGE_KEY = "canvasmarket.cart";
let cart: CartItem[] = read();
const images = new Map<string, string>();

function read(): CartItem[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter(
      (i): i is CartItem =>
        Boolean(i) &&
        typeof i.artId === "string" &&
        typeof i.title === "string" &&
        typeof i.size === "string" &&
        Number.isFinite(i.unitPrice),
    );
  } catch {
    return [];
  }
}

function commit(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
  } catch {
    // Storage can be blocked; the cart then lasts for this page only.
  }
  render();
}

const total = (): number => cart.reduce((sum, item) => sum + item.unitPrice, 0);
const sameLine = (a: CartItem, b: CartItem): boolean => a.artId === b.artId && a.size === b.size;

export function addToCart(item: CartItem): void {
  cart.push(item);
  commit();
  toast(`Added “${item.title}” (${item.size})`, { label: "View cart", run: openCart });
}

/** Bring a saved cart up to date with the live catalogue: drop removed pieces, refresh prices. */
export function syncCart(artworks: Artwork[]): void {
  const byId = new Map(artworks.map((art) => [art.id, art]));
  artworks.forEach((art) => images.set(art.id, art.imageUrl));

  let changed = false;
  const next: CartItem[] = [];
  for (const item of cart) {
    const art = byId.get(item.artId);
    const unitPrice = art ? priceForSize(art.basePrice, item.size) : null;
    if (!art || unitPrice === null) {
      changed = true;
      continue;
    }
    if (unitPrice !== item.unitPrice) changed = true;
    next.push({ ...item, title: art.title, unitPrice });
  }
  cart = next;
  commit();
  if (!changed) return;

  // In an open cart, say so above the order button; a toast would cover it.
  const message = "Your cart was updated to match current prices and availability.";
  if (cart.length && getEl<HTMLDialogElement>("cart-dialog").open) showCheckoutMessage(message);
  else toast(message);
}

function showCheckoutMessage(message: string): void {
  const box = getEl("checkout-error");
  box.textContent = message;
  box.hidden = !message;
}

function openCart(): void {
  const dialog = getEl<HTMLDialogElement>("cart-dialog");
  if (dialog.open) return;
  showCheckoutMessage("");
  dialog.showModal();
}

export function initCart(): void {
  document.body.insertAdjacentHTML(
    "beforeend",
    `
    <dialog id="cart-dialog" class="drawer" aria-labelledby="cart-heading">
      <div class="drawer-head">
        <h2 id="cart-heading">Your cart</h2>
        <button class="icon-btn" id="close-cart-btn" type="button" aria-label="Close cart">${CLOSE_ICON}</button>
      </div>
      <div id="cart-items" class="cart-items"></div>
      <div id="cart-empty" class="empty">
        <p>Your cart is empty.</p>
        <a class="btn" href="/artworks.html">Browse the gallery</a>
      </div>
      <form id="checkout-form" class="checkout-form">
        <div class="cart-total"><span>Total</span><strong id="cart-total"></strong></div>
        <label>Full name <input type="text" id="buyerName" maxlength="200" autocomplete="name" required /></label>
        <label>Email <input type="email" id="buyerEmail" autocomplete="email" required /></label>
        <label>Shipping address
          <textarea id="shippingAddress" rows="3" maxlength="1000" autocomplete="street-address" required></textarea>
        </label>
        <p id="checkout-error" class="form-error" role="alert" hidden></p>
        <button class="btn" type="submit">Place order</button>
        <p class="hint">No payment is taken on this page.</p>
      </form>
    </dialog>
    <dialog id="success-dialog" class="modal small" aria-labelledby="success-heading">
      <h2 id="success-heading">Order received</h2>
      <p id="order-message"></p>
      <button class="btn" id="close-success-btn" type="button">Done</button>
    </dialog>`,
  );

  const dialog = getEl<HTMLDialogElement>("cart-dialog");
  const success = getEl<HTMLDialogElement>("success-dialog");
  const form = getEl<HTMLFormElement>("checkout-form");
  const submit = form.querySelector<HTMLButtonElement>("button[type=submit]")!;

  closeOnBackdrop(dialog);
  closeOnBackdrop(success);
  getEl("open-cart-btn").addEventListener("click", openCart);
  getEl("close-cart-btn").addEventListener("click", () => dialog.close());
  getEl("close-success-btn").addEventListener("click", () => success.close());

  // Keep other open tabs in step.
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY) {
      cart = read();
      render();
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!cart.length || submit.disabled) return;

    const buyerName = getEl<HTMLInputElement>("buyerName").value.trim();
    const orderTotal = total();
    showCheckoutMessage("");
    submit.disabled = true;
    submit.textContent = "Placing order…";

    try {
      const order = await pb.collection(ORDERS_COLLECTION).create({
        buyerName,
        buyerEmail: getEl<HTMLInputElement>("buyerEmail").value.trim(),
        shippingAddress: getEl<HTMLTextAreaElement>("shippingAddress").value.trim(),
        items: cart,
        total: orderTotal,
      });
      getEl("order-message").textContent =
        `Thank you, ${buyerName}. Your order number is ${order.id} and the total is ${formatMoney(order.total)}.`;
      cart = [];
      form.reset();
      commit();
      dialog.close();
      success.showModal();
    } catch (error) {
      console.error(error);
      let message =
        "We couldn’t place your order. Your cart is saved, so please try again, or email hello@canvasmarket.example.";
      if ((error as { status?: number }).status === 409) {
        // The server's prices differ from what the shopper saw: show the new ones first.
        try {
          syncCart(await loadArtworks());
          message =
            "Prices or availability changed since you added these. Please check the new total, then place your order again.";
        } catch (refreshError) {
          console.error(refreshError);
        }
      }
      showCheckoutMessage(message);
    } finally {
      submit.disabled = false;
      submit.textContent = "Place order";
    }
  });

  render();
}

function render(): void {
  const list = getEl("cart-items");
  const lines: { item: CartItem; quantity: number }[] = [];
  for (const item of cart) {
    const line = lines.find((l) => sameLine(l.item, item));
    if (line) line.quantity += 1;
    else lines.push({ item, quantity: 1 });
  }

  // Re-rendering replaces the stepper buttons, so put focus back where it was.
  const focused = document.activeElement?.getAttribute("data-key");
  list.innerHTML = "";

  for (const { item, quantity } of lines) {
    const title = escapeHtml(item.title);
    const key = escapeHtml(`${item.artId}|${item.size}`);
    const row = document.createElement("div");
    row.className = "cart-item";
    row.innerHTML = `
      <div class="thumb"><img src="${escapeHtml(images.get(item.artId) ?? "")}" alt="" /></div>
      <div>
        <p class="cart-item-title">${title}</p>
        <p class="hint">${escapeHtml(item.size)}</p>
        <div class="stepper">
          <button type="button" data-step="-1" data-key="${key}|-" aria-label="Remove one ${title}">−</button>
          <span aria-label="Quantity">${quantity}</span>
          <button type="button" data-step="1" data-key="${key}|+" aria-label="Add one ${title}">+</button>
        </div>
      </div>
      <strong>${formatMoney(item.unitPrice * quantity)}</strong>`;
    guardImage(row.querySelector("img")!);
    row.querySelectorAll<HTMLButtonElement>("[data-step]").forEach((button) =>
      button.addEventListener("click", () => {
        if (button.dataset.step === "1") cart.push({ ...item });
        else cart.splice(cart.findIndex((i) => sameLine(i, item)), 1);
        commit();
      }),
    );
    list.appendChild(row);
  }

  if (focused) {
    const again = [...list.querySelectorAll<HTMLElement>("[data-key]")].find((b) => b.dataset.key === focused);
    (again ?? getEl("close-cart-btn")).focus();
  }

  getEl("cart-empty").hidden = cart.length > 0;
  getEl("checkout-form").hidden = cart.length === 0;
  getEl("cart-total").textContent = formatMoney(total());
  getEl("cart-count").textContent = String(cart.length);
  getEl("open-cart-btn").classList.toggle("has-items", cart.length > 0);
}

export const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
