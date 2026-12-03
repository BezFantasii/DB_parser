import {
  defaultSourceSettings as defaultBackend,
  type SourceSettings as BackendConfig,
} from '../domain/settings.ts';
import type { Comparison } from '../domain/comparison.ts';
import type { TargetPreference } from '../domain/marketplaces.ts';

/** Older service workers do not include settings in their state response. */
export function popupState(value: any): {
  enabled: boolean;
  job: Comparison | null;
  jobs: Comparison[];
  backend: BackendConfig;
  missingSettings: boolean;
  targetPreference: TargetPreference;
} {
  if (!value || typeof value !== 'object')
    throw new Error(
      'Не получено состояние расширения. Обновите расширение на chrome://extensions и перезагрузите страницы магазинов.',
    );
  const stored = value.backend;
  return {
    enabled: value.enabled !== false,
    job: value.job || null,
    jobs: Array.isArray(value.jobs) ? value.jobs : value.job ? [value.job] : [],
    targetPreference: ['ozon', 'wb', 'yandex', 'all'].includes(value.targetPreference)
      ? value.targetPreference
      : 'auto',
    missingSettings: !stored || typeof stored !== 'object',
    backend: {
      mode: stored?.mode === 'backend' ? 'backend' : 'browser',
      url: typeof stored?.url === 'string' ? stored.url : defaultBackend.url,
      token: typeof stored?.token === 'string' ? stored.token : '',
    },
  };
}
