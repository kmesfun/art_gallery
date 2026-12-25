import "./styles.css";
import "./artTrendsPanel";
import { initCart, syncCart } from "./cart";
import { openArtwork, renderCatalog, renderMessage, renderSkeleton } from "./catalog";
import { SHOP_SIZES, escapeHtml, getEl, loadArtworks, type Artwork } from "./shop";

const FEATURED_COUNT = 6;
const catalog = getEl("catalog");
const wall = getEl("hero-wall");

initCart();
void refresh();

async function refresh(): Promise<void> {
  renderSkeleton(catalog, 3);
  try {
    const artworks = await loadArtworks();
    syncCart(artworks);
    if (!artworks.length) {
      renderMessage(catalog, "New work is on its way. Nothing is listed for sale right now.");
      return;
    }
    renderCatalog(catalog, artworks.slice(0, FEATURED_COUNT), SHOP_SIZES);
    getEl("see-all").textContent = `See all ${artworks.length} in the gallery`;
    void hang(artworks);
  } catch (error) {
    console.error(error);
    renderMessage(catalog, "We couldn’t load the artwork. Check your connection and try again.", {
      label: "Try again",
      run: () => void refresh(),
    });
  }
}

/** Hang the newest pieces whose images load on the hero wall, replacing the drawn placeholders. */
async function hang(artworks: Artwork[]): Promise<void> {
  const loaded = await Promise.all(
    artworks.slice(0, FEATURED_COUNT).map(async (art) => {
      if (!art.imageUrl) return null;
      const img = new Image();
      img.src = art.imageUrl;
      try {
        await img.decode();
        return { art, ratio: img.naturalWidth / img.naturalHeight };
      } catch {
        return null;
      }
    }),
  );
  const pieces = loaded.filter((p) => p !== null).slice(0, 3);
  if (!pieces.length) return;

  wall.innerHTML = "";
  for (const { art, ratio } of pieces) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "hung";
    button.style.setProperty("--ratio", String(ratio));
    button.setAttribute("aria-label", `View ${art.title}`);
    button.innerHTML = `<img src="${escapeHtml(art.imageUrl)}" alt="" />`;
    button.addEventListener("click", () => openArtwork(art, SHOP_SIZES));
    wall.appendChild(button);
  }
}
