import type { BillRecord } from '../../types';
import { collectHistoryTags, MAX_TAG_LENGTH, MAX_TAGS, normalizeTags } from '../tags';

function makeRecord(id: string, tags?: string[], isDeleted = false): BillRecord {
  return {
    _id: id,
    accountId: 'a1',
    type: 'expense',
    amountInCents: 100,
    note: '',
    date: '2026-01-01',
    images: [],
    tags,
    isDeleted,
    createdAt: '',
    updatedAt: '',
    createdAtMs: 0,
    updatedAtMs: 0,
  };
}

describe('normalizeTags', () => {
  it('去空白、去空项、去重并限制个数与长度', () => {
    expect(normalizeTags([' 吃饭 ', '', '吃饭', '超长标签一二三四五', 'a', 'b', 'c'])).toEqual([
      '吃饭',
      '超长标签一二三四',
      'a',
      'b',
      'c',
    ]);
    expect(normalizeTags('a, b  c，a').length).toBeLessThanOrEqual(MAX_TAGS);
    expect(normalizeTags('一二三四五六七八九十')[0].length).toBe(MAX_TAG_LENGTH);
    expect(normalizeTags(null)).toEqual([]);
    expect(normalizeTags(123)).toEqual([]);
  });

  it('collectHistoryTags 忽略墓碑并按出现次数排序', () => {
    const tags = collectHistoryTags([
      makeRecord('r1', ['聚餐', '报销']),
      makeRecord('r2', ['聚餐']),
      makeRecord('r3', ['健身'], true),
    ]);
    expect(tags[0]).toBe('聚餐');
    expect(tags).not.toContain('健身');
    expect(collectHistoryTags([makeRecord('r1', ['a'])], 0)).toEqual([]);
  });
});
