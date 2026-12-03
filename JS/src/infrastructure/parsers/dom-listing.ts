import { productUrl, type Marketplace } from '../../domain/marketplaces.ts';
import { cleanProductName, parseRubles } from '../../domain/product-text.ts';
import type { Offer } from '../../domain/comparison.ts';
import { structuredOffers } from './structured-products.ts';

type CardSelectors = { card: string; titles: string[]; prices: string[] };
const SELECTORS: Record<Marketplace, CardSelectors> = {
  ozon: {
    card: '[data-index], [data-product-id]',
    titles: [
      '[data-widget="tileTitle"]',
      '[itemprop="name"]',
      '[class*="tsBody500Medium"]',
      '[class*="tsBodyControl500Medium"]',
    ],
    prices: [
      '[data-widget="tilePrice"]',
      '[class*="priceSm"]',
      '[class*="priceMain"]',
      '[itemprop="price"]',
    ],
  },
  wb: {
    card: 'article.product-card, .product-card, [data-nm-id]',
    titles: ['[data-testid="productName"]', '.product-card__name', '[itemprop="name"]'],
    prices: [
      '[data-testid="product-card-price"] [class*="mainPrice"]',
      '[data-testid="product-card-price"]',
      '.price__lower-price',
      '.lower-price',
      '[itemprop="price"]',
    ],
  },
  yandex: {
    card: '[data-zone-name="snippet-card"], [data-auto="search-snippet"], [data-apiary-widget-name="@marketfront/SerpEntity"], article',
    titles: [
      '[data-auto="snippet-title"]',
      '[data-auto="snippet-link"]',
      '[itemprop="name"]',
      'h3',
      'h2',
    ],
    prices: [
      '[data-auto="snippet-price-current"]',
      '[data-auto="price-value"]',
      '[itemprop="price"]',
    ],
  },
};
const NON_PRODUCT_TEXT =
  'script, style, noscript, img, picture, figure, figcaption, svg, canvas, button, [hidden], [aria-hidden="true"], [role="img"], [data-auto="gallery"], [data-widget="tileImage"], .visually-hidden, .sr-only';
const NON_PRICE_TEXT = NON_PRODUCT_TEXT.replace(', [aria-hidden="true"]', '');

function excludedWithin(element: Element, card: Element, selector: string): boolean {
  const excluded = element.closest(selector);
  // A login modal can put aria-hidden on the entire page without hiding or
  // removing product cards. Only exclusions within this card are relevant.
  return !!excluded && card.contains(excluded);
}

function visibleText(element: Element, preserveAriaHidden = false): string {
  const copy = element.cloneNode(true) as Element;
  for (const excluded of copy.querySelectorAll(
    preserveAriaHidden ? NON_PRICE_TEXT : NON_PRODUCT_TEXT,
  ))
    excluded.remove();
  for (const child of copy.querySelectorAll('[style]')) {
    if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(child.getAttribute('style') || ''))
      child.remove();
  }
  return copy.textContent?.replace(/\s+/g, ' ').trim() || '';
}
function titleOf(card: Element, selectors: string[]): string | null {
  for (const selector of selectors) {
    for (const element of card.querySelectorAll(selector)) {
      if (excludedWithin(element, card, NON_PRODUCT_TEXT)) continue;
      const name = cleanProductName(visibleText(element));
      if (name) return name;
    }
  }
  // Image alt, aria-label, title attributes and descriptions are not names.
  return null;
}
function moneyLeaf(parent: Element): string | null {
  for (const element of parent.querySelectorAll('span, b, strong')) {
    if (
      excludedWithin(element, parent, `del, s, strike, ${NON_PRICE_TEXT}`) ||
      element.children.length
    )
      continue;
    const text = element.textContent || '';
    if (!/₽|руб\.?/i.test(text)) continue;
    const amount = parseRubles(text);
    if (amount) return amount;
  }
  return null;
}
function priceOf(card: Element, selectors: string[]): string | null {
  for (const selector of selectors) {
    for (const element of card.querySelectorAll(selector)) {
      if (excludedWithin(element, card, `del, s, strike, ${NON_PRICE_TEXT}`)) continue;
      const content = element.getAttribute('content') || element.getAttribute('data-price');
      const direct = parseRubles(content || visibleText(element, true));
      if (direct) return direct;
      const nested = moneyLeaf(element);
      if (nested) return nested;
    }
  }
  return moneyLeaf(card);
}
function cardProductURLs(card: Element, address: string, site: Marketplace): Set<string> {
  const urls = new Set<string>();
  const anchors = [...card.querySelectorAll('a[href]')];
  if (card.matches('a[href]')) anchors.push(card);
  for (const anchor of anchors) {
    try {
      urls.add(productUrl(new URL(anchor.getAttribute('href')!, address).href, site).url);
    } catch {
      /* Delivery and seller links do not identify products. */
    }
  }
  return urls;
}
function findCard(anchor: Element, address: string, site: Marketplace): Element | null {
  const expected = anchor.closest(SELECTORS[site].card);
  if (expected && cardProductURLs(expected, address, site).size === 1) return expected;
  let current: Element | null = anchor;
  for (let depth = 0; current && depth < 8; depth++, current = current.parentElement) {
    const count = cardProductURLs(current, address, site).size;
    if (count > 1) return null;
    if (
      count === 1 &&
      titleOf(current, SELECTORS[site].titles) &&
      priceOf(current, SELECTORS[site].prices)
    )
      return current;
  }
  return null;
}
/** A title, current price and canonical URL always come from the same card. */
export function listingOffers(
  root: Document,
  address: string,
  site: Marketplace,
  limit = 5,
): Offer[] {
  const offers = new Map<string, Offer>();
  for (const anchor of root.querySelectorAll('a[href]')) {
    let canonical: string;
    try {
      canonical = productUrl(new URL(anchor.getAttribute('href')!, address).href, site).url;
    } catch {
      continue;
    }
    if (offers.has(canonical)) continue;
    const card = findCard(anchor, address, site);
    if (!card) continue;
    const name = titleOf(card, SELECTORS[site].titles);
    const price = priceOf(card, SELECTORS[site].prices);
    if (!name || !price) continue;
    const text = visibleText(card);
    const priceNote = /с\s+(?:ozon\s*карт|картой)/i.test(text)
      ? 'Цена с картой площадки'
      : /кошел[еёь]к|wb\s*кошел/i.test(text)
        ? 'Цена с кошельком WB'
        : 'Цена из выдачи; условия уточняйте в карточке';
    offers.set(canonical, { name, url: canonical, price, priceNote });
    if (offers.size >= limit) break;
  }
  for (const offer of structuredOffers(root, address, site)) {
    if (offers.size >= limit) break;
    if (!offers.has(offer.url)) offers.set(offer.url, offer);
  }
  return [...offers.values()];
}
