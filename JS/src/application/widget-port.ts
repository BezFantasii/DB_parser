import type { Comparison } from '../domain/comparison.ts';
import type { Marketplace } from '../domain/marketplaces.ts';

export interface WidgetPort {
  request(type: string, marketplace?: Marketplace): Promise<any>;
  connected(): boolean;
  subscribe(onJob: (job: Comparison, jobs?: Comparison[]) => void, onRefresh: () => void): void;
  dispose(): void;
}
