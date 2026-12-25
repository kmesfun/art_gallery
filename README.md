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

`pb_hooks/checkout.pb.js` prices every order on the server from the `artworks` collection, whatever the browser sends.

## Card payments (Stripe)

Checkout sends the shopper to Stripe's hosted payment page, so card details never reach this site or PocketBase. Orders start as `pending` and become `paid` only when Stripe confirms the payment. **Only ship orders whose `status` is `paid`.** An empty `status` means the order was placed before card payments were added.

PocketBase needs these environment variables. Without them checkout is refused, and no order is taken:

| Variable | Value |
|---|---|
| `STRIPE_SECRET_KEY` | Stripe secret key: `sk_test_...` while testing, `sk_live_...` when live |
| `STRIPE_WEBHOOK_SECRET` | Signing secret of the webhook endpoint, `whsec_...` |
| `SITE_URL` | Public address of the storefront, e.g. `https://example.com`. Shoppers return here |

Keep both secrets out of the repository and out of `VITE_` variables.

In the Stripe dashboard, add a webhook endpoint for `https://<your PocketBase address>/api/stripe/webhook` with these events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`.

To test on your own computer, install the Stripe CLI and run the command below. It prints the `whsec_...` secret to use.

```bash
stripe listen --forward-to 127.0.0.1:8090/api/stripe/webhook
```

Then start PocketBase with `SITE_URL=http://localhost:5173` and your test key, and pay with card `4242 4242 4242 4242`, any future date and any CVC.

Refunds are made in the Stripe dashboard and don't change the order's `status` here.

## Shipping and sales tax

Orders ship within the US only. `pb_hooks/shipping.json` holds the shipping price for each size in dollars; each order pays one charge, the highest among its sizes. After editing it, rebuild the site and restart PocketBase.

Shoppers enter their address on Stripe's page, where [Stripe Tax](https://docs.stripe.com/tax) works out the sales tax. The address, tax and final total are saved on the order when they finish. **Set up Stripe Tax before taking orders**, in test mode and again in live mode:

1. In the Stripe dashboard, open Tax and enter your business address. Without it, Stripe refuses to start any payment.
2. Add a registration for each state where you are registered to collect sales tax. Stripe charges no tax anywhere else.

Artwork is taxed as general physical goods and shipping as shipping. If your accountant wants other categories, change the tax codes at the top of `pb_hooks/checkout/lib.js`.
