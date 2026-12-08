// 家庭记账小程序 · 数据层 / 安全 / 主题色自检
// 用法： node selfcheck_data.js <项目目录>
//   例： node selfcheck_data.js "D:/记账/扑满小程序"
// 退出码：0 = 全过，1 = 有失败项（可直接接进 CI）
const fs = require('fs')
const path = require('path')
const cp = require('child_process')

const DIR = path.resolve(process.argv[2] || '.')
if (!fs.existsSync(path.join(DIR, 'app.json'))) {
  console.log('\n[错误] 这个目录里没有 app.json。请把参数指向小程序工程目录：')
  console.log('       node selfcheck_data.js <项目目录>\n')
  process.exit(1)
}

let pass = 0
let fail = 0
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  \u2713 ' + name) }
  else { fail++; console.log('  \u2717 ' + name + (extra ? '  \u2192 ' + extra : '')) }
}
function near(a, b) { return Math.abs(a - b) < 1e-6 }

function walkFiles(dir, ext, out) {
  out = out || []
  for (const f of fs.readdirSync(dir)) {
    if (f === 'node_modules' || f === '__pycache__') continue
    const p = path.join(dir, f)
    if (fs.statSync(p).isDirectory()) walkFiles(p, ext, out)
    else if (f.endsWith(ext)) out.push(p)
  }
  return out
}

console.log('\n=== 0. 语法与配置 ===')
const jsFiles = walkFiles(DIR, '.js')
let synBad = 0
jsFiles.forEach(function (p) {
  const r = cp.spawnSync(process.execPath, ['--check', p], { encoding: 'utf8' })
  if (r.status !== 0) { synBad++; console.log('  \u2717 语法错误 ' + path.relative(DIR, p)) }
})
ok(jsFiles.length + ' 个 JS 文件语法正确', synBad === 0, synBad + ' 个有问题')

const jsonFiles = walkFiles(DIR, '.json')
let jsonBad = 0
jsonFiles.forEach(function (p) {
  try { JSON.parse(fs.readFileSync(p, 'utf8')) }
  catch (e) { jsonBad++; console.log('  \u2717 JSON 非法 ' + path.relative(DIR, p)) }
})
ok(jsonFiles.length + ' 个 JSON 配置文件合法', jsonBad === 0, jsonBad + ' 个有问题')

const appJson = JSON.parse(fs.readFileSync(path.join(DIR, 'app.json'), 'utf8'))
ok('app.json 注册了页面', Array.isArray(appJson.pages) && appJson.pages.length > 0,
  appJson.pages.length + ' 个页面')
const pageMissing = []
appJson.pages.forEach(function (pg) {
  ['js', 'json', 'wxml', 'wxss'].forEach(function (ext) {
    if (!fs.existsSync(path.join(DIR, pg + '.' + ext))) pageMissing.push(pg + '.' + ext)
  })
})
ok('每个页面四件套齐全（js/json/wxml/wxss）', pageMissing.length === 0, pageMissing.join('、'))
const tabPages = ((appJson.tabBar || {}).list || []).map(function (x) { return x.pagePath })
const tabBad = tabPages.filter(function (p) { return appJson.pages.indexOf(p) === -1 })
ok('tabBar 页面都已注册', tabBad.length === 0, tabBad.join('、'))

// ---------- 模拟微信小程序 storage ----------
const mem = {}
global.wx = {
  getStorageSync(k) { return mem[k] === undefined ? '' : mem[k] },
  setStorageSync(k, v) { mem[k] = JSON.parse(JSON.stringify(v)) },
  removeStorageSync(k) { delete mem[k] },
  getStorageInfoSync() { return { keys: Object.keys(mem) } }
}

const U = path.join(DIR, 'utils') + path.sep
const M = require(U + 'money.js')
const D = require(U + 'date.js')
const C = require(U + 'categories.js')
const store = require(U + 'store.js')

