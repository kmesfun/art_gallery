// Helpers for pb_hooks/checkout.pb.js.

const CURRENCY = "usd";
const SHIP_TO = ["US"];
// Stripe tax codes: https://docs.stripe.com/tax/tax-codes
const TAX_CODE_GOODS = "txcd_99999999"; // General, tangible goods
const TAX_CODE_SHIPPING = "txcd_92010001";
const MAX_ITEMS = 200;
const MAX_LINES = 100; // Stripe's limit on different lines in one payment
const SIGNATURE_TOLERANCE_SECONDS = 300;

function config() {
  const key = $os.getenv("STRIPE_SECRET_KEY");
  const siteUrl = $os.getenv("SITE_URL").replace(/\/+$/, "");
  // Without the webhook secret, payments could go through and never be recorded.
  if (!key || !siteUrl || !$os.getenv("STRIPE_WEBHOOK_SECRET")) {
    $app.logger().error("checkout: set STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and SITE_URL");
    return null;
  }
  return { key, siteUrl, apiBase: ($os.getenv("STRIPE_API_BASE") || "https://api.stripe.com").replace(/\/+$/, "") };
}

// Prices the cart from the artworks collection, sizes.json and shipping.json.
// Shipping is one charge per order, set by its most expensive size to ship.
// Stripe adds sales tax later, once it knows the address. The browser only says
// which pieces and sizes it wants and what total the shopper saw; if that
// total is out of date the order is refused (409) so the site can show the new one.
function priceItems(items, shownTotal) {
  const sizes = require(`${__hooks}/sizes.json`);
  const shipping = require(`${__hooks}/shipping.json`);
  const changed = () => new ApiError(409, "Prices or availability changed.", {});

  if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS) {
    throw new BadRequestError(`An order needs between 1 and ${MAX_ITEMS} items.`, {});
  }

  const artworks = {};
  const lines = {};
  let subtotalCents = 0;
  let shippingCents = 0;
  const priced = items.map((item) => {
    const artId = item && item.artId;
    const size = item && item.size;
    if (typeof artId !== "string" || typeof size !== "string") {
      throw new BadRequestError("Each item needs an artwork and a size.", {});
    }
    if (!Object.prototype.hasOwnProperty.call(sizes, size)) {
      throw changed();
    }

    const artKey = `id:${artId}`;
    if (!artworks[artKey]) {
      try {
        artworks[artKey] = $app.findRecordById("artworks", artId);
      } catch (_) {
        throw changed();
      }
    }
    const title = artworks[artKey].getString("title");

    // Same rounding as sizePrice() in src/shop.ts.
    const cents = Math.round(artworks[artKey].getFloat("basePrice") * sizes[size] * 100);
    if (!(cents > 0)) {
      throw changed();
    }
    subtotalCents += cents;

    const sizeShipping = Math.round(shipping[size] * 100);
    if (!(sizeShipping >= 0)) {
      $app.logger().error("checkout: no shipping price in shipping.json", "size", size);
      throw new ApiError(503, "Checkout isn't available right now.", {});
    }
    shippingCents = Math.max(shippingCents, sizeShipping);

    const lineKey = `${artKey}|${size}`;
    if (lines[lineKey]) {
      lines[lineKey].quantity += 1;
    } else {
      lines[lineKey] = { name: `${title || "Artwork"} (${size})`, cents, quantity: 1 };
    }
    return { artId, title, size, unitPrice: cents / 100 };
  });

  const totalCents = subtotalCents + shippingCents;
  if (Math.round(Number(shownTotal) * 100) !== totalCents) {
    throw changed();
  }
  const lineList = Object.keys(lines).map((key) => lines[key]);
  if (lineList.length > MAX_LINES) {
    throw new BadRequestError(`An order can have at most ${MAX_LINES} different pieces.`, {});
  }
  return { items: priced, lines: lineList, subtotalCents, shippingCents, totalCents };
}

function stripe(cfg, method, path, params, idempotencyKey) {
  const headers = { authorization: `Bearer ${cfg.key}` };
  let body = "";
  if (params) {
    headers["content-type"] = "application/x-www-form-urlencoded";
    body = Object.keys(params)
      .map((name) => `${encodeURIComponent(name)}=${encodeURIComponent(params[name])}`)
      .join("&");
  }
  if (idempotencyKey) {
    headers["idempotency-key"] = idempotencyKey;
  }

  const res = $http.send({ url: `${cfg.apiBase}${path}`, method, headers, body, timeout: 30 });
  if (res.statusCode !== 200) {
    const detail = res.json && res.json.error ? res.json.error.message : "";
    throw new Error(`Stripe ${res.statusCode}: ${detail}`);
  }
  return res.json;
}

