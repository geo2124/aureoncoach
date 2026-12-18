import { TelestrationAnnotation } from '../types/aureon';
import type { ThemeMode } from '../context/ThemeContext';

function resolveAnnotationColor(color: string, theme: ThemeMode): string {
  if (theme === 'dark') return color;
  const upper = color.toUpperCase();
  if (upper === '#F3D06B' || upper === '#D4AF37') return '#B48A1E';
  if (upper === '#38BDF8') return '#0284C7';
  if (upper === '#EF4444') return '#DC2626';
  return color;
}

export function drawTelestrationAnnotations(
  ctx: CanvasRenderingContext2D,
  annotations: TelestrationAnnotation[],
  toX: (mx: number) => number,
  toY: (my: number) => number,
  toR: (mr: number) => number,
  theme: ThemeMode = 'dark'
): void {
  if (annotations.length === 0) return;

  for (const ann of annotations) {
    const x1 = toX(ann.x1);
    const y1 = toY(ann.y1);
    const x2 = toX(ann.x2);
    const y2 = toY(ann.y2);
    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.hypot(dx, dy);
    const strokeColor = resolveAnnotationColor(ann.color, theme);

    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.fillStyle = strokeColor;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (ann.tool === 'solid_arrow' || ann.tool === 'dashed_arrow') {
      if (dist < 4) {
        ctx.restore();
        continue;
      }
      const lineW = Math.max(2.6, toR(0.11));
      ctx.lineWidth = lineW;
      if (ann.tool === 'dashed_arrow') {
        ctx.setLineDash([Math.max(7, toR(0.26)), Math.max(5, toR(0.18))]);
      }

      const angle = Math.atan2(dy, dx);
      const headLen = Math.max(10, toR(0.42));
      const shaftEndX = x2 - Math.cos(angle) * (headLen * 0.65);
      const shaftEndY = y2 - Math.sin(angle) * (headLen * 0.65);

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(shaftEndX, shaftEndY);
      ctx.stroke();

      // Solid arrowhead
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle - Math.PI / 6),
        y2 - headLen * Math.sin(angle - Math.PI / 6)
      );
      ctx.lineTo(
        x2 - headLen * Math.cos(angle + Math.PI / 6),
        y2 - headLen * Math.sin(angle + Math.PI / 6)
      );
      ctx.closePath();
      ctx.fill();
    } else if (ann.tool === 'screen_tbar') {
      if (dist < 4) {
        ctx.restore();
        continue;
      }
      const lineW = Math.max(2.8, toR(0.12));
      ctx.lineWidth = lineW;

      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      // Perpendicular T-Bar at (x2, y2)
      const angle = Math.atan2(dy, dx);
      const perpAngle = angle + Math.PI / 2;
      const barHalf = Math.max(10, toR(0.45));

      ctx.lineWidth = lineW * 1.25;
      ctx.beginPath();
      ctx.moveTo(x2 - Math.cos(perpAngle) * barHalf, y2 - Math.sin(perpAngle) * barHalf);
      ctx.lineTo(x2 + Math.cos(perpAngle) * barHalf, y2 + Math.sin(perpAngle) * barHalf);
      ctx.stroke();
    } else if (ann.tool === 'spotlight') {
      const r = Math.max(toR(0.85), Math.min(toR(2.6), dist > 6 ? dist : toR(1.05)));
      // Outer soft radial glow
      const grad = ctx.createRadialGradient(x1, y1, r * 0.2, x1, y1, r);
      if (theme === 'light') {
        grad.addColorStop(0, 'rgba(180, 138, 30, 0.24)');
        grad.addColorStop(0.7, 'rgba(180, 138, 30, 0.12)');
        grad.addColorStop(1, 'rgba(180, 138, 30, 0.0)');
      } else {
        grad.addColorStop(0, 'rgba(243, 208, 107, 0.24)');
        grad.addColorStop(0.7, 'rgba(212, 175, 55, 0.14)');
        grad.addColorStop(1, 'rgba(212, 175, 55, 0.0)');
      }
      ctx.beginPath();
      ctx.arc(x1, y1, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();

      // Crisp ring + dashed outer orbit
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = Math.max(2.2, toR(0.09));
      ctx.beginPath();
      ctx.arc(x1, y1, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.setLineDash([5, 4]);
      ctx.lineWidth = Math.max(1.2, toR(0.05));
      ctx.beginPath();
      ctx.arc(x1, y1, r + Math.max(4, toR(0.16)), 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.restore();
  }
}
