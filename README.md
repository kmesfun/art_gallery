# art_gallery

## Art trends assistant

The home page and the gallery page have an **Ask About Art Trends** panel. Visitors ask questions about what's happening in the art world, and the answer comes back with links to the sources it used.

How it works:

- `pb_hooks/art_trends.pb.js` adds `POST /api/art-trends/ask` to PocketBase. It calls the Claude API (`claude-opus-5-5`) with the web search tool, so answers about recent events come from current sources rather than the model's memory.
- `pb_hooks/art_trends/lib.js` holds the prompt, input checks, a per-IP rate limit (12 questions per 10 minutes, in memory), and the API call.
- `src/artTrends.ts` is the typed client (`askArtTrends`, `TrendsConversation`), and `src/artTrendsPanel.ts` renders the panel into any `<div id="art-trends">`.

Setup: start PocketBase with your Claude API key in its environment. The key stays on the server and is never sent to the browser.

```bash
ANTHROPIC_API_KEY=sk-ant-... ./pocketbase serve
```

Optional environment variables: `ART_TRENDS_MODEL` to use a different Claude model, and `ANTHROPIC_BASE_URL` to point at a proxy. Without a key the endpoint returns 503 and the panel shows an error; the rest of the site is unaffected.

## Pages

- `index.html`: storefront. `artworks.html`: searchable gallery. `admin.html`: staff sign-in and artwork upload (linked in the footer).
- Shared code: `src/shop.ts` (data, prices, helpers), `src/cart.ts` (cart and checkout), `src/catalog.ts` (artwork cards and detail view).

## Sizes and order totals

`pb_hooks/sizes.json` holds the size names and price multipliers. The site and the server both read it, so after editing it, rebuild the site and restart PocketBase.

`pb_hooks/orders.pb.js` prices every order on the server from the `artworks` collection. Deploy the `pb_hooks` folder with PocketBase: without it, orders are stored with whatever total the browser sends.
