// pages/add/add.js —— 记账页
// 设计目标：打开即可输金额 → 分类已自动猜好 → 完成。全程 3 秒以内。
const store = require('../../utils/store.js')
const T = require('../../utils/transition.js')
const M = require('../../utils/money.js')
const D = require('../../utils/date.js')
const C = require('../../utils/categories.js')

/** 金额字符串拼接规则（保证不会出现 00、多个小数点、超两位小数） */
function appendAmount(cur, k) {
  const s = String(cur || '')
  if (k === 'del') return s.slice(0, -1)
  if (k === '.') {
    if (s.indexOf('.') >= 0) return s
    return s === '' ? '0.' : s + '.'
  }
  const dot = s.indexOf('.')
  if (dot >= 0 && s.length - dot > 2) return s        // 小数位已满
  if (s === '0') return k                              // 避免 01
  const digits = s.replace('.', '')
  if (digits.length >= 7) return s                     // 上限 7 位数字（整数 9999999 / 带两位小数 99999.99）
  return s + k
}

/** 把系统输入法产出的任意串规整为 appendAmount 等价的合法串 */
function sanitizeAmount(raw) {
  const s = String(raw == null ? '' : raw).replace(/[^0-9.]/g, '')
  let out = ''
  for (let i = 0; i < s.length; i++) out = appendAmount(out, s[i])
  return out
}

