import shipping from "../pb_hooks/shipping.json";
import sizes from "../pb_hooks/sizes.json";
import { pb } from "./pocketbase";

export const ARTWORK_COLLECTION = import.meta.env.VITE_ARTWORK_COLLECTION ?? "artworks";

/** Size name -> price multiplier. The checkout hook reads the same file, so edit prices there. */
export const SIZES: Record<string, number> = sizes;

const SHIPPING: Record<string, number> = shipping;

/** One shipping charge per order, set by its most expensive size to ship. */
export function shippingFor(sizesInCart: string[]): number {
  return Math.max(0, ...sizesInCart.map((size) => SHIPPING[size] ?? 0));
}

export interface Artwork {
  id: string;
  title: string;
  imageUrl: string;
  description: string;
  basePrice: number;
}

interface ArtworkRecord {
  id: string;
  title: string;
  imageUrl?: string;
  imageFile?: string;
  description?: string;
  basePrice: number;
}

export async function loadArtworks(): Promise<Artwork[]> {
  const records = await pb.collection(ARTWORK_COLLECTION).getFullList<ArtworkRecord>({
    sort: "-createdAt",
  });

  return records.map((record) => ({
    id: record.id,
    title: record.title,
    imageUrl: record.imageFile
      ? pb.files.getURL(record as unknown as { [key: string]: unknown }, record.imageFile)
      : (record.imageUrl ?? ""),
    description: record.description || "Original artwork",
    basePrice: record.basePrice,
  }));
}

export function sizePrice(basePrice: number, multiplier: number): number {
  return Math.round(basePrice * multiplier * 100) / 100;
}

/** Current price for a size label, or null if that size is no longer sold. */
export function priceForSize(basePrice: number, size: string): number | null {
  const multiplier = SIZES[size];
  return multiplier === undefined ? null : sizePrice(basePrice, multiplier);
}

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
export const formatMoney = (value: number): string => money.format(value);

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function getEl<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required element: #${id}`);
  }
  return el as T;
}

/** Swap an image that is missing or fails to load for a neutral placeholder. */
export function guardImage(img: HTMLImageElement): void {
  const fail = () => {
    const note = document.createElement("span");
    note.className = "no-image";
    note.textContent = "Image unavailable";
    img.replaceWith(note);
  };
  if (!img.getAttribute("src")) {
    fail();
  } else {
    img.addEventListener("error", fail, { once: true });
  }
}

/** Dialogs close when the backdrop is clicked (Escape already works natively). */
export function closeOnBackdrop(dialog: HTMLDialogElement): void {
  dialog.addEventListener("mousedown", (event) => {
    if (event.target === dialog) dialog.close();
  });
}

let toastTimer = 0;
export function toast(message: string, action?: { label: string; run: () => void }): void {
  let el = document.getElementById("toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.className = "toast";
    el.setAttribute("role", "status");
  }
  // An open dialog covers the page, so show the message inside it.
  const host = document.querySelector("dialog[open]") ?? document.body;
  if (el.parentElement !== host) host.appendChild(el);
  const box = el;
  box.textContent = message;
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    button.addEventListener("click", () => {
      box.classList.remove("show");
      action.run();
    });
    box.appendChild(button);
  }
  box.classList.add("show");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => box.classList.remove("show"), 5000);
}

export function readPocketBaseError(error: unknown): string {
  if (error && typeof error === "object") {
    const maybeError = error as {
      message?: string;
      response?: { message?: string; data?: Record<string, { message?: string }> };
    };

    const fieldErrors = Object.values(maybeError.response?.data ?? {})
      .map((entry) => entry?.message)
      .filter((msg): msg is string => Boolean(msg));

    if (fieldErrors.length > 0) return fieldErrors.join("; ");
    if (maybeError.response?.message) return maybeError.response.message;
    if (maybeError.message) return maybeError.message;
  }

  return "Unknown error";
}
