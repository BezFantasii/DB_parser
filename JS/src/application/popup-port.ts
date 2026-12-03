import type { Comparison } from '../domain/comparison.ts';
import type { SourceSettings } from '../domain/settings.ts';

export interface PopupPort {
  request(type: string, args?: Record<string, unknown>): Promise<any>;
  activeTabId(): Promise<number | undefined>;
  allowServer(settings: SourceSettings): Promise<void>;
  checkServer(settings: SourceSettings): Promise<string>;
  subscribe(listener: (job: Comparison) => void): void;
  download(report: unknown): void;
}
