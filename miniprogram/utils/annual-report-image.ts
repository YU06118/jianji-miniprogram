import type { AnnualReport } from '../services/annual-report.service';
import { formatYuan } from './money';
import {
  TOKEN_ACCENT,
  TOKEN_BG_DARK,
  TOKEN_CARD_DARK,
  TOKEN_DIVIDER,
  TOKEN_EXPENSE,
  TOKEN_INCOME,
  TOKEN_TEXT_1,
  TOKEN_TEXT_2,
  TOKEN_TEXT_3,
} from './tokens';

export const POSTER_WIDTH = 750;
export const POSTER_HEIGHT = 1320;

export interface PosterContext {
  fillStyle: string;
  strokeStyle: string;
  font: string;
  textAlign: string;
  textBaseline: string;
  fillRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): void;
  closePath(): void;
  fill(): void;
  stroke(): void;
}

function roundRect(
  ctx: PosterContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function clipText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 1))}…`;
}

export function drawAnnualReportPoster(
  ctx: PosterContext,
  report: AnnualReport,
  accountNames: Readonly<Record<string, string>>
): void {
  const W = POSTER_WIDTH;
  const H = POSTER_HEIGHT;
  ctx.fillStyle = TOKEN_BG_DARK;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = TOKEN_ACCENT;
  ctx.fillRect(48, 56, 8, 44);
  ctx.fillStyle = TOKEN_TEXT_1;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText(`${report.year} 年度报告`, 76, 94);
  ctx.fillStyle = TOKEN_TEXT_3;
  ctx.font = '22px sans-serif';
  ctx.fillText('简记 · 轻量、克制，打开即记', 76, 132);

  ctx.fillStyle = TOKEN_CARD_DARK;
  roundRect(ctx, 48, 168, W - 96, 220, 28);
  ctx.fill();
  ctx.fillStyle = TOKEN_TEXT_3;
  ctx.font = '24px sans-serif';
  ctx.fillText('全年总支出', 84, 220);
  ctx.fillStyle = TOKEN_EXPENSE;
  ctx.font = 'bold 68px sans-serif';
  ctx.fillText(`¥${formatYuan(report.expenseInCents)}`, 84, 300);
  ctx.fillStyle = TOKEN_TEXT_2;
  ctx.font = '26px sans-serif';
  ctx.fillText(`收入 ¥${formatYuan(report.incomeInCents)}`, 84, 350);
  ctx.fillStyle = report.balanceInCents < 0 ? TOKEN_EXPENSE : TOKEN_INCOME;
  ctx.fillText(`结余 ¥${formatYuan(report.balanceInCents)}`, 420, 350);

  ctx.fillStyle = TOKEN_TEXT_2;
  ctx.font = '24px sans-serif';
  ctx.fillText(
    `记账 ${report.recordCount} 笔 · 活跃 ${report.activeDays} 天 · 月均支出 ¥${formatYuan(
      report.monthlyAverageExpenseInCents
    )}`,
    48,
    438
  );

  ctx.fillStyle = TOKEN_CARD_DARK;
  roundRect(ctx, 48, 470, W - 96, 330, 28);
  ctx.fill();
  ctx.fillStyle = TOKEN_TEXT_1;
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText('月度支出', 80, 520);
  const maxMonthly = Math.max(...report.monthly.map((m) => m.expenseInCents), 1);
  const chartX = 80;
  const chartY = 548;
  const chartW = W - 160;
  const chartH = 190;
  const slot = chartW / 12;
  const barW = 26;
  report.monthly.forEach((item, index) => {
    const height = item.expenseInCents > 0 ? (item.expenseInCents / maxMonthly) * chartH : 0;
    const x = chartX + slot * index + (slot - barW) / 2;
    ctx.fillStyle =
      item.expenseInCents === maxMonthly && item.expenseInCents > 0 ? TOKEN_EXPENSE : TOKEN_ACCENT;
    ctx.fillRect(
      x,
      chartY + chartH - height,
      barW,
      Math.max(height, item.expenseInCents > 0 ? 4 : 0)
    );
    ctx.fillStyle = TOKEN_TEXT_3;
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`${item.month}`, x + barW / 2, chartY + chartH + 30);
  });
  ctx.textAlign = 'left';

  ctx.fillStyle = TOKEN_CARD_DARK;
  roundRect(ctx, 48, 830, W - 96, 260, 28);
  ctx.fill();
  ctx.fillStyle = TOKEN_TEXT_1;
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText('支出分类 TOP', 80, 880);
  if (report.topCategories.length === 0) {
    ctx.fillStyle = TOKEN_TEXT_3;
    ctx.font = '24px sans-serif';
    ctx.fillText('这一年还没有支出', 80, 940);
  } else {
    report.topCategories.slice(0, 4).forEach((item, index) => {
      const y = 932 + index * 38;
      ctx.fillStyle = item.color;
      ctx.fillRect(80, y - 18, 14, 14);
      ctx.fillStyle = TOKEN_TEXT_1;
      ctx.font = '24px sans-serif';
      ctx.fillText(clipText(item.name, 10), 108, y - 4);
      ctx.fillStyle = TOKEN_TEXT_2;
      ctx.font = '22px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(
        `${Math.round(item.ratio * 100)}%  ¥${formatYuan(item.amountInCents)}`,
        W - 80,
        y - 4
      );
      ctx.textAlign = 'left';
    });
  }

  ctx.fillStyle = TOKEN_CARD_DARK;
  roundRect(ctx, 48, 1120, W - 96, 120, 28);
  ctx.fill();
  ctx.fillStyle = TOKEN_TEXT_3;
  ctx.font = '22px sans-serif';
  ctx.fillText('最常去的一笔', 80, 1160);
  ctx.fillStyle = TOKEN_TEXT_1;
  ctx.font = '26px sans-serif';
  if (report.maxExpenseDay) {
    const top = report.topRecords[0];
    const name = top ? clipText(accountNames[top.accountId] ?? '未分类', 8) : '支出';
    ctx.fillText(
      `${report.maxExpenseDay.date} · ${name} · ¥${formatYuan(report.maxExpenseDay.expenseInCents)}`,
      80,
      1204
    );
  } else {
    ctx.fillText('暂无支出记录', 80, 1204);
  }

  ctx.fillStyle = TOKEN_DIVIDER;
  ctx.fillRect(48, 1268, W - 96, 1);
  ctx.fillStyle = TOKEN_TEXT_3;
  ctx.font = '20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('数据仅保存在本机 · 由简记生成', W / 2, 1300);
}
