import {
  compareItems,
  contentSignature,
  getUpdatedMs,
  isValidDocId,
  mergeByUpdatedAt,
  pendingUploads,
  stripOwner,
} from '../sync-merge.service';
import type { Syncable } from '../sync-merge.service';

interface Item extends Syncable {
  _id: string;
  note: string;
  updatedAtMs?: number;
  isDeleted?: boolean;
}

function winnerOf(a: Item, b: Item): Item {
  return contentSignature(a) > contentSignature(b) ? a : b;
}

function loserOf(a: Item, b: Item): Item {
  return contentSignature(a) > contentSignature(b) ? b : a;
}

// probe 游标的瘦条目形态：只有 _id / updatedAtMs / sig
function cursorOf(item: Item): Syncable {
  return {
    _id: item._id,
    updatedAt: '',
    updatedAtMs: getUpdatedMs(item),
    sig: contentSignature(item),
  };
}

describe('getUpdatedMs', () => {
  it('优先用 updatedAtMs', () => {
    expect(
      getUpdatedMs({ _id: 'a', updatedAtMs: 100, updatedAt: '2020-01-01T00:00:00.000Z' })
    ).toBe(100);
  });

  it('回退解析 ISO 字符串', () => {
    expect(getUpdatedMs({ _id: 'a', updatedAt: '2026-01-01T00:00:00.000Z' })).toBe(
      Date.parse('2026-01-01T00:00:00.000Z')
    );
  });

  it('无时间字段返回 0', () => {
    expect(getUpdatedMs({ _id: 'a' })).toBe(0);
  });
});

describe('contentSignature — 定长内容指纹', () => {
  it('输出 8 位十六进制', () => {
    const item: Item = { _id: 'a', note: 'x' };
    expect(contentSignature(item)).toMatch(/^[0-9a-f]{8}$/);
  });

  it('别名无关：键顺序、_openid、sig 都不影响指纹', () => {
    const base: Item = { _id: 'a', note: 'same', updatedAtMs: 500 };
    const reordered = { updatedAtMs: 500, note: 'same', _id: 'a' } as Item;
    const owned = { _id: 'a', note: 'same', updatedAtMs: 500, _openid: 'o1' } as Item;
    const selfSig = { _id: 'a', note: 'same', updatedAtMs: 500, sig: 'deadbeef' } as Item;
    expect(contentSignature(reordered)).toBe(contentSignature(base));
    expect(contentSignature(owned)).toBe(contentSignature(base));
    expect(contentSignature(selfSig)).toBe(contentSignature(base));
  });

  it('内容不同则指纹不同', () => {
    const one: Item = { _id: 'a', note: 'one' };
    const two: Item = { _id: 'a', note: 'two' };
    expect(contentSignature(one)).not.toBe(contentSignature(two));
  });
});

describe('compareItems — 全序裁决', () => {
  it('updatedAtMs 大的胜出，与入参顺序无关', () => {
    const older: Item = { _id: 'a', note: 'same', updatedAtMs: 100 };
    const newer: Item = { _id: 'a', note: 'same', updatedAtMs: 200 };
    expect(compareItems(newer, older)).toBeGreaterThan(0);
    expect(compareItems(older, newer)).toBeLessThan(0);
  });

  it('时间戳相同时由内容指纹裁决，且反对称', () => {
    const a: Item = { _id: 'a', note: 'alpha', updatedAtMs: 200 };
    const b: Item = { _id: 'a', note: 'beta', updatedAtMs: 200 };
    expect(compareItems(a, b)).toBe(-compareItems(b, a));
    expect(compareItems(winnerOf(a, b), loserOf(a, b))).toBeGreaterThan(0);
    expect(compareItems(loserOf(a, b), winnerOf(a, b))).toBeLessThan(0);
  });

  it('内容一致返回 0，_openid/sig/键序差异不算内容差异', () => {
    const local: Item = { _id: 'a', note: 'same', updatedAtMs: 200 };
    const remote = {
      _id: 'a',
      note: 'same',
      updatedAtMs: 200,
      _openid: 'o1',
      sig: contentSignature(local),
    } as Item;
    expect(compareItems(local, remote)).toBe(0);
  });
});