function createSession(cfg, order, priced) {
  const params = {
    mode: "payment",
    customer_email: order.getString("buyerEmail"),
    client_reference_id: order.id,
    "metadata[orderId]": order.id,
    "payment_intent_data[metadata][orderId]": order.id,
    success_url: `${cfg.siteUrl}/?checkout=done&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${cfg.siteUrl}/?checkout=cancelled`,
    "automatic_tax[enabled]": true,
    "shipping_options[0][shipping_rate_data][type]": "fixed_amount",
    "shipping_options[0][shipping_rate_data][display_name]": "Shipping",
    "shipping_options[0][shipping_rate_data][fixed_amount][amount]": priced.shippingCents,
    "shipping_options[0][shipping_rate_data][fixed_amount][currency]": CURRENCY,
    "shipping_options[0][shipping_rate_data][tax_behavior]": "exclusive",
    "shipping_options[0][shipping_rate_data][tax_code]": TAX_CODE_SHIPPING,
  };
  SHIP_TO.forEach((country, i) => {
    params[`shipping_address_collection[allowed_countries][${i}]`] = country;
  });
  priced.lines.forEach((line, i) => {
    const at = `line_items[${i}]`;
    params[`${at}[quantity]`] = line.quantity;
    params[`${at}[price_data][currency]`] = CURRENCY;
    params[`${at}[price_data][unit_amount]`] = line.cents;
    params[`${at}[price_data][tax_behavior]`] = "exclusive";
    params[`${at}[price_data][product_data][name]`] = line.name;
    params[`${at}[price_data][product_data][tax_code]`] = TAX_CODE_GOODS;
  });

  const session = stripe(cfg, "POST", "/v1/checkout/sessions", params, `order-${order.id}`);
  if (!session.id || !session.url) {
    throw new Error("Stripe returned no payment page");
  }
  return session;
}

function getSession(cfg, sessionId) {
  return stripe(cfg, "GET", `/v1/checkout/sessions/${sessionId}`);
}

// What the shopper settled on Stripe's page: where to ship, and the final amounts.
function applyDetails(order, session) {
  // Newer Stripe API versions nest the shipping details.
  const collected = session.collected_information || {};
  const shipTo = collected.shipping_details || session.shipping_details;
  if (shipTo && shipTo.address) {
    const a = shipTo.address;
    const region = [a.state, a.postal_code].filter(Boolean).join(" ");
    const city = [a.city, region].filter(Boolean).join(", ");
    order.set("shippingAddress", [shipTo.name, a.line1, a.line2, city, a.country].filter(Boolean).join("\n"));
  }

  const totals = session.total_details || {};
  if (typeof session.amount_total === "number") order.set("total", session.amount_total / 100);
  if (typeof totals.amount_tax === "number") order.set("tax", totals.amount_tax / 100);
  if (typeof totals.amount_shipping === "number") order.set("shipping", totals.amount_shipping / 100);
}

// Moves an order to match its Stripe session. Safe to run repeatedly and in any
// order: once an order is paid, nothing here changes it.
function applySession(session, outcome) {
  const orderId = session && session.metadata && session.metadata.orderId;
  if (!orderId) {
    return; // Another payment on the same Stripe account.
  }

  let status = outcome || "";
  if (session.payment_status === "paid") status = "paid";
  else if (!status && session.status === "expired") status = "expired";
  // "complete" without a status is a slower payment method that hasn't cleared.
  const finished = session.status === "complete";
  if (!status && !finished) {
    return;
  }

  $app.runInTransaction((tx) => {
    let order;
    try {
      order = tx.findFirstRecordByData("orders", "stripeSessionId", session.id);
    } catch (_) {
      $app.logger().error("checkout: no order for Stripe session", "session", session.id, "order", orderId, "status", status);
      return;
    }
    const current = order.getString("status");
    if (current === "paid" || (status && current === status)) {
      return;
    }
    if (finished) applyDetails(order, session);
    if (status) order.set("status", status);
    if (status === "paid") {
      order.set("paidAt", new DateTime());
      order.set("stripePaymentId", String(session.payment_intent || ""));
    }
    tx.save(order);
  });
}

// https://docs.stripe.com/webhooks#verify-manually
function verifySignature(payload, header, secret) {
  let timestamp = "";
  const signatures = [];
  for (const part of String(header || "").split(",")) {
    const at = part.indexOf("=");
    const name = part.slice(0, at).trim();
    if (name === "t") timestamp = part.slice(at + 1);
    if (name === "v1") signatures.push(part.slice(at + 1));
  }
  if (!/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > SIGNATURE_TOLERANCE_SECONDS) {
    return false;
  }
  const expected = $security.hs256(`${timestamp}.${payload}`, secret);
  return signatures.some((signature) => $security.equal(signature, expected));
}

module.exports = { applySession, config, createSession, getSession, priceItems, verifySignature };