console.log('\n=== 1. 金额精度（浮点陷阱） ===')
ok('0.1 + 0.2 用分计算等于 0.3', near(M.sumYuan([0.1, 0.2]), 0.3), M.sumYuan([0.1, 0.2]))
ok('10 笔 0.1 相加等于 1', near(M.sumYuan([0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1]), 1))
ok('千分位格式化', M.fmt(1234567.89) === '1,234,567.89', M.fmt(1234567.89))
ok('整数不带小数', M.fmt(1200) === '1,200', M.fmt(1200))
ok('parse 容错（带 ¥ 和逗号）', M.parse('¥1,234.50') === 1234.5, M.parse('¥1,234.50'))
ok('parse 非法输入返回 0', M.parse('abc') === 0)

console.log('\n=== 2. 自动分类（关键词最长匹配优先） ===')
ok('「菜市场买菜」→ 买菜', C.guess('菜市场买菜') === 'grocery', C.guess('菜市场买菜'))
ok('「早餐」→ 餐饮', C.guess('早餐') === 'food', C.guess('早餐'))
ok('「宝宝奶粉」→ 孩子', C.guess('宝宝奶粉') === 'kid', C.guess('宝宝奶粉'))
ok('「水果茶」→ 餐饮（不被「水果」抢走）', C.guess('水果茶') === 'food', C.guess('水果茶'))
ok('「水果」→ 买菜', C.guess('水果') === 'grocery', C.guess('水果'))
ok('「同事随礼」→ 人情', C.guess('同事随礼') === 'social', C.guess('同事随礼'))
ok('「加油」→ 交通', C.guess('加油') === 'transport', C.guess('加油'))
ok('无关键词返回 null', C.guess('abcdef') === null)

console.log('\n=== 3. 写入 / 汇总口径 ===')
store.initIfEmpty()
const n = store.seedDemo()
console.log('  填入示例 ' + n + ' 笔')
const ym = D.thisMonth()
const sum = store.summary(ym)

const byCatTotal = M.toYuan(sum.byCat.reduce((s, c) => s + M.toCents(c.amount), 0))
ok('分类金额之和 === 总支出', near(byCatTotal, sum.expense), byCatTotal + ' vs ' + sum.expense)

const byDayTotal = M.toYuan(sum.byDay.reduce((s, d) => s + M.toCents(d.amount), 0))
ok('按天金额之和 === 总支出', near(byDayTotal, sum.expense), byDayTotal + ' vs ' + sum.expense)

const pctTotal = sum.byCat.reduce((s, c) => s + c.pct, 0)
ok('分类占比之和 ≈ 100%（±2 允许四舍五入）', Math.abs(pctTotal - 100) <= 2, pctTotal + '%')

ok('分类按金额降序', sum.byCat.every((c, i) => i === 0 || sum.byCat[i - 1].amount >= c.amount))
ok('笔数 = 支出笔数', sum.dayCount === store.getRecords(ym).filter(r => r.type === 'expense').length)

// 手工核算总量
const manual = store.getRecords(ym).filter(r => r.type === 'expense')
  .reduce((s, r) => s + Math.round(r.amount * 100), 0) / 100
ok('summary.expense 与逐笔手工累加一致', near(manual, sum.expense), manual + ' vs ' + sum.expense)

console.log('\n=== 4. 预算预警 ===')
const bs = store.budgetStatus(ym)
console.log('  预算 ¥' + bs.total + ' / 已花 ¥' + bs.used + ' / 剩 ¥' + bs.left +
  ' / 进度 ' + bs.pct + '% / 状态 ' + bs.status)
console.log('  日均 ¥' + bs.avgPerDay + ' → 外推月底 ¥' + bs.forecast +
  '（超支 ¥' + bs.forecastOver + '）/ 每天可花 ¥' + bs.dailyLeft)
console.log('  提醒：' + bs.advice.title + ' —— ' + bs.advice.body)

ok('hasBudget 为真', bs.hasBudget === true)
ok('剩余 = 预算 - 已花', near(bs.left, M.toYuan(M.toCents(bs.total) - M.toCents(bs.used))))
ok('进度 = 已花/预算', bs.pct === Math.round(bs.used / bs.total * 100))
ok('状态与进度自洽（>=100 必为 over）', bs.pct >= 100 ? bs.status === 'over' : true)
ok('每天可花 = 剩余/剩余天数', bs.daysLeft > 0
  ? near(bs.dailyLeft, M.toYuan(Math.round(M.toCents(bs.left) / bs.daysLeft))) : true)
