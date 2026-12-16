
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();

const COLLECTIONS = ['accounts', 'records', 'budgets', 'recurring'];
const BATCH = 20;
const PAGE = 1000;

function getUpdatedMs(item) {
  if (typeof item.updatedAtMs === 'number' && Number.isFinite(item.updatedAtMs)) return item.updatedAtMs;
  if (typeof item.updatedAt === 'string') {
    const parsed = Date.parse(item.updatedAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function jsonText(value) {
  const text = JSON.stringify(value);
  return typeof text === 'string' ? text : 'null';
}

// 稳定序列化：键名排序、忽略云端独有的 _openid 与回执指纹 sig，保证两端得到同一份内容指纹
function stableText(value) {
  if (value === null || value === undefined) return 'null';
  if (Array.isArray(value)) return '[' + value.map((item) => stableText(item)).join(',') + ']';
  if (typeof value === 'number') return Number.isFinite(value) ? jsonText(value) : 'null';
  if (typeof value === 'string' || typeof value === 'boolean') return jsonText(value);
  if (typeof value === 'object') {
    const record = value;
    const keys = Object.keys(record)
      .filter((key) => key !== '_openid' && key !== 'sig' && record[key] !== undefined)
      .sort();
    return '{' + keys.map((key) => jsonText(key) + ':' + stableText(record[key])).join(',') + '}';
  }
  return 'null';
}

// 32 位 FNV-1a：把内容指纹压成 8 字符定长串，probe 回执不再携带整份内容
function fnv1a(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

// probe 回执的 sig 与平局裁决都走这里，小程序侧必须与此同源
function contentSignature(item) {
  return fnv1a(stableText(item));
}

// 全序比较：先比 updatedAtMs，平局比内容指纹；>0 判 a 胜、<0 判 b 胜、0 表示内容一致
function compareItems(a, b) {
  const at = getUpdatedMs(a);
  const bt = getUpdatedMs(b);
  if (at !== bt) return at > bt ? 1 : -1;
  const as = contentSignature(a);
  const bs = contentSignature(b);
  if (as === bs) return 0;
  return as > bs ? 1 : -1;
}

function isValidDocId(id) {
  return typeof id === 'string' && id.length > 0 && id.length <= 128 && !/\s/.test(id);
}

function stripOwner(doc) {
  const copy = Object.assign({}, doc);
  delete copy._openid;
  return copy;
}

function describeError(error) {
  if (!error) return '未知错误';
  if (typeof error === 'string') return error;
  const text = error.errMsg || error.message;
  return typeof text === 'string' && text.length > 0 ? text : String(error);
}

function classifyDbError(error) {
  const text = describeError(error);
  if (/-502005/.test(text) || /collection.*(not exist|不存在)|DATABASE_COLLECTION_NOT_EXIST/i.test(text)) {
    return 'collection_missing';
  }
  if (/timeout|超时|timed?\s*out/i.test(text)) return 'timeout';
  return 'db_error';
}

function failureOfError(error) {
  const code = classifyDbError(error);
  const text = describeError(error);
  if (code === 'collection_missing') {
    return { success: false, code: code, message: '云端集合未创建，请在云开发控制台创建 accounts / records / budgets / recurring 集合：' + text };
  }
  if (code === 'timeout') {
    return { success: false, code: code, message: '云端数据库超时，请稍后重试：' + text };
  }
  return { success: false, code: code, message: '云端数据库错误：' + text };
}

// 必须带稳定 orderBy：无排序时 skip 分页可能重复或漏项
async function fetchAll(collection, openid) {
  const all = [];
  let skip = 0;
  for (;;) {
    const query = db.collection(collection).where({ _openid: openid }).orderBy('_id', 'asc').skip(skip).limit(PAGE);
    const res = await query.get();
    all.push(...res.data);
    if (res.data.length < PAGE) break;
    skip += PAGE;
  }
  return all;
}

// 用 where 查归属：文档不存在时返回空数组，不会像 doc().get() 那样抛错
async function readOwner(collection, id) {
  const res = await db.collection(collection).where({ _id: id }).field({ _openid: true }).limit(1).get();
  const first = res && Array.isArray(res.data) ? res.data[0] : undefined;
  return first && typeof first === 'object' ? first._openid : null;
}

// 单条写入：先判 _id 合法（P1-13），再判归属（P0-2），最后才以管理员身份 set
async function writeOne(collection, openid, item) {
  if (!item || typeof item !== 'object') return { status: 'rejected', id: '' };
  const id = item._id;
  if (!isValidDocId(id)) return { status: 'invalidId', id: typeof id === 'string' ? id : '' };
  const owner = await readOwner(collection, id);
  if (owner && owner !== openid) return { status: 'rejected', id };
  const doc = Object.assign({}, item, { _openid: openid });
  delete doc._id;
  try {
    await db.collection(collection).doc(id).set({ data: doc });
    return { status: 'accepted', id };
  } catch (error) {
    return { status: 'failed', id: id, reason: describeError(error) };
  }
}

// 逐条 try/catch 隔离：一条失败不拖垮整轮，也不回滚已落库的条目
async function upsertAll(collection, openid, items) {
  const accepted = [];
  const rejected = [];
  const invalidId = [];
  const failed = [];
  for (let i = 0; i < items.length; i += BATCH) {
    const batch = items.slice(i, i + BATCH);
    const results = await Promise.all(batch.map((item) => writeOne(collection, openid, item)));
    results.forEach((result) => {
      if (result.status === 'accepted') accepted.push(result.id);
      else if (result.status === 'rejected') rejected.push(result.id);
      else if (result.status === 'invalidId') invalidId.push(result.id);
      else failed.push(result.id);
    });
  }
  return { accepted: accepted, rejected: rejected, invalidId: invalidId, failed: failed };
}

// 只写回入参里真正胜出的条目，远端已更新（或内容一致）的一律不重写
function pickWinners(remote, incoming) {
  const remoteMap = new Map(remote.map((item) => [item._id, item]));
  const winners = new Map();
  incoming.forEach((item) => {
    const existing = remoteMap.get(item._id);
    if (existing && compareItems(item, existing) <= 0) return;
    const current = winners.get(item._id);
    if (!current || compareItems(item, current) > 0) winners.set(item._id, item);
  });
  return Array.from(winners.values());
}

function mergeForPayload(remote, incoming) {
  const map = new Map();
  remote.forEach((item) => map.set(item._id, item));
  incoming.forEach((item) => {
    const existing = map.get(item._id);
    if (!existing || compareItems(item, existing) >= 0) map.set(item._id, item);
  });
  return Array.from(map.values());
}

async function probe(openid) {
  const cursor = {};
  for (const name of COLLECTIONS) {
    // 不能投影：sig 必须基于完整文档计算，与 sync 的比较基准同源
    const docs = await fetchAll(name, openid);
    cursor[name] = docs.map((doc) => ({
      _id: doc._id,
      updatedAt: doc.updatedAt || '',
      updatedAtMs: getUpdatedMs(doc),
      sig: contentSignature(doc),
    }));
  }
  return { success: true, cursor: cursor };
}

async function sync(openid, incomingPayload) {
  const payload = {};
  const report = {};
  const rejected = [];
  const invalidId = [];
  const failed = [];

  for (const name of COLLECTIONS) {
    const raw = incomingPayload[name];
    const incoming = Array.isArray(raw) ? raw.filter((item) => item && typeof item === 'object') : [];
    const remote = await fetchAll(name, openid);
    const write = await upsertAll(name, openid, pickWinners(remote, incoming));
    rejected.push(...write.rejected);
    invalidId.push(...write.invalidId);
    failed.push(...write.failed);
    report[name] = {
      accepted: write.accepted.length,
      rejected: write.rejected.length,
      invalidId: write.invalidId.length,
      failed: write.failed.length,
    };
    payload[name] = mergeForPayload(remote, incoming).map(stripOwner);
  }

  return { success: true, payload: payload, report: report, rejected: rejected, invalidId: invalidId, failed: failed };
}

exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext();
  if (!OPENID) {
    return { success: false, code: 'unauthorized', message: '云函数未获取到用户身份（OPENID 为空），请确认小程序 AppID 与云开发环境绑定' };
  }
  const action = event && event.action;
  try {
    if (action === 'probe') return await probe(OPENID);
    if (action === 'sync') {
      const incoming = event && event.payload;
      if (incoming !== undefined && incoming !== null && (typeof incoming !== 'object' || Array.isArray(incoming))) {
        return { success: false, code: 'bad_payload', message: 'payload 必须是按集合分组的对象' };
      }
      return await sync(OPENID, incoming || {});
    }
    return { success: false, code: 'unknown_action', message: '云端不支持操作 ' + String(action) + '，请重新部署最新版 sync 云函数' };
  } catch (error) {
    return failureOfError(error);
  }
};
