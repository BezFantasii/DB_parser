import type { Comparison } from '../../domain/comparison.ts';
import { db } from './sqlite-client.ts';

export async function saveComparison(job: Comparison): Promise<void> {
  await db('saveComparison', job);
  await chrome.runtime.sendMessage({ target: 'ui', type: 'changed' }).catch(() => undefined);
}
