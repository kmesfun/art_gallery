import { pb } from "./pocketbase";

export const ARTWORK_COLLECTION = import.meta.env.VITE_ARTWORK_COLLECTION ?? "artworks";
export const ORDERS_COLLECTION = import.meta.env.VITE_ORDERS_COLLECTION ?? "orders";

/** Size name -> price multiplier. The shop and gallery pages sell different size sets. */
export type SizeSet = Record<string, number>;
export const SHOP_SIZES: SizeSet = { Small: 1, Medium: 1.35, Large: 1.75 };
export const GALLERY_SIZES: SizeSet = { "8x10": 1, "11x17": 1.45, "20x24": 2.2 };
const ALL_SIZES: SizeSet = { ...SHOP_SIZES, ...GALLERY_SIZES };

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

/** Current price for a size label from either size set, or null if it is no longer sold. */
export function priceForSize(basePrice: number, size: string): number | null {
  const multiplier = ALL_SIZES[size];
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
    document.body.appendChild(el);
  }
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
