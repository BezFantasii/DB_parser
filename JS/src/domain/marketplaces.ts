/** Browser marketplaces are independent of the legacy two-site SQL collector. */
export const MARKETPLACES = ['ozon', 'wb', 'yandex'] as const;
export type Marketplace = (typeof MARKETPLACES)[number];
export type TargetPreference = Marketplace | 'auto' | 'all';

export const MARKETPLACE_INFO: Record<
  Marketplace,
  { name: string; hosts: string[]; searchPath: string; queryKey: string }
> = {
  ozon: {
    name: 'Ozon',
    hosts: ['www.ozon.ru', 'ozon.ru'],
    searchPath: '/search/',
    queryKey: 'text',
  },
  wb: {
    name: 'Wildberries',
    hosts: ['www.wildberries.ru', 'wildberries.ru'],
    searchPath: '/catalog/0/search.aspx',
    queryKey: 'search',
  },
  yandex: {
    name: 'Яндекс Маркет',
    hosts: ['market.yandex.ru'],
    searchPath: '/search',
    queryKey: 'text',
  },
};

export function marketplaceFor(address: string): Marketplace {
  const url = new URL(address);
  const site = MARKETPLACES.find((key) => MARKETPLACE_INFO[key].hosts.includes(url.hostname));
  if (!site || url.protocol !== 'https:' || url.username || url.password || url.port) {
    throw new Error('Нужен HTTPS-адрес Ozon, WB или Яндекс Маркета');
  }
  return site;
}

export function sitePatterns(site: Marketplace): string[] {
  return MARKETPLACE_INFO[site].hosts.map((host) => `https://${host}/*`);
}

export function searchURL(query: string, site: Marketplace): string {
  const info = MARKETPLACE_INFO[site];
  const url = new URL(info.searchPath, `https://${info.hosts[0]}`);
  url.searchParams.set(info.queryKey, query.trim());
  return url.href;
}

export function productUrl(address: string, site: Marketplace): { url: string; id: string } {
  const url = new URL(address);
  if (marketplaceFor(address) !== site) throw new Error('Карточка другой площадки');
  const patterns: Record<Marketplace, RegExp> = {
    ozon: /^\/product\/(?:[^/]*-)?(\d+)\/?$/,
    wb: /^\/catalog\/(\d+)\/detail\.aspx\/?$/,
    yandex: /^\/(?:product--[^/]+|product|card\/[^/]+)\/(\d+)\/?$/,
  };
  const match = url.pathname.match(patterns[site]);
  if (!match) throw new Error('Нужна ссылка на карточку товара');
  url.hostname = MARKETPLACE_INFO[site].hosts[0];
  url.search = '';
  url.hash = '';
  return { url: url.href, id: match[1] };
}

export function resolveTarget(source: Marketplace, preference: TargetPreference): Marketplace {
  if (preference !== 'auto' && preference !== 'all') return preference;
  return source === 'ozon' ? 'wb' : 'ozon';
}

export function resolveTargets(source: Marketplace, preference: TargetPreference): Marketplace[] {
  return preference === 'all'
    ? MARKETPLACES.filter((site) => site !== source)
    : [resolveTarget(source, preference)];
}
