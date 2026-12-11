export interface Syncable {
  _id: string;
  isDeleted?: boolean;
  updatedAt?: string;
  updatedAtMs?: number;
  sig?: string;
}

export function getUpdatedMs(item: Syncable): number {
  if (typeof item.updatedAtMs === 'number' && Number.isFinite(item.updatedAtMs))
    return item.updatedAtMs;
  if (typeof item.updatedAt === 'string') {
    const parsed = Date.parse(item.updatedAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function jsonText(value: unknown): string {
  const text = JSON.stringify(value);
  return typeof text === 'string' ? text : 'null';
}

// 稳定序列化：键名排序、忽略云端独有的 _openid 与回执指纹 sig，保证两端得到同一份内容指纹
function stableText(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value))
    return '[' + value.map((item: unknown) => stableText(item)).join(',') + ']';
  if (typeof value === 'number') return Number.isFinite(value) ? jsonText(value) : 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return jsonText(value);
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => key !== '_openid' && key !== 'sig' && record[key] !== undefined)
      .sort();
    return '{' + keys.map((key) => jsonText(key) + ':' + stableText(record[key])).join(',') + '}';
  }
  return 'null';
}

// 32 位 FNV-1a：把内容指纹压成 8 字符定长串，probe 回执不再携带整份内容
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

// probe 回执的 sig 与平局裁决都走这里，云函数侧必须与此同源
export function contentSignature(item: Syncable): string {
  return fnv1a(stableText(item));
}

// 全序比较：先比 updatedAtMs，平局比内容指纹；>0 判 a 胜、<0 判 b 胜、0 表示内容一致
export function compareItems(a: Syncable, b: Syncable): number {
  const at = getUpdatedMs(a);
  const bt = getUpdatedMs(b);
  if (at !== bt) return at > bt ? 1 : -1;
  const as = contentSignature(a);
  const bs = contentSignature(b);
  if (as === bs) return 0;
  return as > bs ? 1 : -1;
}

export function isValidDocId(id: unknown): boolean {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && !/\s/.test(id);
}

export function stripOwner<T extends Syncable>(items: T[]): T[] {
  return items.map((item) => {
    const copy: Record<string, unknown> = { ...(item as unknown as Record<string, unknown>) };
    delete copy._openid;
    return copy as unknown as T;
  });
}

export interface MergeResult<T extends Syncable> {
  merged: T[];
  localWins: number;
  remoteWins: number;
}

export function mergeByUpdatedAt<T extends Syncable>(local: T[], remote: T[]): MergeResult<T> {
  const map = new Map<string, T>();
  let localWins = 0;
  let remoteWins = 0;

  remote.forEach((r) => map.set(r._id, r));
  local.forEach((l) => {
    const existing = map.get(l._id);
    if (!existing) {
      map.set(l._id, l);
      localWins += 1;
      return;
    }
    if (compareItems(l, existing) > 0) {
      map.set(l._id, l);
      localWins += 1;
    } else {
      remoteWins += 1;
    }
  });

  return { merged: Array.from(map.values()), localWins, remoteWins };
}

// 只上传本地确实胜出的条目，避免每轮把整表推回云端
// 远端若来自 probe 游标（带 sig），平局直接用同一份内容指纹判等/判胜
export function pendingUploads<T extends Syncable>(local: T[], remote: Syncable[]): T[] {
  const remoteMap = new Map(remote.map((r) => [r._id, r]));
  return local.filter((l) => {
    const r = remoteMap.get(l._id);
    if (!r) return true;
    if (typeof r.sig === 'string' && getUpdatedMs(l) === getUpdatedMs(r))
      return contentSignature(l) > r.sig;
    return compareItems(l, r) > 0;
  });
}