describe('isValidDocId', () => {
  it('接受正常 _id', () => {
    expect(isValidDocId('acc-mwvg2u9-0-qtmy')).toBe(true);
  });

  it('拒绝空串/非字符串/含空白/超长，覆盖 migration 补空 _id 的场景', () => {
    expect(isValidDocId('')).toBe(false);
    expect(isValidDocId(undefined)).toBe(false);
    expect(isValidDocId(null)).toBe(false);
    expect(isValidDocId(42)).toBe(false);
    expect(isValidDocId('a b')).toBe(false);
    expect(isValidDocId('x'.repeat(129))).toBe(false);
  });
});

describe('stripOwner', () => {
  it('剔除 _openid，避免云端归属写回本地 storage（P2-19）', () => {
    const items = [{ _id: 'a', note: 'x', _openid: 'o1' } as Item];
    const stripped = stripOwner(items);
    expect(stripped[0]).not.toHaveProperty('_openid');
    expect(stripped[0].note).toBe('x');
  });
});

describe('mergeByUpdatedAt', () => {
  it('远端更新时取远端', () => {
    const local: Item[] = [{ _id: 'a', note: 'local', updatedAtMs: 100 }];
    const remote: Item[] = [{ _id: 'a', note: 'remote', updatedAtMs: 200 }];
    const result = mergeByUpdatedAt(local, remote);
    expect(result.merged).toHaveLength(1);
    expect(result.merged[0].note).toBe('remote');
    expect(result.remoteWins).toBe(1);
  });

  it('本地更新时取本地', () => {
    const local: Item[] = [{ _id: 'a', note: 'local', updatedAtMs: 300 }];
    const remote: Item[] = [{ _id: 'a', note: 'remote', updatedAtMs: 200 }];
    const result = mergeByUpdatedAt(local, remote);
    expect(result.merged[0].note).toBe('local');
    expect(result.localWins).toBe(1);
  });

  it('时间相等内容不同：两端判出的赢家一致（P1-12 收敛）', () => {
    const a: Item = { _id: 'a', note: 'alpha', updatedAtMs: 200 };
    const b: Item = { _id: 'a', note: 'beta', updatedAtMs: 200 };
    const asClient = mergeByUpdatedAt([a], [b]).merged[0];
    const asServer = mergeByUpdatedAt([b], [a]).merged[0];
    expect(asClient).toEqual(asServer);
    expect(asClient.note).toBe(winnerOf(a, b).note);
  });

  it('时间与内容都相等：无论哪端合入都得到同一份数据', () => {
    const local: Item[] = [{ _id: 'a', note: 'same', updatedAtMs: 200 }];
    const remote: Item[] = [{ _id: 'a', note: 'same', updatedAtMs: 200 }];
    expect(mergeByUpdatedAt(local, remote).merged).toEqual(mergeByUpdatedAt(remote, local).merged);
  });

  it('较新的墓碑胜出，防止已删记录复活', () => {
    const local: Item[] = [{ _id: 'a', note: 'deleted', updatedAtMs: 500, isDeleted: true }];
    const remote: Item[] = [{ _id: 'a', note: 'active', updatedAtMs: 100 }];
    const result = mergeByUpdatedAt(local, remote);
    expect(result.merged).toHaveLength(1);
    expect(result.merged[0].isDeleted).toBe(true);
  });

  it('较旧的墓碑败给较新的远端活跃记录', () => {
    const local: Item[] = [{ _id: 'a', note: 'old-deleted', updatedAtMs: 100, isDeleted: true }];
    const remote: Item[] = [{ _id: 'a', note: 'new-active', updatedAtMs: 900 }];
    expect(mergeByUpdatedAt(local, remote).merged[0].isDeleted).toBeUndefined();
  });

  it('合并不产生重复 _id', () => {
    const local: Item[] = [
      { _id: 'a', note: 'l1', updatedAtMs: 100 },
      { _id: 'b', note: 'l2', updatedAtMs: 200 },
    ];
    const remote: Item[] = [
      { _id: 'a', note: 'r1', updatedAtMs: 50 },
      { _id: 'c', note: 'r2', updatedAtMs: 300 },
    ];
    const result = mergeByUpdatedAt(local, remote);
    expect(result.merged).toHaveLength(3);
    expect(new Set(result.merged.map((i) => i._id)).size).toBe(3);
  });
});

