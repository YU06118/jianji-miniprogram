import { toBars } from '../../utils/chart-geometry';
import { getReduceMotion } from '../../utils/motion';
import { TOKEN_ACCENT, TOKEN_DIVIDER, TOKEN_EXPENSE, TOKEN_TEXT_3 } from '../../utils/tokens';
import { raf, cancelRaf } from '../../utils/raf';

interface BarInput {
  label: string;
  value: number;
}

interface CanvasNode {
  node: WechatMiniprogram.Canvas;
  width: number;
  height: number;
}

interface FallbackBar {
  key: string;
  label: string;
  heightPercent: number;
  color: string;
}

interface ChartBarInstance {
  _rafId?: number;
  _canvasNode?: CanvasNode;
  _retry?: number;
  _detached?: boolean;
}

const GRID_RATIOS = [0.25, 0.5, 0.75];
const PLOT_TOP = 8;
const LABEL_BAND = 28;
const MAX_QUERY_RETRY = 3;
const ANIMATION_MS = 480;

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
    fallbackBars: [] as FallbackBar[],
    canvasReady: false,
  },
  observers: {
    'bars, barColor, highlightColor, labelColor, gridColor, highlightThreshold'(): void {
      this.renderChart();
    },
  },
  lifetimes: {
    ready(): void {
      this.renderChart();
    },
    detached(): void {
      const self = this as unknown as ChartBarInstance;
      self._detached = true;
      self._canvasNode = undefined;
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

    isHighlight(value: number): boolean {
      const threshold = this.properties.highlightThreshold;
      return threshold > 0 && value >= threshold;
    },

    renderChart(): void {
      this.stopAnim();
      const inputs = this.properties.bars as BarInput[];
      const max = Math.max(...inputs.map((i) => i.value), 1);
      this.setData({
        fallbackBars: inputs.map((item, index) => ({
          key: `bar-${index}`,
          label: item.label,
          heightPercent: Math.max(Math.round((item.value / max) * 100), item.value > 0 ? 2 : 0),
          color: this.isHighlight(item.value)
            ? this.properties.highlightColor
            : this.properties.barColor,
        })),
      });

      const self = this as unknown as ChartBarInstance;
      if (self._canvasNode) {
        this.paint(self._canvasNode, inputs);
        return;
      }
      this.queryCanvas();
    },

    queryCanvas(): void {
      const self = this as unknown as ChartBarInstance;
      this.createSelectorQuery()
        .select('#bar-canvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          if (self._detached) return;
          const node = res[0] as CanvasNode | null;
          if (!node || !node.node) {
            this.setData({ canvasReady: false });
            return;
          }
          // 布局未完成时尺寸为 0，不能缓存，稍后重查
          if (!node.width || !node.height) {
            const retry = self._retry ?? 0;
            if (retry < MAX_QUERY_RETRY) {
              self._retry = retry + 1;
              wx.nextTick(() => this.queryCanvas());
              return;
            }
            this.setData({ canvasReady: false });
            return;
          }
          self._retry = 0;
          self._canvasNode = node;
          this.paint(node, this.properties.bars as BarInput[]);
        });
    },

    paint(node: CanvasNode, inputs: BarInput[]): void {
      const self = this as unknown as ChartBarInstance;
      const canvas = node.node;
      const width = node.width;
      const height = node.height;
      if (width <= 0 || height <= 0) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        self._canvasNode = undefined;
        this.setData({ canvasReady: false });
        return;
      }
      this.setData({ canvasReady: true });
      const dpr = wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 1;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.scale(dpr, dpr);

      const plotHeight = Math.max(height - LABEL_BAND, 1);
      const bars = toBars(
        inputs.map((i) => i.value),
        inputs.map((i) => i.label),
        width,
        plotHeight,
        0.5
      );
      const gridColor = this.properties.gridColor;
      const labelColor = this.properties.labelColor;

      const draw = (progress: number): void => {
        ctx.clearRect(0, 0, width, height);
        ctx.strokeStyle = gridColor;
        ctx.lineWidth = 1;
        GRID_RATIOS.forEach((p) => {
          const y = PLOT_TOP + plotHeight * p;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(width, y);
          ctx.stroke();
        });
        ctx.textAlign = 'center';
        ctx.font = '10px sans-serif';
        bars.forEach((bar) => {
          const h = bar.height * progress;
          ctx.fillStyle = this.isHighlight(bar.value)
            ? this.properties.highlightColor
            : this.properties.barColor;
          ctx.fillRect(bar.x, PLOT_TOP + bar.y + (bar.height - h), bar.width, h);
          ctx.fillStyle = labelColor;
          ctx.fillText(bar.label, bar.x + bar.width / 2, height - 6);
        });
      };

      if (getReduceMotion()) {
        draw(1);
        self._rafId = undefined;
        return;
      }

      const startTime = Date.now();
      const animate = (): void => {
        const progress = Math.min((Date.now() - startTime) / ANIMATION_MS, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        draw(eased);
        if (progress < 1) {
          self._rafId = raf(animate);
        } else {
          self._rafId = undefined;
        }
      };
      self._rafId = raf(animate);
    },
  },
});
