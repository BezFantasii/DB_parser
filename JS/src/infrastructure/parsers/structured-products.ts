import { productUrl, type Marketplace } from '../../domain/marketplaces.ts';
import { cleanProductName, parseRubles } from '../../domain/product-text.ts';
import type { Offer } from '../../domain/comparison.ts';

function* products(value: unknown, depth = 0): Generator<Record<string, any>> {
  if (!value || typeof value !== 'object' || depth > 12) return;
  if (Array.isArray(value)) {
    for (const child of value.slice(0, 500)) yield* products(child, depth + 1);
    return;
  }
  const object = value as Record<string, any>;
  if ([object['@type']].flat().includes('Product')) yield object;
  for (const key of ['@graph', 'itemListElement', 'item', 'mainEntity'])
    yield* products(object[key], depth + 1);
}
export function structuredOffers(root: Document, address: string, site: Marketplace): Offer[] {
  const result: Offer[] = [];
  for (const script of root.querySelectorAll('script[type="application/ld+json"]')) {
    let data: unknown;
    try {
      data = JSON.parse(script.textContent || '');
    } catch {
      continue;
    }
    for (const product of products(data)) {
      const name = cleanProductName(product.name);
      if (!name) continue;
      for (const offer of [product.offers].flat()) {
        if (!offer || (offer.priceCurrency && offer.priceCurrency !== 'RUB')) continue;
        const price = parseRubles(offer.price);
        if (!price) continue;
        try {
          const url = productUrl(
            new URL(product.url || offer.url || product['@id'], address).href,
            site,
          ).url;
          result.push({
            name,
            url,
            price,
            priceNote: 'Цена из структурированных данных; условия уточняйте в карточке',
          });
          break;
        } catch {
          /* Reject cross-site and non-product links. */
        }
      }
    }
  }
  return result;
}
