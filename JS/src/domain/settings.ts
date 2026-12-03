export type SourceSettings = { mode: 'browser' | 'backend'; url: string; token: string };
export const defaultSourceSettings: SourceSettings = {
  mode: 'browser',
  url: 'http://127.0.0.1:8000',
  token: '',
};

export function serverOrigin(address: string): string {
  const url = new URL(address);
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/')
    throw new Error('Укажите адрес сервера без пути, логина и параметров');
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  )
    throw new Error('Для удалённого backend нужен HTTPS');
  return url.origin;
}