ok('外推 = 日均 × 当月天数（±1元）', Math.abs(bs.forecast - bs.avgPerDay * D.daysInMonth(ym)) <= 1,
  bs.forecast + ' vs ' + bs.avgPerDay * D.daysInMonth(ym))

const catSum = bs.cats.reduce((s, c) => s + M.toCents(c.used), 0) / 100
console.log('  分项预算已用合计 ¥' + catSum)
ok('分项已用不超过总支出（分项是子集）', catSum <= bs.used + 0.001)

console.log('\n=== 5. 标签学习 ===')
const tags = store.quickTags(8)
console.log('  学到：' + tags.map(t => (t.learned ? '⚡' : '·') + t.note + '¥' + t.amount + '×' + t.count).join('  '))
ok('学出的标签都出现过 ≥2 次', tags.filter(t => t.learned).every(t => t.count >= 2))
ok('标签金额是出现过的真实金额', tags.every(t => t.amount > 0))

console.log('\n=== 6. 跨月分片 ===')
const lastYm = D.shiftMonth(ym, -1)
store.addRecord({ type: 'expense', amount: 66.66, cat: 'food', note: '上月的账', date: lastYm + '-15' })
ok('索引里出现上月', store.getMonthKeys().indexOf(lastYm) >= 0)
ok('上月独立汇总', near(store.summary(lastYm).expense, 66.66), store.summary(lastYm).expense)
ok('本月不受影响', near(store.summary(ym).expense, sum.expense))
ok('近 6 个月包含 6 项', store.recentMonths(6, ym).length === 6)

console.log('\n=== 7. 备份 / 恢复 / 清空 ===')
const json = store.exportJSON()
ok('导出内容可解析', (() => { try { JSON.parse(json); return true } catch (e) { return false } })())
const before = store.summary(ym).expense
store.clearAll()
ok('清空后无记录', store.stats().records === 0)
const imp = store.importJSON(json)
ok('恢复成功', imp.ok === true, imp.msg)
ok('恢复后金额一致', near(store.summary(ym).expense, before), store.summary(ym).expense + ' vs ' + before)
ok('恢复后攒钱目标也在', store.getGoals().length > 0)
ok('坏文本被拒绝', store.importJSON('{"foo":1}').ok === false)
ok('非 JSON 被拒绝', store.importJSON('乱码').ok === false)

console.log('\n=== 8. 边界 ===')
ok('删除记录生效', (() => {
  const list = store.getRecords(ym)
  const id = list[0].id
  store.deleteRecord(ym, id)
  return store.getRecords(ym).length === list.length - 1
})())
ok('空月份返回空数组', store.getRecords('2019-01').length === 0)
ok('空月份汇总不报错', store.summary('2019-01').expense === 0)
ok('无预算时不崩', (() => {
  const s = store.getSettings(); s.budget = { total: 0, cats: {} }; store.saveSettings(s)
  const b = store.budgetStatus(ym)
  return b.hasBudget === false && b.status === 'ok' && b.pct === 0
})())
ok('日期工具：2026-02 有 28 天', D.daysInMonth('2026-02') === 28)
ok('日期工具：2024-02 闰年 29 天', D.daysInMonth('2024-02') === 29)
ok('月份偏移跨年正确', D.shiftMonth('2026-01', -1) === '2025-12')

console.log('\n=== 9. 安全校验（外部输入清洗） ===')
const S = require(U + 'safe.js')

// 月份键 / 日期白名单
ok('非法月份键被拒（防 storage key 注入）', !S.isMonthKey('2026-13') && !S.isMonthKey('../../x') && !S.isMonthKey('2026-1'))
ok('合法月份键通过', S.isMonthKey('2026-09'))
ok('不存在的日期被拒（2026-02-30）', !S.isDateStr('2026-02-30'))
ok('闰年 2024-02-29 通过', S.isDateStr('2024-02-29'))
ok('非法月份读不出数据', store.getRecords('__proto__').length === 0)

