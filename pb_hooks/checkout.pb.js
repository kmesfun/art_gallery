/// <reference path="../pb_data/types.d.ts" />

// Card payments through Stripe Checkout (Stripe's hosted payment page).
//
// POST /api/checkout          prices the cart, saves a "pending" order and
//                             returns { url } of the Stripe page to send the shopper to
// GET  /api/checkout/status   ?session_id=... what the return page shows the shopper
// POST /api/stripe/webhook    Stripe reports payments here; this marks orders paid
//
// Needs STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and SITE_URL (see README).
// Handlers run in isolated runtimes, so helpers are require()d inside each one.

routerAdd("POST", "/api/checkout", (e) => {
  const lib = require(`${__hooks}/checkout/lib.js`);
  const config = lib.config();
  if (!config) {
    throw new ApiError(503, "Checkout isn't available right now.", {});
  }

  const body = e.requestInfo().body || {};
  const priced = lib.priceItems(body.items, body.total);

  const order = new Record($app.findCollectionByNameOrId("orders"));
  order.set("buyerName", String(body.buyerName || "").trim());
  order.set("buyerEmail", String(body.buyerEmail || "").trim());
  order.set("items", priced.items);
  order.set("subtotal", priced.subtotalCents / 100);
  order.set("shipping", priced.shippingCents / 100);
  // Before tax; Stripe reports the tax, final total and address with the payment.
  order.set("total", priced.totalCents / 100);
  order.set("status", "pending");
  try {
    $app.save(order);
  } catch (err) {
    throw new BadRequestError("Please check your name and email.", {});
  }

  try {
    const session = lib.createSession(config, order, priced);
    order.set("stripeSessionId", session.id);
    $app.save(order);
    return e.json(200, { url: session.url });
  } catch (err) {
    $app.logger().error("checkout: could not start payment", "order", order.id, "error", String(err));
    // The shopper never reached a payment page, so there is no order.
    $app.delete(order);
    throw new ApiError(502, "We couldn't start the payment. Please try again.", {});
  }
});

routerAdd("GET", "/api/checkout/status", (e) => {
  const lib = require(`${__hooks}/checkout/lib.js`);
  const sessionId = e.request.url.query().get("session_id");
  if (!/^cs_[A-Za-z0-9_]{10,250}$/.test(sessionId)) {
    throw new BadRequestError("Unknown payment.", {});
  }

  let order;
  try {
    order = $app.findFirstRecordByData("orders", "stripeSessionId", sessionId);
  } catch (_) {
    throw new NotFoundError("Unknown payment.", {});
  }

  // The shopper can get back before the webhook does, so ask Stripe directly.
  const config = lib.config();
  if (config && order.getString("status") === "pending") {
    try {
      lib.applySession(lib.getSession(config, sessionId));
      order = $app.findRecordById("orders", order.id);
    } catch (err) {
      $app.logger().error("checkout: status check failed", "order", order.id, "error", String(err));
    }
  }

  return e.json(200, {
    orderId: order.id,
    status: order.getString("status"),
    total: order.getFloat("total"),
  });
});

routerAdd("POST", "/api/stripe/webhook", (e) => {
  const lib = require(`${__hooks}/checkout/lib.js`);
  const secret = $os.getenv("STRIPE_WEBHOOK_SECRET");
  if (!secret) {
    $app.logger().error("stripe webhook: STRIPE_WEBHOOK_SECRET is missing");
    throw new ApiError(503, "Webhook is not configured.", {});
  }

  const payload = readerToString(e.request.body);
  if (!lib.verifySignature(payload, e.request.header.get("Stripe-Signature"), secret)) {
    throw new BadRequestError("Invalid signature.", {});
  }

  const event = JSON.parse(payload);
  const session = event.data && event.data.object;
  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
    case "checkout.session.expired":
      lib.applySession(session);
      break;
    case "checkout.session.async_payment_failed":
      lib.applySession(session, "failed");
      break;
  }
  // An error above returns a non-200, and Stripe sends the event again later.
  return e.json(200, { received: true });
});
