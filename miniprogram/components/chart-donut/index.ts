import { DONUT_START, polarToXY, toDonutSegments } from '../../utils/chart-geometry';
import { getReduceMotion } from '../../utils/motion';
import { TOKEN_DIVIDER, TOKEN_TEXT_1, TOKEN_TEXT_2 } from '../../utils/tokens';
import { raf, cancelRaf } from '../../utils/raf';

interface SegmentInput {
  value: number;
  color: string;
  label: string;
}

interface CanvasNode {
  node: WechatMiniprogram.Canvas;
  width: number;
  height: number;
}

interface FallbackSegment {
  key: string;
  label: string;
  percent: number;
  color: string;
}

interface ChartDonutInstance {
  _rafId?: number;
  _canvasNode?: CanvasNode;
  _retry?: number;
  _detached?: boolean;
}

const DOT_RADIUS = 2;
const MAX_QUERY_RETRY = 3;
const ANIMATION_MS = 520;

Component({
  properties: {
    segments: { type: Array, value: [] },
    centerLabel: { type: String, value: '' },
    centerValue: { type: String, value: '' },
    trackColor: { type: String, value: TOKEN_DIVIDER },
    textColor: { type: String, value: TOKEN_TEXT_1 },
    textSubColor: { type: String, value: TOKEN_TEXT_2 },
  },
  data: {
    canvasReady: true,
    fallbackSegments: [] as FallbackSegment[],
  },
  observers: {
    'segments, centerLabel, centerValue, trackColor, textColor, textSubColor'(): void {
      this.renderChart();
    },
  },
  lifetimes: {
    ready(): void {
      this.renderChart();
    },
    detached(): void {
      const self = this as unknown as ChartDonutInstance;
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
      const self = this as unknown as ChartDonutInstance;
      if (self._rafId !== undefined) {
        cancelRaf(self._rafId);
        self._rafId = undefined;
      }
    },

    renderChart(): void {
      this.stopAnim();
      this.updateFallback();
      if (!this.data.canvasReady) return;
      const self = this as unknown as ChartDonutInstance;
      if (self._canvasNode) {
        this.paint(self._canvasNode);
        return;
      }
      this.queryCanvas();
    },

    updateFallback(): void {
      const inputs = this.properties.segments as SegmentInput[];
      const total = inputs.reduce((sum, item) => sum + item.value, 0);
      this.setData({
        fallbackSegments: inputs
          .filter((item) => item.value > 0)
          .map((item, index) => ({
            key: `seg-${index}`,
            label: item.label,
            percent: total > 0 ? Math.round((item.value / total) * 100) : 0,
            color: item.color,
          })),
      });
    },

    queryCanvas(): void {
      const self = this as unknown as ChartDonutInstance;
      this.createSelectorQuery()
        .select('#donut-canvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          if (self._detached) return;
          const node = res[0] as CanvasNode | null;
          if (!node || !node.node) {
            self._canvasNode = undefined;
            this.setData({ canvasReady: false });
            return;
          }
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
          this.paint(node);
        });
    },

    paint(node: CanvasNode): void {
      const self = this as unknown as ChartDonutInstance;
      const canvas = node.node;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        self._canvasNode = undefined;
        this.setData({ canvasReady: false });
        return;
      }
      const width = node.width;
      const height = node.height;
      if (width <= 0 || height <= 0) return;
      const dpr = wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 1;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.scale(dpr, dpr);
      const inputs = this.properties.segments as SegmentInput[];
      if (getReduceMotion()) {
        this.draw(ctx, width, height, inputs, 1);
        self._rafId = undefined;
        return;
      }
      const startTime = Date.now();
      const animate = (): void => {
        const progress = Math.min((Date.now() - startTime) / ANIMATION_MS, 1);
        const eased = 1 - Math.pow(1 - progress, 3);
        this.draw(ctx, width, height, inputs, eased);
        if (progress < 1) {
          self._rafId = raf(animate);
        } else {
          self._rafId = undefined;
        }
      };
      self._rafId = raf(animate);
    },

    draw(
      ctx: WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D,
      width: number,
      height: number,
      inputs: SegmentInput[],
      progress: number
    ): void {
      const half = Math.min(width, height) / 2;
      // 先定线宽再反推半径，保证描边外沿与端点圆点都落在画布内
      const lineWidth = Math.min(Math.max(half * 0.28, 8), half * 0.5);
      const radius = Math.max(half - lineWidth / 2 - DOT_RADIUS, lineWidth);
      const cx = width / 2;
      const cy = height / 2;
      ctx.clearRect(0, 0, width, height);

      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = this.properties.trackColor;
      ctx.lineWidth = lineWidth;
      ctx.stroke();

      const segments = toDonutSegments(
        inputs.map((s) => ({ value: s.value, color: s.color, label: s.label }))
      );
      const sweepEnd = DONUT_START + Math.PI * 2 * progress;
      segments.forEach((seg) => {
        const end = Math.min(seg.endAngle, sweepEnd);
        if (end <= seg.startAngle) return;
        ctx.beginPath();
        ctx.arc(cx, cy, radius, seg.startAngle, end);
        ctx.strokeStyle = seg.color;
        ctx.lineWidth = lineWidth;
        ctx.lineCap = 'butt';
        ctx.stroke();
      });

      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = this.properties.textSubColor;
      ctx.font = '12px sans-serif';
      ctx.fillText(this.properties.centerLabel, cx, cy - 12);
      ctx.fillStyle = this.properties.textColor;
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(this.properties.centerValue, cx, cy + 12);

      segments.forEach((seg) => {
        if (seg.endAngle > sweepEnd) return;
        const mid = (seg.startAngle + seg.endAngle) / 2;
        const p = polarToXY(cx, cy, radius + lineWidth / 2 - DOT_RADIUS, mid);
        ctx.beginPath();
        ctx.arc(p.x, p.y, DOT_RADIUS, 0, Math.PI * 2);
        ctx.fillStyle = seg.color;
        ctx.fill();
      });
    },
  },
});
