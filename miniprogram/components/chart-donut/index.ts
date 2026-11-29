
import { DONUT_START, polarToXY, toDonutSegments } from '../../utils/chart-geometry';
import { TOKEN_DIVIDER, TOKEN_TEXT_1, TOKEN_TEXT_2 } from '../../utils/tokens';
import { raf, cancelRaf } from '../../utils/raf';

interface SegmentInput {
  value: number;
  color: string;
  label: string;
}

interface ChartDonutInstance {
  _rafId?: number;
  _canvasNode?: { node: WechatMiniprogram.Canvas; width: number; height: number };
}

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
    canvasId: 'donut-canvas',
  },
  observers: {
    'segments, centerValue'(): void {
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
      const self = this as unknown as ChartDonutInstance;
      if (self._rafId !== undefined) {
        cancelRaf(self._rafId);
        self._rafId = undefined;
      }
    },

    renderChart(): void {
      this.stopAnim();
      const self = this as unknown as ChartDonutInstance;
      const paint = (node: { node: WechatMiniprogram.Canvas; width: number; height: number }): void => {
        const canvas = node.node;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const dpr = wx.getWindowInfo ? wx.getWindowInfo().pixelRatio : 1;
        const width = node.width;
        const height = node.height;
        canvas.width = width * dpr;
        canvas.height = height * dpr;
        ctx.scale(dpr, dpr);
        let progress = 0;
        const animate = (): void => {
          this.draw(ctx, width, height, this.properties.segments as SegmentInput[], progress);
          if (progress < 1) {
            progress = Math.min(progress + 0.08, 1);
            self._rafId = raf(animate);
          } else {
            self._rafId = undefined;
          }
        };
        self._rafId = raf(animate);
      };

      if (self._canvasNode) {
        paint(self._canvasNode);
        return;
      }
      this.createSelectorQuery()
        .select('#donut-canvas')
        .fields({ node: true, size: true })
        .exec((res) => {
          const node = res[0] as { node: WechatMiniprogram.Canvas; width: number; height: number } | null;
          if (!node || !node.node) return;
          self._canvasNode = node;
          paint(node);
        });
    },

    draw(
      ctx: WechatMiniprogram.CanvasRenderingContext.CanvasRenderingContext2D,
      width: number,
      height: number,
      inputs: SegmentInput[],
      progress: number,
    ): void {
      const cx = width / 2;
      const cy = height / 2;
      const radius = Math.min(width, height) / 2 - 10;
      const lineWidth = Math.max(12, radius * 0.32);
      ctx.clearRect(0, 0, width, height);

      ctx.beginPath();
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      ctx.strokeStyle = this.properties.trackColor;
      ctx.lineWidth = lineWidth;
      ctx.stroke();

      const segments = toDonutSegments(inputs.map((s) => ({ value: s.value * progress, color: s.color, label: s.label })));
      segments.forEach((seg) => {
        ctx.beginPath();
        ctx.arc(cx, cy, radius, seg.startAngle, seg.endAngle);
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
        const mid = (seg.startAngle + seg.endAngle) / 2;
        const p = polarToXY(cx, cy, radius + lineWidth / 2, mid);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
        ctx.fillStyle = seg.color;
        ctx.fill();
      });
      void DONUT_START;
    },
  },
});
