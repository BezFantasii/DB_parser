import { siteName, type Comparison } from '../domain/comparison.ts';

export const widgetCSS = `
:host {all:initial;color-scheme:light;position:fixed;top:18px;right:18px;z-index:2147483647;display:block;width:342px;max-width:calc(100vw - 24px);font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;color:#1e293b}
*{box-sizing:border-box} .panel{background:#fff;border:1px solid #e2e8f0;border-radius:18px;box-shadow:0 8px 40px #0f172a26;overflow:hidden}
header{display:flex;align-items:center;gap:8px;padding:13px 15px;background:#f8fafc} header strong{flex:1;font-size:14px} .dot{width:9px;height:9px;border-radius:50%;background:#6366f1}
button{font:inherit;cursor:pointer;border:0;border-radius:9px;background:#eef2ff;color:#4338ca;padding:7px 10px} button:hover{background:#e0e7ff} button:focus-visible,a:focus-visible{outline:2px solid #6366f1;outline-offset:2px} .icon{background:transparent;padding:3px 6px;color:#64748b}
.body{padding:14px 15px;max-height:440px;overflow:auto} p{margin:0 0 10px} .muted,small{color:#64748b;font-size:12px} .query{font-weight:600;overflow-wrap:anywhere} .status{padding:10px;background:#f1f5f9;border-radius:10px} .error{background:#fff7ed;color:#9a3412}
.offer{display:block;text-decoration:none;color:#1e293b;border:1px solid #e2e8f0;border-radius:11px;padding:10px;margin:9px 0} .offer:hover{border-color:#818cf8;background:#fafaff} .name{display:block;max-height:42px;overflow:hidden} .price{display:block;color:#4338ca;font-size:18px;margin-top:4px;font-weight:700} small{display:block;margin-top:3px} .actions{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:12px} a{color:#4338ca} .foot{margin:12px 0 0;font-size:11px;color:#64748b}
@media(max-width:420px){:host{top:10px;right:10px}}
.marketplace-results + .marketplace-results{border-top:1px solid #e2e8f0;margin-top:16px;padding-top:14px}.marketplace-results > .muted:first-child{font-weight:600;color:#334155}
.marketplace-tabs{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:14px}.marketplace-tabs button{flex:1;min-width:100px;padding:10px 12px;border:2px solid #6366f1;background:#eef2ff;color:#3730a3;font-weight:650;box-shadow:0 2px 5px #4338ca15}.marketplace-tabs button:hover{background:#e0e7ff;border-color:#4338ca}.marketplace-tabs button[aria-selected="true"]{background:#4f46e5;border-color:#4f46e5;color:white;box-shadow:0 3px 9px #4338ca40}
`;
export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = '',
  className = '',
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  element.className = className;
  return element;
}
export function renderComparison(
  container: HTMLElement,
  job: Comparison | null,
  enabled: boolean,
  retry: () => void,
  showQuery = true,
) {
  container.replaceChildren();
  if (!enabled) {
    container.append(
      node('p', 'Автопоиск выключен. Включите переключатель, чтобы сравнивать выдачу.', 'status'),
    );
    return;
  }
  if (!job) {
    container.append(
      node(
        'p',
        'Найдите товар на Ozon, WB или Яндекс Маркете. Выберите целевую площадку в настройках popup.',
        'status',
      ),
    );
    return;
  }
  container.append(node('p', `${siteName(job.source)} → ${siteName(job.target)}`, 'muted'));
  if (showQuery) container.append(node('p', job.query, 'query'));
  if (job.status === 'loading')
    container.append(
      node(
        'p',
        job.mode === 'backend'
          ? job.phase || 'Отправляем поиск на backend…'
          : `Ищем на ${siteName(job.target)}… Загружаем обычную страницу в служебной вкладке и читаем карточки.`,
        'status',
      ),
    );
  else if (job.status === 'error')
    container.append(node('p', `Нет доступа к ${siteName(job.target)}.`, 'status error'));
  else {
    if (job.storageError) container.append(node('p', job.storageError, 'status error'));
    container.append(
      node(
        'p',
        `Найдено: ${job.items.length} · ${new Date(job.updatedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`,
        'muted',
      ),
    );
    for (const item of job.items) {
      const link = node('a', '', 'offer');
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.append(
        node('span', item.name, 'name'),
        node(
          'span',
          `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(Number(item.price))} ₽`,
          'price',
        ),
        node('small', item.priceNote),
      );
      container.append(link);
    }
  }
  const actions = node('div', '', 'actions');
  const search = node('a', 'Открыть поиск ↗');
  search.href = job.searchUrl;
  search.target = '_blank';
  search.rel = 'noopener noreferrer';
  actions.append(search);
  if (job.status !== 'loading') {
    const button = node('button', 'Повторить');
    button.onclick = retry;
    actions.append(button);
  }
  container.append(
    actions,
    node(
      'p',
      `${job.mode === 'backend' ? 'Получено через backend. ' : ''}Это результаты одинакового запроса. Модель, доставка и условия цены могут отличаться.`,
      'foot',
    ),
  );
}

const selections = new WeakMap<HTMLElement, { query: string; selected?: Comparison['target'] }>();
/** Marketplace buttons reveal exactly one result without combining offers. */
export function renderComparisons(
  container: HTMLElement,
  jobs: Comparison[],
  enabled: boolean,
  retry: (site: Comparison['target']) => void,
) {
  if (!enabled || !jobs.length) {
    renderComparison(container, jobs[0] || null, enabled, () => {
      if (jobs[0]) retry(jobs[0].target);
    });
    return;
  }
  const key = `${jobs[0].source}:${jobs[0].query}`;
  let selection = selections.get(container);
  if (!selection || selection.query !== key) {
    selection = { query: key };
    selections.set(container, selection);
  }
  if (!jobs.some((job) => job.target === selection.selected)) selection.selected = undefined;
  container.replaceChildren();
  const tabs = node('div', '', 'marketplace-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Площадка для просмотра');
  for (const job of jobs) {
    const button = node('button', siteName(job.target));
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-selected', String(selection.selected === job.target));
    button.onclick = () => {
      selection!.selected = job.target;
      renderComparisons(container, jobs, enabled, retry);
      if (job.status === 'error') retry(job.target);
    };
    tabs.append(button);
  }
  container.append(tabs, node('p', jobs[0].query, 'query'));
  container.append(
    node(
      'p',
      jobs
        .map(
          (job) =>
            `${siteName(job.target)}: ${job.status === 'loading' ? 'поиск…' : job.status === 'error' ? 'ошибка' : job.items.length}`,
        )
        .join(' · '),
      'muted',
    ),
  );
  for (const job of jobs) {
    if (selection.selected !== job.target) continue;
    const section = node('section', '', 'marketplace-results');
    section.dataset.marketplace = job.target;
    section.setAttribute('role', 'tabpanel');
    section.setAttribute('aria-label', siteName(job.target));
    renderComparison(section, job, enabled, () => retry(job.target), false);
    container.append(section);
  }
  if (!selection.selected)
    container.append(
      node('p', 'Нажмите кнопку площадки сверху, чтобы показать её товары.', 'status'),
    );
}