describe('pendingUploads', () => {
  it('本地时间更新才上传，较旧的本地条目不重提', () => {
    const local: Item[] = [{ _id: 'a', note: 'v2', updatedAtMs: 600 }];
    const remote: Item[] = [{ _id: 'a', note: 'v1', updatedAtMs: 500 }];
    expect(pendingUploads(local, remote)).toHaveLength(1);

    const stale: Item[] = [{ _id: 'a', note: 'v1', updatedAtMs: 400 }];
    expect(pendingUploads(stale, remote)).toHaveLength(0);
  });

  it('平局内容不同：只有指纹更大的一侧上传（P1-12）', () => {
    const a: Item = { _id: 'a', note: 'alpha', updatedAtMs: 500 };
    const b: Item = { _id: 'a', note: 'beta', updatedAtMs: 500 };
    const winner = winnerOf(a, b);
    const loser = loserOf(a, b);

    expect(pendingUploads([winner], [loser])).toHaveLength(1);
    expect(pendingUploads([winner], [loser])[0].note).toBe(winner.note);
    expect(pendingUploads([loser], [winner])).toHaveLength(0);
  });

  it('probe 游标带 sig：时间戳相同且内容一致时不上传', () => {
    const local: Item[] = [{ _id: 'a', note: 'same', updatedAtMs: 500 }];
    expect(pendingUploads(local, [cursorOf(local[0])])).toHaveLength(0);
  });

  it('probe 游标带 sig：平局时仍只有指纹更大的一侧上传，且与 compareItems 结论一致', () => {
    const a: Item = { _id: 'a', note: 'alpha', updatedAtMs: 500 };
    const b: Item = { _id: 'a', note: 'beta', updatedAtMs: 500 };
    const winner = winnerOf(a, b);
    const loser = loserOf(a, b);

    expect(pendingUploads([winner], [cursorOf(loser)])).toHaveLength(1);
    expect(pendingUploads([loser], [cursorOf(winner)])).toHaveLength(0);
    expect(compareItems(winner, loser)).toBeGreaterThan(0);
    expect(compareItems(loser, winner)).toBeLessThan(0);
  });

  it('内容完全一致时不上传，避免每轮全量回写', () => {
    const local: Item[] = [{ _id: 'a', note: 'same', updatedAtMs: 500 }];
    const remote: Item[] = [{ _id: 'a', note: 'same', updatedAtMs: 500 }];
    expect(pendingUploads(local, remote)).toHaveLength(0);
  });

  it('只上传本地新增或更新的记录（含墓碑）', () => {
    const local: Item[] = [
      { _id: 'a', note: 'newer', updatedAtMs: 200 },
      { _id: 'b', note: 'older', updatedAtMs: 50 },
      { _id: 'c', note: 'only-local', updatedAtMs: 100 },
      { _id: 'd', note: 'deleted', updatedAtMs: 300, isDeleted: true },
    ];
    const remote: Item[] = [
      { _id: 'a', note: 'old', updatedAtMs: 100 },
      { _id: 'b', note: 'new', updatedAtMs: 150 },
    ];
    const pending = pendingUploads(local, remote);
    expect(pending.map((i) => i._id)).toEqual(['a', 'c', 'd']);
  });
});
