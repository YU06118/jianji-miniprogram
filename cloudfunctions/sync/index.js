
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const COLLECTIONS = ['accounts', 'records', 'budgets'];
const BATCH = 20;

function updatedMs(item) {
  if (typeof item.updatedAtMs === 'number' && Number.isFinite(item.updatedAtMs)) return item.updatedAtMs;
  if (typeof item.updatedAt === 'string') {
    const parsed = Date.parse(item.updatedAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function mergeCollection(remote, incoming) {
  const map = new Map();
  remote.forEach((r) => map.set(r._id, r));
  incoming.forEach((item) => {
    const existing = map.get(item._id);
    if (!existing || updatedMs(item) >= updatedMs(existing)) {
      map.set(item._id, item);
    }
  });
  return Array.from(map.values());
}

async function fetchAll(collection, openid, fields) {
  const MAX = 1000;
  let skip = 0;
  const all = [];
  for (;;) {
    let query = db.collection(collection).where({ _openid: openid }).skip(skip).limit(MAX);
    if (fields) query = query.field(fields);
    const res = await query.get();
    all.push(...res.data);
    if (res.data.length < MAX) break;
    skip += MAX;
  }
  return all;
}

async function upsertAll(collection, openid, items) {
  const col = db.collection(collection);
  for (let i = 0; i < items.length; i += BATCH) {
    const batch = items.slice(i, i + BATCH);
    await Promise.all(
      batch.map((item) => {
        const doc = { ...item, _openid: openid };
        const id = doc._id;
        delete doc._id;
        return col.doc(id).set({ data: doc });
      }),
    );
  }
  return items.length;
}

async function probe(openid) {
  const cursor = {};
  for (const name of COLLECTIONS) {
    const docs = await fetchAll(name, openid, { _id: true, updatedAt: true, updatedAtMs: true });
    cursor[name] = docs.map((d) => ({
      _id: d._id,
      updatedAt: d.updatedAt || '',
      updatedAtMs: d.updatedAtMs || 0,
    }));
  }
  return { success: true, cursor };
}

async function sync(openid, incomingPayload) {
  const result = {};
  for (const name of COLLECTIONS) {
    const incoming = Array.isArray(incomingPayload[name]) ? incomingPayload[name] : [];
    const remote = await fetchAll(name, openid);
    const merged = mergeCollection(remote, incoming);
    await upsertAll(name, openid, merged);
    result[name] = merged;
  }
  return { success: true, payload: result };
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) return { success: false, error: 'unauthorized' };
  try {
    if (event.action === 'probe') return await probe(OPENID);
    if (event.action === 'sync') return await sync(OPENID, event.payload || {});
    return { success: false, error: 'unknown action' };
  } catch (error) {
    return { success: false, error: error.message || String(error) };
  }
};
