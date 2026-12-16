import type { Account, CompatInfo } from '../../types';
import { buildAnnualReport } from '../../services/annual-report.service';
import type { AnnualReport } from '../../services/annual-report.service';
import { listAccounts } from '../../services/category.service';
import { readAllRecords } from '../../utils/storage';
import { formatYuan } from '../../utils/money';
import { getThemeBootstrap } from '../../utils/nav';
import { playPageEnter } from '../../utils/page-transition';
import { showErrorToast, showSuccessToast } from '../../utils/logger';
import { ensurePrivacyForAlbum } from '../../utils/privacy';
import {
  drawAnnualReportPoster,
  POSTER_HEIGHT,
  POSTER_WIDTH,
} from '../../utils/annual-report-image';
import type { PosterContext } from '../../utils/annual-report-image';

interface CategoryView {
  accountId: string;
  name: string;
  color: string;
  percentText: string;
  amountText: string;
  count: number;
}

interface TopRecordView {
  id: string;
  name: string;
  note: string;
  date: string;
  amountText: string;
}

interface MonthBar {
  label: string;
  value: number;
}

interface AnnualData {
  compat: CompatInfo | null;
  navSafeTop: number;
  pageEnterSeq: 0 | 1 | 2;
  year: number;
  yearText: string;
  hasData: boolean;
  expenseText: string;
  incomeText: string;
  balanceText: string;
  balanceNegative: boolean;
  recordCount: number;
  activeDays: number;
  monthlyAverageText: string;
  maxDayText: string;
  highlightMonth: number;
  monthlyBars: MonthBar[];
  topCategories: CategoryView[];
  topRecords: TopRecordView[];
  exporting: boolean;
}

interface CanvasQueryResult {
  node?: WechatMiniprogram.Canvas;
}

Page({
  data: {
    compat: null,
    navSafeTop: 0,
    pageEnterSeq: 0,
    year: new Date().getFullYear(),
    yearText: '',
    hasData: false,
    expenseText: '0.00',
    incomeText: '0.00',
    balanceText: '0.00',
    balanceNegative: false,
    recordCount: 0,
    activeDays: 0,
    monthlyAverageText: '0.00',
    maxDayText: '暂无支出',
    highlightMonth: 0,
    monthlyBars: [],
    topCategories: [],
    topRecords: [],
    exporting: false,
  } as AnnualData,

  currentReport: null as AnnualReport | null,
  accountMap: {} as Record<string, Account>,

  onLoad(): void {
    this.setData({ ...getThemeBootstrap(), year: new Date().getFullYear() });
    playPageEnter(this);
  },

  onShow(): void {
    this.refresh();
  },

  refresh(): void {
    const year = this.data.year;
    const accounts = listAccounts();
    const accountMap: Record<string, Account> = {};
    accounts.forEach((a) => {
      accountMap[a._id] = a;
    });
    const today = new Date();
    const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
      today.getDate()
    ).padStart(2, '0')}`;
    const report = buildAnnualReport(readAllRecords(), accounts, year, todayISO);
    this.currentReport = report;
    this.accountMap = accountMap;
    const maxMonth = Math.max(...report.monthly.map((m) => m.expenseInCents), 0);
    this.setData({
      yearText: `${year}`,
      hasData: report.hasData,
      expenseText: formatYuan(report.expenseInCents),
      incomeText: formatYuan(report.incomeInCents),
      balanceText: formatYuan(report.balanceInCents),
      balanceNegative: report.balanceInCents < 0,
      recordCount: report.recordCount,
      activeDays: report.activeDays,
      monthlyAverageText: formatYuan(report.monthlyAverageExpenseInCents),
      maxDayText: report.maxExpenseDay
        ? `${report.maxExpenseDay.date} · ¥${formatYuan(report.maxExpenseDay.expenseInCents)}`
        : '暂无支出',
      monthlyBars: report.monthly.map((m) => ({ label: `${m.month}`, value: m.expenseInCents })),
      topCategories: report.topCategories.slice(0, 5).map((c) => ({
        accountId: c.accountId,
        name: c.name,
        color: c.color,
        percentText: `${Math.round(c.ratio * 100)}%`,
        amountText: formatYuan(c.amountInCents),
        count: c.count,
      })),
      topRecords: report.topRecords.map((r) => ({
        id: r._id,
        name: accountMap[r.accountId]?.name ?? '未分类',
        note: r.note || '无备注',
        date: r.date,
        amountText: formatYuan(r.amountInCents),
      })),
      highlightMonth: maxMonth,
    });
  },

  changeYear(delta: number): void {
    const next = this.data.year + delta;
    if (next < 2000 || next > 2100) return;
    this.setData({ year: next });
    this.refresh();
  },

  onPrevYear(): void {
    this.changeYear(-1);
  },

  onNextYear(): void {
    this.changeYear(1);
  },

  onOpenRecord(event: { currentTarget: { dataset: { id: string } } }): void {
    const id = event.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/record-detail/index?id=${id}` });
  },

  async onExportImage(): Promise<void> {
    const report = this.currentReport;
    if (!report || !report.hasData) {
      showErrorToast('这一年还没有账单');
      return;
    }
    if (this.data.exporting) return;
    const allowed = await ensurePrivacyForAlbum();
    if (!allowed) return;
    this.setData({ exporting: true });
    try {
      const query = wx.createSelectorQuery().in(this);
      const node = await new Promise<WechatMiniprogram.Canvas | null>((resolve) => {
        query
          .select('#report-canvas')
          .fields({ node: true, size: true })
          .exec((res) => {
            const item = res && res[0] ? (res[0] as CanvasQueryResult) : null;
            resolve(item && item.node ? item.node : null);
          });
      });
      if (!node) {
        showErrorToast('生成图片失败，请重试');
        return;
      }
      node.width = POSTER_WIDTH;
      node.height = POSTER_HEIGHT;
      const ctx = node.getContext('2d');
      if (!ctx) {
        showErrorToast('生成图片失败，请重试');
        return;
      }
      const names: Record<string, string> = {};
      Object.keys(this.accountMap).forEach((id) => {
        names[id] = this.accountMap[id].name;
      });
      drawAnnualReportPoster(ctx as unknown as PosterContext, report, names);
      const filePath = await new Promise<string | null>((resolve) => {
        wx.canvasToTempFilePath({
          canvas: node,
          x: 0,
          y: 0,
          width: POSTER_WIDTH,
          height: POSTER_HEIGHT,
          destWidth: POSTER_WIDTH,
          destHeight: POSTER_HEIGHT,
          fileType: 'png',
          success: (res) => resolve(res.tempFilePath),
          fail: () => resolve(null),
        });
      });
      if (!filePath) {
        showErrorToast('生成图片失败，请重试');
        return;
      }
      await new Promise<void>((resolve, reject) => {
        wx.saveImageToPhotosAlbum({
          filePath,
          success: () => resolve(),
          fail: (err) => reject(err),
        });
      });
      showSuccessToast('年度报告已保存到相册');
    } catch {
      showErrorToast('保存失败，请检查相册权限');
    } finally {
      this.setData({ exporting: false });
    }
  },
});