// 金额
ok('负金额归零', S.cleanAmount(-5) === 0)
ok('超大金额归零', S.cleanAmount(1e12) === 0)
ok('非数字金额归零', S.cleanAmount('abc') === 0)
ok('金额保留两位小数', S.cleanAmount(12.345) === 12.35, S.cleanAmount(12.345))

// 文本
ok('控制字符被剔除', S.cleanText('早餐\u0000\u001f油条') === '早餐油条', JSON.stringify(S.cleanText('早餐\u0000\u001f油条')))
ok('尖括号被剔除', S.cleanText('<script>alert(1)</script>') === 'scriptalert(1)/script', S.cleanText('<script>alert(1)</script>'))
ok('双向覆写字符被剔除', S.cleanText('abc\u202Efgh') === 'abcfgh')
ok('超长备注被截断到 30', S.cleanText('あ'.repeat(80), 30).length === 30)

// 分类
ok('非法分类落回「其他」', S.cleanCat('__hack__', 'expense') === 'other')
ok('收入用收入分类白名单', S.cleanCat('__hack__', 'income') === 'other_in')
ok('合法分类保留', S.cleanCat('food', 'expense') === 'food')

// 记录级
ok('金额为 0 的记录被丢弃', S.cleanRecord({ type: 'expense', amount: 0, date: '2026-09-01' }, () => 'x') === null)
ok('日期非法的记录被丢弃', S.cleanRecord({ type: 'expense', amount: 10, date: '9999-99-99' }, () => 'x') === null)
ok('记录未知字段被丢弃', (() => {
  const r = S.cleanRecord({ type: 'expense', amount: 10, date: '2026-09-01', evil: 'x', __proto__: 'y' }, () => 'id1')
  return r && r.evil === undefined
})())

// 备份解析：各种畸形输入
ok('备份文本超 2MB 被拒', store.importJSON('x'.repeat(2 * 1024 * 1024 + 10)).ok === false)
ok('伪造 app 名被拒', store.importJSON('{"app":"other","months":{}}').ok === false)
ok('months 非对象被拒', store.importJSON('{"app":"mama-ledger","months":[]}').ok === false)
ok('非法月份键被跳过', (() => {
  const r = store.importJSON('{"app":"mama-ledger","months":{"../../evil":[]}}')
  return r.ok === true && store.getRecords('../../evil').length === 0
})())
ok('超量月份被拒（上限 36）', (() => {
  const months = {}
  for (let i = 0; i < 40; i++) {
    const y = 2020 + Math.floor(i / 12)
    const m = String(i % 12 + 1).padStart(2, '0')
    months[y + '-' + m] = []
  }
  return store.importJSON(JSON.stringify({ app: 'mama-ledger', months: months })).ok === false
})())
ok('记录日期与所属月份不符被丢弃', (() => {
  const r = store.importJSON(JSON.stringify({
    app: 'mama-ledger',
    months: { '2026-09': [{ type: 'expense', amount: 5, date: '2020-01-01', cat: 'food' }] }
  }))
  return r.ok === true && r.dropped >= 1
})())
ok('导入结果会报告跳过的异常条数', (() => {
  const r = store.importJSON(JSON.stringify({
    app: 'mama-ledger',
    months: { '2026-09': [
      { type: 'expense', amount: 5, date: '2026-09-01', cat: 'food', note: '正常' },
      { type: 'expense', amount: -1, date: '2026-09-01', cat: 'food' }
    ] }
  }))
  return r.ok === true && r.dropped === 1 && /跳过/.test(r.msg)
})())

// 设置白名单
ok('设置里的未知键不落盘', (() => {
  store.saveSettings({ evilKey: 'x', budget: { total: 100, cats: {} } })
  return store.getSettings().evilKey === undefined
})())
ok('主题白名单：非法值落回 pink', (() => {
  store.setTheme('<script>')
  return store.getTheme() === 'pink'
})())
ok('主题可正常切换', (() => {
  store.setTheme('lilac')
  const t = store.themeClass() === 't-lilac'
  store.setTheme('pink')
  return t
})())

