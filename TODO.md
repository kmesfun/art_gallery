# To do

## Before launch

- [ ] **Make a Stripe test payment.** Follow "Card payments (Stripe)" in the [README](README.md) and check that the order shows as `paid` in PocketBase. Checkout has only been tested against a mock of Stripe so far.
- [ ] **Replace the placeholder contact email.** `hello@canvasmarket.example` can't receive mail. It appears in the booking and mailing list buttons, the footer, and the checkout and payment messages.
- [ ] **Decide on shipping and tax.** Shoppers currently pay only the price of the art.
- [ ] **Set up live Stripe payments and publish the site.** Back up `pb_data`, add the live webhook in Stripe, and set `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `SITE_URL` on the server. Then deploy `dist`, `pb_hooks` and `pb_migrations` together. Without these settings, checkout refuses every order.

## Later

- [ ] **Test the art trends assistant** with a real `ANTHROPIC_API_KEY`.
- [ ] **Show measurements** for Small, Medium and Large.
