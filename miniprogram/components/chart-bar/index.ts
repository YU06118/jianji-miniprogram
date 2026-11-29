
import { toBars } from '../../utils/chart-geometry';
import { TOKEN_ACCENT, TOKEN_DIVIDER, TOKEN_EXPENSE, TOKEN_TEXT_3 } from '../../utils/tokens';
import { raf, cancelRaf } from '../../utils/raf';

interface BarInput {
  label: string;
  value: number;
}

interface ChartBarInstance {
  _rafId?: number;
  _canvasNode?: { node: WechatMiniprogram.Canvas; width: number; height: number };
}

Component({
  properties: {
    bars: { type: Array, value: [] },
    barColor: { type: String, value: TOKEN_ACCENT },
    highlightColor: { type: String, value: TOKEN_EXPENSE },
    labelColor: { type: String, value: TOKEN_TEXT_3 },
    gridColor: { type: String, value: TOKEN_DIVIDER },
    highlightThreshold: { type: Number, value: 0 },
  },
  data: {
    fallbackBars: [] as Array<{ label: string; heightPercent: number; highlight: boolean }>,
    canvasReady: false,
  },
  observers: {
    'bars, barColor'(): void {
      this.renderChart();
    },
  },
  lifetimes: {
    ready(): void {
      this.renderChart();
    },
    detached(): void {
      this.stopAnim();
    },
  },
  pageLifetimes: {
    hide(): void {
      this.stopAnim();
    },
    show(): void {
      this.renderChart();
    },
  },
  methods: {
    stopAnim(): void {
      const self = this as unknown as ChartBarInstance;
      if (self._rafId !== undefined) {
        cancelRaf(self._rafId);
        self._rafId = undefined;
      }
    },

    renderChart(): void {
      this.stopAnim();
      const inputs = this.properties.bars as BarInput[];
      const max = Math.max(...inputs.map((i) => i.value), 1);
      this.setData({
        fallbackBars: inputs.map((i) => ({
          label: i.label,
          heightPercent: Math.round((i.value / max) * 100),
          highlight: this.properties.highlightThreshold > 0 && i.value >= this.properties.highlightThreshold,
        })),
      });

      const self = this as unknown as ChartBarInstance;
      const paint = (node: { node: WechatMiniprogram.Canvas; width: number; height: number }): void => {
          const canvas = node.node;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            this.setData({ canvasReady: false });
            return;
          }
          this.setData({ canvasReady: true });
          const dpr = wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 1;
          const width = node.width;
          const height = node.height;
          canvas.width = width * dpr;
          canvas.height = height * dpr;
          ctx.scale(dpr, dpr);

          const plotTop = 8;
          const plotHeight = height - 28;
          const bars = toBars(inputs.map((i) => i.value), inputs.map((i) => i.label), width, plotHeight, 0.5);
          ctx.clearRect(0, 0, width, height);

          ctx.strokeStyle = this.properties.gridColor;
          ctx.lineWidth = 1;
          [0.25, 0.5, 0.75].forEach((p) => {
            const y = plotTop + plotHeight * p;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(width, y);
            ctx.stroke();
          });

          const animate = (progress: number): void => {
            ctx.clearRect(0, 0, width, height);
            [0.25, 0.5, 0.75].forEach((p) => {
              const y = plotTop + plotHeight * p;
              ctx.beginPath();
              ctx.moveTo(0, y);
              ctx.lineTo(width, y);
              ctx.strokeStyle = this.properties.gridColor;
              ctx.stroke();
            });
            bars.forEach((bar) => {
              const h = bar.height * progress;
              const highlight =
                this.properties.highlightThreshold > 0 && bar.value >= this.properties.highlightThreshold;
              ctx.fillStyle = highlight ? this.properties.highlightColor : this.properties.barColor;
              ctx.fillRect(bar.x, plotTop + bar.y + (bar.height - h), bar.width, h);
              ctx.fillStyle = this.properties.labelColor;
              ctx.font = '10px sans-serif';
              ctx.textAlign = 'center';
              ctx.fillText(bar.label, bar.x + bar.width / 2, height - 6);
            });
            if (progress < 1) {
              self._rafId = raf(() => animate(Math.min(progress + 0.08, 1)));
            } else {
              self._rafId = undefined;
            }
          };
          self._rafId = raf(() => animate(0.08));
      };

      if (self._canvasNode) {
        paint(self._canvasNode);
        return;
      }
      this.createSelectorQuery()
        .select('#bar-canvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          const node = res[0] as { node: WechatMiniprogram.Canvas; width: number; height: number } | null;
          if (!node || !node.node) {
            this.setData({ canvasReady: false });
            return;
          }
          self._canvasNode = node;
          paint(node);
        });
    },
  },
});