Page({
  data: {
    theme: 't-pink',
    modeClass: store.modeClass(),
    type: 'expense',
    amountStr: '',
    amountFocus: false,
    cat: 'food',
    note: '',
    date: '',
    dateLabel: '',
    today: '',
    cats: [],
    todayText: '0',
    monthText: '0',
    todayCountText: '0',
    curCat: C.getCat('food'),
    catTouched: false,
    autoHint: false,
    editingId: '',
    editingYm: ''
  },

  onShow() {
    T.playEnter(this)  // 页面转场：内容淡入（配合系统右滑/tab切换）
    this.applyAppearance()
    const editing = this.consumePendingEdit()  // 首页点记录 → switchTab 传来的编辑目标
    if (editing) {
      this._needFocusOnShow = false
    } else if (this._needFocusOnShow) {
      // 上一笔保存后刚复位：回到本页再聚焦，避免跳页途中弹一下键盘
      this._needFocusOnShow = false
      this.setData({ amountFocus: true })
    }
    // 兜底：任何异常残留的提交锁，回到本页都必须是可提交状态
    if (!editing) this._submitting = false
    this.loadTodaySummary()  // 从首页/别页返回时刷新当日累计
  },

  onLoad(q) {
    store.initIfEmpty()
    const today = D.today()
    const patch = {
      today: today,
      date: today,
      dateLabel: D.human(today)
    }

    if (q && q.cat) {
      patch.cat = q.cat
      patch.catTouched = true
      patch.type = q.type === 'income' ? 'income' : 'expense'
    } else if (q && q.type === 'income') {
      // 只带 type 的深链（?type=income）也要能直接进收入模式
      patch.type = 'income'
    }

    // 新增页自动聚焦金额，编辑态不自动弹键盘
    patch.amountFocus = !(q && q.id && q.ym)

    this.setData(patch, () => {
      this.refreshCats()
      this.loadTodaySummary()
      // 带参直接进编辑（兼容深链）；首页点记录走 onShow 里的 pendingEdit
      if (q && q.id && q.ym) this.loadEdit(q.ym, q.id)
    })
  },

  /**
   * 消费首页写入的编辑目标。只在内存里传，消费后立刻清空，
   * 避免下次切回「记账」tab 时又被当成编辑请求。
   */
  consumePendingEdit() {
    const app = typeof getApp === 'function' ? getApp() : null
    const pe = app && app.globalData ? app.globalData.pendingEdit : null
    if (!pe || !pe.id || !pe.ym) return false
    app.globalData.pendingEdit = null
    return this.loadEdit(pe.ym, pe.id)
  },

  /** 把一条已有记录回填成编辑态；找不到时提示并退出编辑，避免误覆盖上一条 */
  loadEdit(ym, id) {
    const rec = store.getRecords(ym).filter(function (r) { return r.id === id })[0]
    if (!rec) {
      wx.showToast({ title: '这条记录找不到了', icon: 'none' })
      this.setData({ editingId: '', editingYm: '' })
      wx.setNavigationBarTitle({ title: '记一笔' })
      return false
    }
    // 进入编辑是全新的一次提交，清掉可能残留的提交锁
    this._submitting = false
    this.setData({
      editingId: rec.id,
      editingYm: ym,
      type: rec.type,
      amountStr: String(rec.amount),
      cat: rec.cat,
      note: rec.note || '',
      date: rec.date,
      dateLabel: D.human(rec.date),
      catTouched: true,
      autoHint: false,
      amountFocus: false
    }, () => {
      this.refreshCats()
      this.loadTodaySummary()
    })
    wx.setNavigationBarTitle({ title: '改一笔' })
    return true
  },

  /* ---------------- 视图数据 ---------------- */

  refreshCats() {
    const cats = C.catsOf(this.data.type)
    const cur = C.getCat(this.data.cat)
    // 切换类型后原分类不存在时，回落到第一个
    const exists = cats.some(function (c) { return c.key === this.data.cat }, this)
    this.setData({
      cats: cats,
      cat: exists ? this.data.cat : cats[0].key,
      curCat: exists ? cur : cats[0]
    })
  },

  /** 今日概览：记前瞄一眼当日累计（现成 store API，零数据层改动） */
  loadTodaySummary() {
    const today = D.today()
    const ym = today.slice(0, 7)
    const days = store.recentDays(1)
    const todayExpense = days.length && days[0].date === today ? days[0].amount : 0
    const sum = store.summary(ym)
    const recs = store.getRecords(ym)
    const count = recs.filter(function (r) { return r.date === today }).length
    this.setData({
      todayText: M.fmt(todayExpense),
      monthText: M.fmt(sum.expense),
      todayCountText: String(count)
    })
  },

  /* ---------------- 交互 ---------------- */

  onType(e) {
    const t = e.currentTarget.dataset.t
    if (t === this.data.type) return
    const cats = C.catsOf(t)
    this.setData({
      type: t,
      cats: cats,
      cat: cats[0].key,
      curCat: cats[0],
      catTouched: false,
      autoHint: false
    }, () => {
      this.reguess()
    })
  },

  onAmountInput(e) {
    // 受控输入：系统键盘的任意产出都即时清洗，非法字符立即被清除
    this.setData({ amountStr: sanitizeAmount(e.detail.value) })
    this.reguess()
  },

  onCat(e) {
    const k = e.currentTarget.dataset.k
    wx.vibrateShort && wx.vibrateShort({ type: 'light', fail() {} })
    this.setData({
      cat: k,
      curCat: C.getCat(k),
      catTouched: true,
      autoHint: false
    })
  },

  onNote(e) {
    this.setData({ note: e.detail.value })
    this.reguess()
  },

  clearNote() {
    this.setData({ note: '' })
  },

  /**
   * 自动分类：只在用户没有手动选过分类时生效。
   * 备注 + 金额都参与判断，备注命中关键词优先。
   */
  reguess() {
    if (this.data.catTouched) return
    const guessKey = C.guess(this.data.note)
    if (!guessKey) {
      this.setData({ autoHint: false })
      return
    }
    const cats = C.catsOf(this.data.type)
    const hit = cats.filter(function (c) { return c.key === guessKey })[0]
    if (!hit) {
      this.setData({ autoHint: false })
      return
    }
    if (hit.key !== this.data.cat) {
      this.setData({ cat: hit.key, curCat: hit, autoHint: true })
    } else {
      this.setData({ autoHint: true })
    }
  },

  onDate(e) {
    const d = e.detail.value
    this.setData({ date: d, dateLabel: D.human(d) })
  },

  onConfirm() {
    // 回车与按钮可能在 420ms 跳转窗口内各触发一次，用实例标志防重复写入
    if (this._submitting) return
    const amount = M.parse(this.data.amountStr)
    if (!(amount > 0)) {
      wx.showToast({ title: '先输入金额', icon: 'none' })
      return
    }
    this._submitting = true
    wx.hideKeyboard && wx.hideKeyboard({ fail() {} })
    this.commit({
      type: this.data.type,
      amount: amount,
      cat: this.data.cat,
      note: this.data.note,
      date: this.data.date
    })
  },

  /** 统一写入口 */
  commit(payload) {
    const amount = M.parse(payload.amount)
    if (!(amount > 0)) {
      this._submitting = false
      wx.showToast({ title: '先输入金额', icon: 'none' })
      return
    }

    const editing = !!this.data.editingId
    if (editing) {
      store.updateRecord(this.data.editingYm, this.data.editingId, {
        type: payload.type,
        amount: amount,
        cat: payload.cat,
        note: payload.note,
        date: payload.date
      })
    } else {
      store.addRecord({
        type: payload.type,
        amount: amount,
        cat: payload.cat,
        note: payload.note,
        date: payload.date
      })
    }
    // P0：写库失败时不弹成功、不跳页，保留表单让用户重试（并释放提交锁）
    if (!store.lastWriteOk()) {
      this._submitting = false
      const err = store.lastError && store.lastError()
      wx.showToast({ title: (err && err.msg) || '保存失败，空间可能已满', icon: 'none' })
      return
    }
    wx.showToast({ title: editing ? '改好了' : '记好了', icon: 'success' })

    // P0：本页是 tabBar 页、实例常驻，提交后必须复位：
    // 否则 _submitting 永远为 true（按钮彻底失效）、金额/备注/编辑态残留（重复记账或一直覆盖同一条）
    this.resetForm()

    setTimeout(function () {
      wx.navigateBack({ delta: 1, fail() { wx.switchTab({ url: '/pages/index/index' }) } })
    }, 420)
  },

  /** 提交成功后复位表单，回到「记一笔」的空白新增态 */
  resetForm() {
    this._submitting = false
    this._needFocusOnShow = true
    const today = D.today()
    this.setData({
      type: 'expense',
      amountStr: '',
      cat: 'food',
      curCat: C.getCat('food'),
      note: '',
      date: today,
      dateLabel: D.human(today),
      catTouched: false,
      autoHint: false,
      editingId: '',
      editingYm: '',
      amountFocus: false
    }, () => {
      this.refreshCats()
      this.loadTodaySummary()
    })
    wx.setNavigationBarTitle({ title: '记一笔' })
  },

  /* 外观模式：刷新根节点 class；不含原生层同步（由 app.syncAppearance 单向驱动） */
  applyAppearance() {
    const patch = {}
    const t = store.themeClass()
    const m = store.modeClass()
    if (t !== this.data.theme) patch.theme = t
    if (m !== this.data.modeClass) patch.modeClass = m
    // 低端设备降级：关流光/毛玻璃，保首屏与滚动流畅
    const app = getApp()
    const perf = app && app.globalData && app.globalData.lowEnd ? ' low-end' : ''
    if (perf !== (this.data.perf || '')) patch.perf = perf
    if (Object.keys(patch).length) this.setData(patch)
  }
})
