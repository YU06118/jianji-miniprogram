import type { BillRecord } from '../types';

export const MAX_TAGS = 5;
export const MAX_TAG_LENGTH = 8;

export function normalizeTags(input: unknown): string[] {
  const source = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[,，\s]+/)
      : [];
  const result: string[] = [];
  for (const item of source) {
    if (typeof item !== 'string') continue;
    const tag = item.trim().slice(0, MAX_TAG_LENGTH);
    if (!tag || result.includes(tag)) continue;
    result.push(tag);
    if (result.length >= MAX_TAGS) break;
  }
  return result;
}

export function collectHistoryTags(records: readonly BillRecord[], limit: number = 20): string[] {
  const counts = new Map<string, number>();
  records.forEach((record) => {
    if (record.isDeleted) return;
    normalizeTags(record.tags).forEach((tag) => {
      counts.set(tag, (counts.get(tag) ?? 0) + 1);
    });
  });
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, Math.max(0, limit))
    .map(([tag]) => tag);
}
