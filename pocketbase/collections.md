# PocketBase Collection Blueprint

## users (auth collection)
- email/password: default auth fields
- isAdmin: bool (default false)

## artworks
- title: text (required)
- imageUrl: url (optional)
- imageFile: file (optional)
- description: text
- basePrice: number (required, min 1)

Rules:
- List: ``
- View: ``
- Create: `@request.auth.isAdmin = true`
- Update: `@request.auth.isAdmin = true`
- Delete: `@request.auth.isAdmin = true`

## orders
- buyerName: text (required)
- buyerEmail: email (required)
- shippingAddress: text (from Stripe when the shopper finishes there)
- items: json (required)
- subtotal, shipping, tax: number
- total: number (required; art and shipping, plus tax once the shopper finishes on Stripe; set by `pb_hooks/checkout.pb.js`)
- status: select (pending, paid, failed, expired)
- stripeSessionId, stripePaymentId: text
- paidAt: date

Rules:
- Create: superusers only (shoppers order through `POST /api/checkout`)
- List/View/Update/Delete: configure for admin-only as needed

## Notes
- The frontend signs in against `VITE_AUTH_COLLECTION` (default `users`).
- Collection names are configurable via `VITE_AUTH_COLLECTION` and `VITE_ARTWORK_COLLECTION`.
- Do not use PocketBase superuser credentials in frontend code.
