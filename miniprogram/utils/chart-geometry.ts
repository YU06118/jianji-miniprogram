export interface DonutSegment {
  startAngle: number;
  endAngle: number;
  ratio: number;
  value: number;
  color: string;
  label: string;
}

export const DONUT_START = -Math.PI / 2;

export function toDonutSegments(
  items: Array<{ value: number; color: string; label: string }>
): DonutSegment[] {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  if (total <= 0) return [];
  let cursor = DONUT_START;
  const segments: DonutSegment[] = [];
  items.forEach((item, index) => {
    const ratio = item.value / total;
    const startAngle = cursor;
    const endAngle =
      index === items.length - 1 ? DONUT_START + Math.PI * 2 : cursor + ratio * Math.PI * 2;
    segments.push({
      startAngle,
      endAngle,
      ratio,
      value: item.value,
      color: item.color,
      label: item.label,
    });
    cursor = endAngle;
  });
  return segments;
}

export interface BarDatum {
  label: string;
  value: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function toBars(
  values: number[],
  labels: string[],
  plotWidth: number,
  plotHeight: number,
  barRatio = 0.5
): BarDatum[] {
  if (values.length === 0) return [];
  const max = Math.max(...values, 1);
  const slot = plotWidth / values.length;
  const barWidth = slot * Math.min(Math.max(barRatio, 0.1), 1);
  return values.map((value, index) => {
    const height = (value / max) * plotHeight;
    const x = index * slot + (slot - barWidth) / 2;
    const y = plotHeight - height;
    return { label: labels[index] ?? '', value, x, y, width: barWidth, height };
  });
}

export function polarToXY(
  cx: number,
  cy: number,
  radius: number,
  angle: number
): { x: number; y: number } {
  return { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle) };
}
