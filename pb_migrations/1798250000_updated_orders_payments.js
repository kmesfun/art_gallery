/// <reference path="../pb_data/types.d.ts" />

// Payment tracking for Stripe. Orders are now created only by the checkout hook
// (pb_hooks/checkout.pb.js), so the public "create" rule is closed again.
// An empty status means the order was placed before card payments existed.
migrate((app) => {
  const collection = app.findCollectionByNameOrId("orders")

  const fields = [
    new SelectField({ name: "status", maxSelect: 1, values: ["pending", "paid", "failed", "expired"] }),
    new TextField({ name: "stripeSessionId", max: 255 }),
    new TextField({ name: "stripePaymentId", max: 255 }),
    new DateField({ name: "paidAt" }),
  ]
  for (const field of fields) {
    if (!collection.fields.getByName(field.name)) {
      collection.fields.add(field)
    }
  }

  collection.createRule = null

  return app.save(collection)
}, (app) => {
  // Reopen ordering, but keep the fields so payment records are not lost.
  const collection = app.findCollectionByNameOrId("orders")
  collection.createRule = ""

  return app.save(collection)
})
