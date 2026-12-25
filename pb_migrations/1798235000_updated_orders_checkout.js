/// <reference path="../pb_data/types.d.ts" />

// Lets shoppers place orders: adds the fields checkout sends and opens "create".
// List, view, update and delete rules are not touched, so orders stay private.
migrate((app) => {
  const collection = app.findCollectionByNameOrId("orders")

  const fields = [
    new TextField({ name: "buyerName", required: true, max: 200 }),
    new EmailField({ name: "buyerEmail", required: true }),
    new TextField({ name: "shippingAddress", required: true, max: 1000 }),
    new JSONField({ name: "items", required: true, maxSize: 100000 }),
    new NumberField({ name: "total", required: true, min: 0 }),
  ]

  // Skip fields that were already added by hand in the dashboard.
  for (const field of fields) {
    if (!collection.fields.getByName(field.name)) {
      collection.fields.add(field)
    }
  }

  collection.createRule = ""

  return app.save(collection)
}, (app) => {
  // Close ordering again, but keep the fields so existing orders are not lost.
  const collection = app.findCollectionByNameOrId("orders")
  collection.createRule = null

  return app.save(collection)
})
