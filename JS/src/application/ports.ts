import type { Comparison, Offer } from '../domain/comparison.ts';
import type { SourceSettings } from '../domain/settings.ts';
import type { TargetPreference } from '../domain/marketplaces.ts';

export type Preferences = { enabled: boolean; source: SourceSettings; target: TargetPreference };
export type Snapshot = { jobs: Record<string, Comparison>; preferences: Preferences };

export interface ComparisonRepository {
  load(): Promise<Snapshot>;
  saveJobs(jobs: Record<string, Comparison>): Promise<void>;
  savePreferences(preferences: Preferences): Promise<void>;
}

export interface ComparisonPorts {
  repository: ComparisonRepository;
  search(
    job: Comparison,
    settings: SourceSettings,
    signal: AbortSignal,
    progress: (id: string, phase: string) => Promise<void>,
  ): Promise<Offer[]>;
  notify(job: Comparison, jobs: Comparison[]): Promise<void>;
  saveResults(job: Comparison): Promise<void>;
  refreshPages(): Promise<void>;
  createDeadline(id: string, when: number): Promise<void>;
  clearDeadline(id: string): Promise<void>;
  reportError(error: unknown): void;
}
