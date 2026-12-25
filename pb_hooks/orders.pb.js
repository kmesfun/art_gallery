/// <reference path="../pb_data/types.d.ts" />

// Prices every shop order on the server. The browser says which pieces and
// sizes the shopper wants and what total they saw; titles, unit prices and the
// stored total always come from the artworks collection and sizes.json.
//
// If the total the shopper saw is out of date, the order is refused with a 409
// so nobody is committed to a price they didn't see. The site then refreshes
// the cart and asks them to confirm.
//
// Orders entered by a superuser (e.g. in the dashboard) are left as typed.

onRecordCreateRequest((e) => {
  if (e.hasSuperuserAuth()) {
    return e.next();
  }

  const MAX_ITEMS = 200;
  const sizes = require(`${__hooks}/sizes.json`);
  const changed = () => new ApiError(409, "Prices or availability changed.", {});

  let items = null;
  try {
    items = JSON.parse(e.record.getString("items"));
  } catch (_) {
    // Reported below.
  }
  if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS) {
    throw new BadRequestError(`An order needs between 1 and ${MAX_ITEMS} items.`, {});
  }

  const artworks = {};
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

    const key = `id:${artId}`;
    if (!artworks[key]) {
      try {
        artworks[key] = $app.findRecordById("artworks", artId);
      } catch (_) {
        throw changed();
      }
    }
    const art = artworks[key];

    // Same rounding as sizePrice() in src/shop.ts.
    const cents = Math.round(art.getFloat("basePrice") * sizes[size] * 100);
    if (!(cents > 0)) {
      throw changed();
    }
    totalCents += cents;
    return { artId, title: art.getString("title"), size, unitPrice: cents / 100 };
  });

  if (Math.round(e.record.getFloat("total") * 100) !== totalCents) {
    throw changed();
  }

  e.record.set("items", priced);
  e.record.set("total", totalCents / 100);

  // Leftover artwork fields on this collection aren't part of an order, so
  // don't let the public write to them or upload files through them.
  for (const name of ["title", "description", "imageFile", "imageUrl", "basePrice"]) {
    if (e.collection.fields.getByName(name)) {
      e.record.set(name, null);
    }
  }

  return e.next();
}, "orders");
