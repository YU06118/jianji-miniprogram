
export interface Syncable {
  _id: string;
  isDeleted?: boolean;
  updatedAt?: string;
  updatedAtMs?: number;
}

export function getUpdatedMs(item: Syncable): number {
  if (typeof item.updatedAtMs === 'number' && Number.isFinite(item.updatedAtMs)) return item.updatedAtMs;
  if (typeof item.updatedAt === 'string') {
    const parsed = Date.parse(item.updatedAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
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
    const lt = getUpdatedMs(l);
    const rt = getUpdatedMs(existing);
    if (lt >= rt) {
      map.set(l._id, l);
      localWins += 1;
    } else {
      remoteWins += 1;
    }
  });

  return { merged: Array.from(map.values()), localWins, remoteWins };
}

export function pendingUploads<T extends Syncable>(local: T[], remote: T[]): T[] {
  const remoteMap = new Map(remote.map((r) => [r._id, r]));
  return local.filter((l) => {
    const r = remoteMap.get(l._id);
    return !r || getUpdatedMs(l) >= getUpdatedMs(r);
  });
}
