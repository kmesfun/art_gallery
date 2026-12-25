import { pb } from "./pocketbase";
import {
  closeOnBackdrop,
  escapeHtml,
  formatMoney,
  getEl,
  guardImage,
  loadArtworks,
  priceForSize,
  readPocketBaseError,
  shippingFor,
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
const DETAILS_KEY = "canvasmarket.details";
const DETAIL_FIELDS = ["buyerName", "buyerEmail"];
const PAY_LABEL = "Continue to payment";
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

function shipping(): number {
  return shippingFor(cart.map((item) => item.size));
}

/** Art plus shipping. Stripe adds any sales tax on its own page. */
function orderTotal(): number {
  return Math.round((total() + shipping()) * 100) / 100;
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
        <div class="cart-line"><span>Subtotal</span><span id="cart-subtotal"></span></div>
        <div class="cart-line"><span>Shipping</span><span id="cart-shipping"></span></div>
        <div class="cart-total"><span>Total before tax</span><strong id="cart-total"></strong></div>
        <label>Full name <input type="text" id="buyerName" maxlength="200" autocomplete="name" required /></label>
        <label>Email <input type="email" id="buyerEmail" autocomplete="email" required /></label>
        <p id="checkout-error" class="form-error" role="alert" hidden></p>
        <button class="btn" type="submit">${PAY_LABEL}</button>
        <p class="hint">Next, you’ll enter your address and pay by card on a secure page hosted by Stripe. Any sales tax is added there. We ship within the US only.</p>
      </form>
    </dialog>
    <dialog id="success-dialog" class="modal small" aria-labelledby="success-heading">
      <h2 id="success-heading"></h2>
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

  const setBusy = (busy: boolean) => {
    submit.disabled = busy;
    submit.textContent = busy ? "Opening secure payment…" : PAY_LABEL;
  };
  // Coming back from Stripe with the Back button can restore this page mid-submit.
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) setBusy(false);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!cart.length || submit.disabled) return;

    showCheckoutMessage("");
    setBusy(true);
    const details = readDetails();
    const shownTotal = orderTotal();
    saveDetails(details);

    try {
      const { url } = await pb.send<{ url: string }>("/api/checkout", {
        method: "POST",
        body: { ...details, items: cart, total: shownTotal },
      });
      window.location.assign(url); // Stays busy until the payment page opens.
    } catch (error) {
      console.error(error);
      const status = (error as { status?: number }).status;
      let message =
        "We couldn’t start the payment, and you haven’t been charged. Your cart is saved, so please try again, or email hello@canvasmarket.example.";
      if (status === 400) message = readPocketBaseError(error);
      if (status === 409) {
        // The server's prices differ from what the shopper saw: show the new ones first.
        try {
          syncCart(await loadArtworks());
          // Same total after a refresh means this page itself is out of date.
          message =
            orderTotal() === shownTotal
              ? "Our prices have been updated. Please reload this page to see them. Your cart is saved."
              : "Prices or availability changed since you added these. Please check the new total, then continue to payment.";
        } catch (refreshError) {
          console.error(refreshError);
        }
      }
      showCheckoutMessage(message);
      setBusy(false);
    }
  });

  restoreDetails();
  render();
  void handleReturn();
}

function readDetails(): Record<string, string> {
  return Object.fromEntries(DETAIL_FIELDS.map((id) => [id, getEl<HTMLInputElement>(id).value.trim()]));
}

/** Keep the form for this tab only, so cancelling on Stripe doesn't mean typing it all again. */
function saveDetails(details: Record<string, string> | null): void {
  try {
    if (details) sessionStorage.setItem(DETAILS_KEY, JSON.stringify(details));
    else sessionStorage.removeItem(DETAILS_KEY);
  } catch {
    // Storage can be blocked; the shopper then retypes the form.
  }
}

function restoreDetails(): void {
  try {
    const saved = JSON.parse(sessionStorage.getItem(DETAILS_KEY) ?? "{}") as Record<string, unknown>;
    for (const id of DETAIL_FIELDS) {
      if (typeof saved[id] === "string") getEl<HTMLInputElement>(id).value = saved[id];
    }
  } catch {
    // Nothing usable saved.
  }
}

interface PaymentStatus {
  orderId: string;
  status: "pending" | "paid" | "failed" | "expired";
  total: number;
}

/** Shoppers land back here from Stripe with ?checkout=done or ?checkout=cancelled. */
async function handleReturn(): Promise<void> {
  const params = new URLSearchParams(window.location.search);
  const outcome = params.get("checkout");
  if (!outcome) return;
  const forgetReturn = () => window.history.replaceState(null, "", window.location.pathname);

  if (outcome !== "done") {
    forgetReturn();
    if (cart.length) {
      openCart();
      showCheckoutMessage("Payment cancelled. You haven’t been charged, and your cart is still here.");
    }
    return;
  }

  try {
    const result = await pb.send<PaymentStatus>("/api/checkout/status", {
      query: { session_id: params.get("session_id") ?? "" },
    });
    forgetReturn();
    if (result.status === "failed" || result.status === "expired") {
      showResult("Payment didn’t go through", "You haven’t been charged, and your cart is still here if you’d like to try again.");
      return;
    }
    cart = [];
    commit();
    saveDetails(null);
    getEl<HTMLFormElement>("checkout-form").reset();
    if (result.status === "paid") {
      showResult(
        "Payment received",
        `Thank you. Your order number is ${result.orderId} and you paid ${formatMoney(result.total)}.`,
      );
    } else {
      showResult(
        "Payment processing",
        `Thank you. Your order number is ${result.orderId}. Your bank is still confirming the payment of ${formatMoney(result.total)}, so there’s no need to pay again.`,
      );
    }
  } catch (error) {
    // Keep the address as it is, so reloading the page checks again.
    console.error(error);
    showResult(
      "We couldn’t confirm your payment yet",
      "Please don’t pay again. Reload this page to check, or email hello@canvasmarket.example.",
    );
  }
}

function showResult(heading: string, message: string): void {
  getEl("success-heading").textContent = heading;
  getEl("order-message").textContent = message;
  getEl<HTMLDialogElement>("success-dialog").showModal();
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
  getEl("cart-subtotal").textContent = formatMoney(total());
  getEl("cart-shipping").textContent = formatMoney(shipping());
  getEl("cart-total").textContent = formatMoney(orderTotal());
  getEl("cart-count").textContent = String(cart.length);
  getEl("open-cart-btn").classList.toggle("has-items", cart.length > 0);
}

export const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
