// Helpers for pb_hooks/checkout.pb.js.

const CURRENCY = "usd";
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

// Prices the cart from the artworks collection and sizes.json. The browser only
// says which pieces and sizes it wants and what total the shopper saw; if that
// total is out of date the order is refused (409) so the site can show the new one.
function priceItems(items, shownTotal) {
  const sizes = require(`${__hooks}/sizes.json`);
  const changed = () => new ApiError(409, "Prices or availability changed.", {});

  if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS) {
    throw new BadRequestError(`An order needs between 1 and ${MAX_ITEMS} items.`, {});
  }

  const artworks = {};
  const lines = {};
  let totalCents = 0;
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
    totalCents += cents;

    const lineKey = `${artKey}|${size}`;
    if (lines[lineKey]) {
      lines[lineKey].quantity += 1;
    } else {
      lines[lineKey] = { name: `${title || "Artwork"} (${size})`, cents, quantity: 1 };
    }
    return { artId, title, size, unitPrice: cents / 100 };
  });

  if (Math.round(Number(shownTotal) * 100) !== totalCents) {
    throw changed();
  }
  const lineList = Object.keys(lines).map((key) => lines[key]);
  if (lineList.length > MAX_LINES) {
    throw new BadRequestError(`An order can have at most ${MAX_LINES} different pieces.`, {});
  }
  return { items: priced, lines: lineList, totalCents };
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

function createSession(cfg, order, lines) {
  const params = {
    mode: "payment",
    customer_email: order.getString("buyerEmail"),
    client_reference_id: order.id,
    "metadata[orderId]": order.id,
    "payment_intent_data[metadata][orderId]": order.id,
    success_url: `${cfg.siteUrl}/?checkout=done&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${cfg.siteUrl}/?checkout=cancelled`,
  };
  lines.forEach((line, i) => {
    const at = `line_items[${i}]`;
    params[`${at}[quantity]`] = line.quantity;
    params[`${at}[price_data][currency]`] = CURRENCY;
    params[`${at}[price_data][unit_amount]`] = line.cents;
    params[`${at}[price_data][product_data][name]`] = line.name;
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
  if (!status) {
    return; // Still open, or a slower payment method that hasn't cleared.
  }

  $app.runInTransaction((tx) => {
    let order;
    try {
      order = tx.findFirstRecordByData("orders", "stripeSessionId", session.id);
    } catch (_) {
      $app.logger().error("checkout: no order for Stripe session", "session", session.id, "order", orderId, "status", status);
      return;
    }
    if (order.getString("status") === "paid" || order.getString("status") === status) {
      return;
    }
    order.set("status", status);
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
