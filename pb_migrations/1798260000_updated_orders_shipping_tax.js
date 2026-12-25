/// <reference path="../pb_data/types.d.ts" />

// Shipping and sales tax. The address is now entered on Stripe's page, so an
// order has none until the shopper finishes there.
migrate((app) => {
  const collection = app.findCollectionByNameOrId("orders")

  for (const name of ["subtotal", "shipping", "tax"]) {
    if (!collection.fields.getByName(name)) {
      collection.fields.add(new NumberField({ name, min: 0 }))
    }
  }
  collection.fields.getByName("shippingAddress").required = false

  return app.save(collection)
}, (app) => {
  // Keep the amounts so payment records are not lost.
  const collection = app.findCollectionByNameOrId("orders")
  collection.fields.getByName("shippingAddress").required = true

  return app.save(collection)
})
