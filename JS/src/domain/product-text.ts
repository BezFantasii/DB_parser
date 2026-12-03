/** Product titles and image descriptions are different data, never fallbacks. */
export function cleanProductName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value
    .replace(/[\u200b-\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (text.length < 2 || text.length > 500) return null;
  if (
    /^(?:фото|изображение|картинка|фотография|photo|image|picture)(?:\s*\d+)?(?:\s*[:#–—-]|\s+(?:товара|на|для|of|showing)(?=\s|[:#–—-]|$))/iu.test(
      text,
    )
  )
    return null;
  if (/^(?:на фото|на изображении|изображен[ао]?|показан[ао]?)(?:\s|$)/iu.test(text)) return null;
  if (/^[\d\s.,]+\s*(?:₽|руб\.?)?$/i.test(text)) return null;
  return text;
}

export function combineProductName(brand: unknown, name: unknown): string | null {
  const title = cleanProductName(name);
  if (!title) return null;
  const prefix = cleanProductName(brand);
  if (
    !prefix ||
    /^бренд проверен$/i.test(prefix) ||
    title.toLocaleLowerCase('ru').startsWith(prefix.toLocaleLowerCase('ru'))
  )
    return title;
  return cleanProductName(`${prefix} · ${title}`) || title;
}

export function parseRubles(value: unknown): string | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).replace(/\s/g, ' ').trim();
  const match = text.match(/^(\d[\d ]*(?:[.,]\d{1,2})?)\s*(?:₽|руб\.?)?$/i);
  const price = match?.[1].replace(/ /g, '').replace(',', '.');
  return price && /^\d{1,10}(?:\.\d{1,2})?$/.test(price) && Number(price) > 0 ? price : null;
}
