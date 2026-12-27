import {
  krogerProductAtStoreSchema,
  krogerProductSchema,
  krogerStoreIdSchema,
  type KrogerProduct,
  type KrogerProductAtStore,
  type KrogerStore,
} from '@forkthisrecipe/shared';
import { z } from 'zod';

/*
 * What Kroger sends, read one thing at a time: anything missing or of another shape is left out by
 * itself, and never takes the product or the store with it.
 */

/** An object to look into, or an empty one. */
const looseSchema = z.record(z.string(), z.unknown()).catch({});
const listSchema = z.array(z.unknown()).catch([]);

const productSchema = z.object({
  upc: krogerProductSchema.shape.upc,
  description: z.string().min(1),
  brand: z.string().nullish().catch(null),
  items: listSchema,
  images: listSchema,
});
const storeSchema = z.object({
  locationId: krogerStoreIdSchema,
  name: z.string().min(1),
  chain: z.string().nullish().catch(null),
  address: looseSchema,
});

/** The best first. */
const PICTURE_SIZES = ['small', 'medium', 'thumbnail', 'large', 'xlarge'];
const ADDRESS_FIELDS = ['addressLine1', 'addressLine2', 'city', 'state', 'zipCode'];

/** One product as Kroger words it, or none when it cannot be added or named. */
export function readProduct(sent: unknown, { has_store }: { has_store: boolean }): KrogerProduct[] {
  const product = productSchema.safeParse(sent).data;
  if (!product) return [];
  const { upc, description, brand, items, images } = product;
  const item = looseSchema.parse(items[0]);
  return [
    {
      ...{ upc, description, brand: brand ?? null },
      size_text: z.string().nullable().catch(null).parse(item.size),
      picture_url: readPicture(images),
      at_store: has_store ? readAtStore(item) : null,
    },
  ];
}

function readAtStore(item: Record<string, unknown>): KrogerProductAtStore {
  const [price, fulfillment, inventory] = [item.price, item.fulfillment, item.inventory].map(
    (part) => looseSchema.parse(part),
  );
  const { shape } = krogerProductAtStoreSchema;
  return {
    // Kroger writes 0 for no promotion, which these do not take.
    regular_price_usd: shape.regular_price_usd.catch(null).parse(price?.regular),
    promo_price_usd: shape.promo_price_usd.catch(null).parse(price?.promo),
    stock_level: shape.stock_level.catch(null).parse(inventory?.stockLevel),
    is_for_pickup: shape.is_for_pickup.catch(null).parse(fulfillment?.curbside),
    is_for_delivery: shape.is_for_delivery.catch(null).parse(fulfillment?.delivery),
  };
}

/** The featured picture or the front one, in a small size, if Kroger's own site has it. */
function readPicture(images: unknown[]): string | null {
  const rankImage = ({ featured, perspective }: Record<string, unknown>) =>
    featured === true ? 0 : perspective === 'front' ? 1 : 2;
  const rankSize = ({ size }: Record<string, unknown>) =>
    typeof size === 'string' && PICTURE_SIZES.includes(size)
      ? PICTURE_SIZES.indexOf(size)
      : PICTURE_SIZES.length;

  const best_images = images
    .map((image) => looseSchema.parse(image))
    .sort((one, other) => rankImage(one) - rankImage(other));
  for (const { sizes } of best_images) {
    const best_sizes = listSchema
      .parse(sizes)
      .map((size) => looseSchema.parse(size))
      .sort((one, other) => rankSize(one) - rankSize(other));
    for (const { url } of best_sizes) {
      const address = krogerProductSchema.shape.picture_url.safeParse(url).data;
      if (address) return address;
    }
  }
  return null;
}

/** One store as Kroger words it, or none when it cannot be named or chosen. */
export function readStore(sent: unknown): KrogerStore[] {
  const store = storeSchema.safeParse(sent).data;
  if (!store) return [];
  const { locationId: id, name, chain, address } = store;
  const address_parts = ADDRESS_FIELDS.flatMap((field) => {
    const part = address[field];
    return typeof part === 'string' && part !== '' ? [part] : [];
  });
  return [{ id, name, chain: chain ?? null, address_parts }];
}
