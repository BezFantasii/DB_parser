import type { ComparisonRepository, Preferences, Snapshot } from '../../application/ports.ts';
import { defaultSourceSettings, type SourceSettings } from '../../domain/settings.ts';
import { MARKETPLACES, type TargetPreference } from '../../domain/marketplaces.ts';
import type { Comparison } from '../../domain/comparison.ts';
import { BUILD_ID } from '../browser/build-id.ts';

export class ChromeComparisonRepository implements ComparisonRepository {
  async load(): Promise<Snapshot> {
    const [session, local] = await Promise.all([
      chrome.storage.session.get(['comparisons', 'comparisonBuildId']),
      chrome.storage.local.get([
        'comparisonEnabled',
        'comparisonBackend',
        'comparisonTarget',
        'comparisonMultiTargetVersion',
      ]),
    ]);
    const source = (local.comparisonBackend || { ...defaultSourceSettings }) as SourceSettings;
    // Enable the new default once for existing browser installations as well.
    const migrated = source.mode !== 'backend' && local.comparisonMultiTargetVersion !== 1;
    const target = migrated ? 'all' : local.comparisonTarget;
    if (migrated)
      await chrome.storage.local.set({ comparisonTarget: 'all', comparisonMultiTargetVersion: 1 });
    return {
      jobs: Object.fromEntries(
        Object.entries((session.comparisons || {}) as Record<string, Comparison>).filter(
          ([, job]) => job.mode === 'backend' || session.comparisonBuildId === BUILD_ID,
        ),
      ),
      preferences: {
        enabled: local.comparisonEnabled !== false,
        source,
        target:
          typeof target === 'string' && [...MARKETPLACES, 'auto', 'all'].includes(target)
            ? (target as TargetPreference)
            : source.mode === 'backend'
              ? 'auto'
              : 'all',
      },
    };
  }
  async saveJobs(jobs: Record<string, Comparison>) {
    await chrome.storage.session.set({ comparisons: jobs, comparisonBuildId: BUILD_ID });
  }
  async savePreferences(preferences: Preferences) {
    await chrome.storage.local.set({
      comparisonEnabled: preferences.enabled,
      comparisonBackend: preferences.source,
      comparisonTarget: preferences.target,
      comparisonMultiTargetVersion: 1,
    });
  }
}