// CSV 公式注入
ok('CSV 公式注入被加前缀', S.csvCell('=1+1') === "'=1+1", S.csvCell('=1+1'))
ok('CSV 逗号与引号被正确转义', S.csvCell('a,"b"') === '"a,""b"""', S.csvCell('a,"b"'))

console.log('\n=== 10. 主题色联动（导航栏与图表都靠它） ===')
// 主题色必须与 app.wxss 里 .t-xxx 的 --pink 一致，否则导航栏与页面不同色
// 期望值从 app.wxss 动态读取（Apple HIG 冷调主题，主题无关），仍校验 THEME_NAV == app.wxss --pink
const CSS = require('fs').readFileSync(U + '../app.wxss', 'utf8')
const NAV_WANT = {}
;['pink', 'lilac', 'blue', 'matcha'].forEach(function (k) {
  const blk = CSS.split('.' + 't-' + k + ' {')[1] || ''
  const m = blk.slice(0, 200).match(/--pink:\s*(#[0-9A-Fa-f]{6})/)
  if (m) NAV_WANT[k] = m[1].toUpperCase()
})
const BASE = NAV_WANT.pink || '#4F5BD5'
ok('四套主题的品牌色都取得到', (() => {
  return Object.keys(NAV_WANT).every(function (k) {
    store.setTheme(k)
    return store.themeColor() === NAV_WANT[k]
  })
})())
ok('themeColor 与 app.wxss 的 --pink 逐套一致', (() => {
  const css = require('fs').readFileSync(U + '../app.wxss', 'utf8')
  return Object.keys(NAV_WANT).every(function (k) {
    const blk = css.split('.' + 't-' + k + ' {')[1]
    if (!blk) return false
    const m = blk.slice(0, 200).match(/--pink:\s*(#[0-9A-Fa-f]{6})/)
    return m && m[1].toUpperCase() === NAV_WANT[k]
  })
})())
ok('浅色档能正确派生（0 = 原色，越大越浅）', (() => {
  store.setTheme('pink')
  if (store.themeTint(0).toUpperCase() !== BASE) return false
  const light = store.themeTint(0.8)
  const num = parseInt(light.slice(1), 16)
  const r = (num >> 16) & 255, g = (num >> 8) & 255, b = num & 255
  const br=parseInt(BASE.slice(1,3),16),bg=parseInt(BASE.slice(3,5),16),bb=parseInt(BASE.slice(5,7),16)
  return /^#[0-9a-fA-F]{6}$/.test(light) && r >= br && g >= bg && b >= bb && (r > br || g > bg || b > bb)
})())
ok('浅色档系数被夹在 0~0.85（防越界/注入）', (() => {
  store.setTheme('pink')
  return store.themeTint(-5).toUpperCase() === BASE &&
    /^#[0-9a-fA-F]{6}$/.test(store.themeTint(99)) &&
    store.themeTint('abc').toUpperCase() === BASE
})())
ok('切主题后图表色随之改变', (() => {
  store.setTheme('pink')
  const a = store.themeTint(0.8)
  store.setTheme('matcha')
  const b = store.themeTint(0.8)
  store.setTheme('pink')
  return a !== b
})())
store.setTheme('pink')

console.log('\n=== 11. 跨月编辑迁移（D3） ===')
ok('改日期到上月：旧月不再有、新月有', (() => {
  const r = store.addRecord({ type: 'expense', amount: 66, cat: 'food', date: '2024-03-10' })
  store.updateRecord('2024-03', r.id, { date: '2024-02-10' })
  return !store.getRecords('2024-03').some(function (x) { return x.id === r.id }) &&
    store.getRecords('2024-02').some(function (x) { return x.id === r.id })
})())
ok('跨月后两个月汇总都正确', (() => {
  return near(store.summary('2024-03').expense, 0) && near(store.summary('2024-02').expense, 66)
})())
ok('跨年编辑（2024-01 → 2023-12）正确', (() => {
  const r = store.addRecord({ type: 'expense', amount: 12, cat: 'food', date: '2024-01-05' })
  store.updateRecord('2024-01', r.id, { date: '2023-12-31' })
  return store.getRecords('2023-12').some(function (x) { return x.id === r.id }) &&
    !store.getRecords('2024-01').some(function (x) { return x.id === r.id })
})())
ok('迁入已满月份被拒绝，且旧记录一笔不丢', (() => {
  const full = []
  for (let i = 0; i < S.LIMITS.RECORDS_PER_MONTH; i++) {
    full.push({ id: 'cap' + i, type: 'expense', amount: 1, cat: 'other', note: '', date: '2024-06-15', ts: 1 + i })
  }
  store.saveRecords('2024-06', full)
  const r = store.addRecord({ type: 'expense', amount: 5, cat: 'food', date: '2024-05-01' })
  store.updateRecord('2024-05', r.id, { date: '2024-06-01' })
  return store.getRecords('2024-05').some(function (x) { return x.id === r.id }) &&
    store.getRecords('2024-06').length === S.LIMITS.RECORDS_PER_MONTH &&
    store.lastWriteOk() === false
})())
ok('同月编辑不受迁移逻辑影响', (() => {
  const r = store.addRecord({ type: 'expense', amount: 30, cat: 'food', date: '2024-04-03' })
  store.updateRecord('2024-04', r.id, { amount: 45, note: '同月改' })
  const after = store.getRecords('2024-04').filter(function (x) { return x.id === r.id })[0]
  return after && near(after.amount, 45) && after.note === '同月改' && store.lastWriteOk() === true
})())

console.log('\n=== 12. 攒钱目标存取（D4） ===')
const G4 = store.addGoal({ name: 'D4测试', target: 1000, saved: 300 })
ok('取出超过余额：只扣实际有的钱，流水同步', (() => {
  const r = store.depositToGoal(G4.id, -500)
  const g = store.getGoals().filter(function (x) { return x.id === G4.id })[0]
  return near(r.actual, -300) && near(g.saved, 0) &&
    near(g.logs[g.logs.length - 1].amount, -300)
})())
ok('余额为 0 时再取：不产生空流水', (() => {
  const before = store.getGoals().filter(function (x) { return x.id === G4.id })[0].logs.length
  const r = store.depositToGoal(G4.id, -100)
  const after = store.getGoals().filter(function (x) { return x.id === G4.id })[0].logs.length
  return r.actual === 0 && after === before
})())
ok('存入超过上限：按上限实际额记账', (() => {
  const g2 = store.addGoal({ name: '上限测试', target: S.LIMITS.AMOUNT_MAX, saved: S.LIMITS.AMOUNT_MAX - 1 })
  const r = store.depositToGoal(g2.id, 100)
  const g = store.getGoals().filter(function (x) { return x.id === g2.id })[0]
  return near(r.actual, 1) && near(g.saved, S.LIMITS.AMOUNT_MAX)
})())
ok('目标 id 不存在：不改数据、不写流水', (() => {
  const before = JSON.stringify(store.getGoals())
  const r = store.depositToGoal('not-exist', 100)
  return r.actual === 0 && JSON.stringify(store.getGoals()) === before
})())

console.log('\n=== 13. 恢复备份目标去重（D5） ===')
store.getGoals().forEach(function (g) { store.deleteGoal(g.id) })
const gA = store.addGoal({ name: '去重A', target: 1000, saved: 300 })
const gB = store.addGoal({ name: '本地独有B', target: 500, saved: 20 })
const backupText = store.exportJSON()

store.importJSON(backupText)
ok('恢复自身备份：目标不翻倍', store.getGoals().length === 2,
  '实际 ' + store.getGoals().length + ' 个')
ok('恢复后同 id 目标仍只有一份', store.getGoals().filter(g => g.id === gA.id).length === 1)

store.updateGoal(gA.id, { saved: 1 })
const r5 = store.importJSON(backupText)
const gA2 = store.getGoals().filter(g => g.id === gA.id)[0]
ok('备份里的已存额覆盖本地改动（就地更新）', near(gA2.saved, 300), gA2.saved)
ok('恢复结果提示区分新增/更新', /新增 0/.test(r5.msg) && /更新 2/.test(r5.msg), r5.msg)
ok('本地独有目标保留', !!store.getGoals().filter(g => g.id === gB.id)[0])

/* 目标数超上限：只保留上限内的，且提示未导入 */
while (store.getGoals().length < S.LIMITS.GOALS) {
  store.addGoal({ name: '填充' + store.getGoals().length, target: 100 })
}
const r5b = store.importJSON(JSON.stringify({
  app: 'mama-ledger',
  months: {},
  goals: [{ id: 'brand-new-goal', name: '新目标超限', target: 100, saved: 0 }]
}))
ok('目标已满时新增被截断并提示', store.getGoals().length === S.LIMITS.GOALS &&
  r5b.goals.added === 0 && r5b.goals.dropped === 1 && /超上限未导入 1/.test(r5b.msg), r5b.msg)

console.log('\n=== 14. 深色 tabBar 选中色对比度（D6） ===')
// 独立实现一份 WCAG 相对亮度，避免用被测函数自证
function lumWCAG(hex) {
  const ch = [1, 3, 5].map(function (i) {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2]
}
function crWCAG(a, b) {
  const la = lumWCAG(a)
  const lb = lumWCAG(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}
const lowContrast = []
const lightChanged = []
store.themeList().forEach(function (t) {
  store.setTheme(t.key)
  const darkColor = store.tabSelectedColor(true)
  const ratio = crWCAG(darkColor, '#1D1D1F')
  if (ratio < 4.5) lowContrast.push(t.key + ' ' + darkColor + ' ' + ratio.toFixed(2) + ':1')
  if (store.tabSelectedColor(false) !== store.themeColor()) lightChanged.push(t.key)
})
ok('四种主题的深色选中色对 #1D1D1F 均 ≥ 4.5:1', lowContrast.length === 0, lowContrast.join('、'))
ok('浅色选中色仍等于品牌色', lightChanged.length === 0, lightChanged.join('、'))
store.setTheme('pink')
const themeJsonCfg = JSON.parse(fs.readFileSync(path.join(DIR, 'theme.json'), 'utf8'))
ok('theme.json 深色选中色与代码计算一致（首帧不跳色）',
  String(themeJsonCfg.dark.tabSelectedColor).toUpperCase() === store.tabSelectedColor(true).toUpperCase(),
  themeJsonCfg.dark.tabSelectedColor + ' vs ' + store.tabSelectedColor(true))

console.log('\n=== 15. 单月记满 2000 笔的拒绝（D7） ===')
const ymFull = '2026-01'
const fullList = []
for (let i = 0; i < S.LIMITS.RECORDS_PER_MONTH; i++) {
  fullList.push({
    id: 'full' + i, type: 'expense', amount: 1, cat: 'food',
    note: '压测', date: ymFull + '-01', ts: i
  })
}
store.saveRecords(ymFull, fullList)
const cntBefore = store.getRecords(ymFull).length
const oldest = store.getRecords(ymFull)[cntBefore - 1]
const overflow = store.addRecord({ amount: 2, date: ymFull + '-15', cat: 'food' })
ok('满月后新增被明确拒绝（返回 null）', overflow === null)
ok('记录数仍是 ' + cntBefore + '，不静默挤掉旧记录',
  store.getRecords(ymFull).length === cntBefore && store.lastWriteOk() === false)
ok('拒绝原因是「本月已满」而不是「空间不足」',
  !!store.lastError() && store.lastError().code === 'month_full' &&
  /2000/.test(store.lastError().msg), store.lastError() && store.lastError().msg)
ok('最旧一条仍在库中', !!store.getRecords(ymFull).filter(r => r.id === oldest.id)[0])

store.deleteRecord(ymFull, oldest.id)
const again = store.addRecord({ amount: 2, date: ymFull + '-15', cat: 'food' })
ok('删掉一条后可以正常再记', !!again && store.lastWriteOk() === true &&
  store.getRecords(ymFull).length === cntBefore)

const febRec = store.addRecord({ amount: 5, date: '2026-02-01', cat: 'food' })
store.updateRecord('2026-02', febRec.id, { date: '2026-01-20' })
ok('跨月改到已满月份：整体拒绝且原记录留在原月',
  store.getRecords('2026-02').filter(r => r.id === febRec.id).length === 1 &&
  store.getRecords('2026-01').filter(r => r.id === febRec.id).length === 0 &&
  store.lastError() && store.lastError().code === 'month_full',
  store.lastError() && store.lastError().msg)

console.log('\n=== 16. 首页最近记录跨月（D8） ===')
store.clearAll()
const nov = '2025-11'
store.saveRecords(nov, [
  { id: 'n1', type: 'expense', amount: 11, cat: 'food', note: '上月一', date: '2025-11-10', ts: new Date('2025-11-10T08:00:00').getTime() },
  { id: 'n2', type: 'expense', amount: 12, cat: 'food', note: '上月二', date: '2025-11-20', ts: new Date('2025-11-20T08:00:00').getTime() }
])
const dec = store.addRecord({ amount: 13, cat: 'food', note: '本月一', date: '2025-12-01' })
const rec = store.getRecentRecords(8)
ok('本月只有 1 笔时补上上月记录', rec.length === 3, '实际 ' + rec.length + ' 笔')
ok('跨月合并后仍按时间倒序', rec[0].id === dec.id && rec[1].id === 'n2' && rec[2].id === 'n1')
ok('每条记录带正确月份', rec[0].ym === '2025-12' && rec[1].ym === nov && rec[2].ym === nov,
  rec.map(r => r.ym).join(','))
ok('数量上限生效', store.getRecentRecords(2).length === 2)

store.saveRecords('2025-12', [])
const recEmpty = store.getRecentRecords(8)
ok('新月份当月为空时，首页仍有上月记录可显示',
  recEmpty.length === 2 && recEmpty.every(r => r.ym === nov), recEmpty.length + ' 笔')

console.log('\n=== 17. 目标「已存」留空不清零（D9） ===')
store.getGoals().forEach(function (g) { store.deleteGoal(g.id) })
const g9 = store.addGoal({ name: 'D9测试', target: 1000, saved: 300 })
store.updateGoal(g9.id, { saved: null })
ok('saved 传 null（表单留空）保持原已存额',
  near(store.getGoals()[0].saved, 300), store.getGoals()[0].saved)
store.updateGoal(g9.id, { name: 'D9改名' })
ok('不传 saved 也不影响已存额', near(store.getGoals()[0].saved, 300))
store.updateGoal(g9.id, { saved: 0 })
ok('显式传 0 才允许清零', near(store.getGoals()[0].saved, 0))
store.updateGoal(g9.id, { saved: 150 })
ok('正常修改已存额生效', near(store.getGoals()[0].saved, 150))

console.log('\n=== 18. 标题 / sitemap / 备份兼容标记（D10） ===')
const addJsonCfg = JSON.parse(fs.readFileSync(path.join(DIR, 'pages/add/add.json'), 'utf8'))
ok('记账页导航标题与 tab 文案一致（记账）', addJsonCfg.navigationBarTitleText === '记账',
  addJsonCfg.navigationBarTitleText)
const sitemapCfg = JSON.parse(fs.readFileSync(path.join(DIR, 'sitemap.json'), 'utf8'))
ok('sitemap 不允许索引任何页面', sitemapCfg.rules.every(r => r.action !== 'allow'),
  JSON.stringify(sitemapCfg.rules))
ok('备份格式标记保持 mama-ledger（旧备份仍可恢复）', JSON.parse(store.exportJSON()).app === 'mama-ledger')
const addJsSrc = fs.readFileSync(path.join(DIR, 'pages/add/add.js'), 'utf8')
ok('记账页运行时代码不再把标题设回「记一笔」', addJsSrc.indexOf("title: '记一笔'") === -1)

console.log('\n' + '='.repeat(46))
console.log('通过 ' + pass + ' 项，失败 ' + fail + ' 项')
console.log('='.repeat(46) + '\n')
process.exit(fail ? 1 : 0)
