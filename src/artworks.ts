import "./styles.css";
import "./artTrendsPanel";
import { initCart, syncCart } from "./cart";
import { renderCatalog, renderMessage, renderSkeleton } from "./catalog";
import { GALLERY_SIZES, getEl, loadArtworks, type Artwork } from "./shop";

const catalog = getEl("gallery-catalog");
const status = getEl("gallery-status");
const search = getEl<HTMLInputElement>("gallery-search");
const sort = getEl<HTMLSelectElement>("gallery-sort");

let artworks: Artwork[] = [];

initCart();
search.addEventListener("input", show);
sort.addEventListener("change", show);
void refresh();

async function refresh(): Promise<void> {
  status.textContent = "Loading artworks…";
  renderSkeleton(catalog, 6);
  search.disabled = sort.disabled = true;
  try {
    artworks = await loadArtworks();
    syncCart(artworks);
    search.disabled = sort.disabled = artworks.length === 0;
    show();
  } catch (error) {
    console.error(error);
    status.textContent = "";
    renderMessage(catalog, "We couldn’t load the gallery. Check your connection and try again.", {
      label: "Try again",
      run: () => void refresh(),
    });
  }
}

function show(): void {
  if (!artworks.length) {
    status.textContent = "";
    renderMessage(catalog, "New work is on its way. Nothing is listed for sale right now.");
    return;
  }

  const query = search.value.trim().toLowerCase();
  const matches = artworks.filter((art) => `${art.title} ${art.description}`.toLowerCase().includes(query));
  if (sort.value === "low") matches.sort((a, b) => a.basePrice - b.basePrice);
  if (sort.value === "high") matches.sort((a, b) => b.basePrice - a.basePrice);

  status.textContent = `${matches.length} ${matches.length === 1 ? "piece" : "pieces"}`;
  if (!matches.length) {
    renderMessage(catalog, `Nothing matches “${search.value.trim()}”.`, {
      label: "Clear search",
      run: () => {
        search.value = "";
        show();
        search.focus();
      },
    });
    return;
  }
  renderCatalog(catalog, matches, GALLERY_SIZES);
}
