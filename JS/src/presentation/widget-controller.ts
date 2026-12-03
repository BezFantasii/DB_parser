import { searchContext, type Comparison } from '../domain/comparison.ts';
import { node, renderComparisons, widgetCSS } from './comparison-view.ts';
import type { Marketplace } from '../domain/marketplaces.ts';
import type { WidgetPort } from '../application/widget-port.ts';

export function startWidget(port: WidgetPort): () => void {
  let lastURL = '',
    pending = false,
    closedFor = '',
    collapsed = false,
    current: Comparison[] = [];
  let disposed = false;
  let lastSync = 0;
  let host: HTMLElement | null = null,
    body: HTMLElement | null = null;
  const rpc = (type: string) => port.request(type);
  function removeWidget() {
    host?.remove();
    host = null;
    body = null;
  }
  function show(jobs: Comparison[], enabled: boolean) {
    if (disposed) return;
    if (
      !jobs[0] ||
      (current[0] && (current[0].query !== jobs[0].query || current[0].source !== jobs[0].source))
    )
      closedFor = '';
    current = jobs;
    const job = jobs[0];
    if (!job || !enabled || closedFor === `${job.source}:${job.query}`) {
      removeWidget();
      return;
    }
    if (!host) {
      host = node('div');
      host.id = 'marketplace-comparison-widget';
      const shadow = host.attachShadow({ mode: 'open' }),
        style = node('style', widgetCSS);
      const panel = node('section', '', 'panel');
      panel.setAttribute('aria-label', 'Сравнение маркетплейсов');
      const header = node('header');
      const dot = node('span', '', 'dot');
      const collapse = node('button', '−', 'icon');
      collapse.title = 'Свернуть / развернуть';
      collapse.setAttribute('aria-label', collapse.title);
      collapse.setAttribute('aria-expanded', String(!collapsed));
      const close = node('button', '×', 'icon');
      close.title = 'Скрыть до следующего поиска';
      close.setAttribute('aria-label', close.title);
      header.append(dot, node('strong', 'Сравнить цены'), collapse, close);
      body = node('div', '', 'body');
      collapse.onclick = () => {
        collapsed = !collapsed;
        body!.hidden = collapsed;
        collapse.textContent = collapsed ? '+' : '−';
        collapse.setAttribute('aria-expanded', String(!collapsed));
      };
      close.onclick = () => {
        closedFor = current[0] ? `${current[0].source}:${current[0].query}` : '';
        removeWidget();
      };
      panel.append(header, body);
      shadow.append(style, panel);
      document.documentElement.append(host);
    }
    body!.hidden = collapsed;
    renderComparisons(body!, jobs, enabled, (site) => void retry(site));
  }
  async function retry(site: Marketplace) {
    // Content scripts cannot choose another tab or send administrative commands.
    lastURL = '';
    await port.request('retry-current', site);
    await sync(true);
  }
  async function sync(force = false) {
    if (
      disposed ||
      pending ||
      (!force && location.href === lastURL && Date.now() - lastSync < 10000)
    )
      return;
    pending = true;
    lastSync = Date.now();
    const url = location.href;
    try {
      const state = await rpc('sync');
      lastURL = url;
      if (!disposed) show(state.jobs || (state.job ? [state.job] : []), state.enabled);
    } catch (error) {
      console.warn('[Сравнить цены]', String(error));
      removeWidget();
    } finally {
      pending = false;
    }
  }
  port.subscribe(
    (job, jobs) => {
      const context = searchContext(location.href);
      if (context && context.query === job.query && context.site === job.source)
        show(jobs || [job], true);
    },
    () => {
      lastURL = '';
      void sync(true);
    },
  );
  void sync();
  // Both sites change the query through SPA navigation, without document reload.
  const timer = setInterval(() => {
    if (!port.connected()) {
      clearInterval(timer);
      removeWidget();
      return;
    }
    void sync();
  }, 1000);
  const pageShown = () => {
    lastURL = '';
    void sync(true);
  };
  window.addEventListener('pageshow', pageShown);
  return () => {
    disposed = true;
    clearInterval(timer);
    window.removeEventListener('pageshow', pageShown);
    port.dispose();
    removeWidget();
  };
}
