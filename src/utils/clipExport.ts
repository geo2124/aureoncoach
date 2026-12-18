import { COURT_LENGTH_M, COURT_WIDTH_M, LEFT_HOOP, RIGHT_HOOP } from '../data/mockGame';
import { Frame, PlayerCoord, Possession, TeamAccount, TelestrationAnnotation } from '../types/aureon';
import {
  formatCoverageLabel,
  formatGameClock,
  formatOutcomeLabel,
  formatSetLabel,
  getContrastTextColor,
  getPlayerById,
  hexToRgba,
} from './analytics';
import { drawTelestrationAnnotations } from './telestration';
import type { ThemeMode } from '../context/ThemeContext';

function sanitizePart(val: string): string {
  return val.replace(/[^a-zA-Z0-9-]+/g, '_').replace(/^_+|_+$/g, '');
}

function pickSupportedMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: '', ext: 'mp4' };
  }
  const candidates: { mimeType: string; ext: string }[] = [
    { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
    { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) {
        return c;
      }
    } catch {
      // Continue checking fallbacks
    }
  }
  return { mimeType: '', ext: 'webm' };
}

function interpolateExportFrame(frames: Frame[], timeMs: number, ballHandlerId: string) {
  if (frames.length === 0) {
    return {
      t_ms: 0,
      ball: { x: 14, y: 7.5, z: 1 },
      players: [] as PlayerCoord[],
      closestDefenders: [] as { defender: PlayerCoord; distM: number; isHedgeAlert: boolean }[],
      ballHandler: undefined as PlayerCoord | undefined,
    };
  }

  const maxT = frames[frames.length - 1].t_ms;
  const clampedT = Math.max(0, Math.min(maxT, timeMs));

  let idx = 0;
  while (idx < frames.length - 2 && frames[idx + 1].t_ms <= clampedT) {
    idx++;
  }

  const f0 = frames[idx];
  const f1 = frames[Math.min(idx + 1, frames.length - 1)];
  const span = f1.t_ms - f0.t_ms;
  const alpha = span > 0 ? (clampedT - f0.t_ms) / span : 0;

  const ball = {
    x: f0.ball.x + (f1.ball.x - f0.ball.x) * alpha,
    y: f0.ball.y + (f1.ball.y - f0.ball.y) * alpha,
    z: f0.ball.z + (f1.ball.z - f0.ball.z) * alpha,
  };

  const players: PlayerCoord[] = f0.players.map((p0, i) => {
    const p1 = f1.players[i] ?? p0;
    return {
      ...p0,
      x: p0.x + (p1.x - p0.x) * alpha,
      y: p0.y + (p1.y - p0.y) * alpha,
    };
  });

  const ballHandler = players.find((p) => p.id === ballHandlerId);
  const closestDefenders = ballHandler
    ? players
        .filter((p) => p.team !== ballHandler.team)
        .map((defender) => {
          const distM = Math.hypot(defender.x - ballHandler.x, defender.y - ballHandler.y);
          return { defender, distM, isHedgeAlert: distM <= 1.2 };
        })
        .sort((a, b) => a.distM - b.distM)
        .slice(0, 2)
    : [];

  return { t_ms: clampedT, ball, players, closestDefenders, ballHandler };
}

function drawOffscreenCourtFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  possession: Possession,
  teamAccount: TeamAccount,
  timeMs: number,
  annotations: TelestrationAnnotation[] = [],
  theme: ThemeMode = 'dark'
): void {
  const isLight = theme === 'light';
  const headerH = 54;
  const footerH = 28;
  const stageH = height - headerH - footerH;

  // Outer canvas background
  ctx.fillStyle = isLight ? '#E2E8F0' : '#0E0F12';
  ctx.fillRect(0, 0, width, height);

  // Header strip
  ctx.fillStyle = isLight ? '#FFFFFF' : '#18191D';
  ctx.fillRect(0, 0, width, headerH);
  ctx.fillStyle = isLight ? '#B48A1E' : '#D4AF37';
  ctx.fillRect(0, headerH - 2, width, 2);

  const handler = getPlayerById(possession.ball_handler_id);
  ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = isLight ? '#B48A1E' : '#F3D06B';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(teamAccount.name.toUpperCase(), 24, 20);

  ctx.font = '500 13px "JetBrains Mono", monospace';
  ctx.fillStyle = isLight ? '#475569' : '#D1D5DB';
  ctx.fillText(
    `${possession.id}  ·  Q${possession.period} ${formatGameClock(possession.game_clock_ms)}  ·  ${formatSetLabel(possession.detected_set)} / ${formatCoverageLabel(possession.defensive_coverage)}  ·  #${handler?.number ?? '-'} ${handler?.name ?? ''}`,
    24,
    39
  );

  ctx.textAlign = 'right';
  ctx.font = '700 14px "JetBrains Mono", monospace';
  ctx.fillStyle =
    possession.points > 0
      ? possession.offense_team === 'OUR'
        ? isLight
          ? '#059669'
          : '#10B981'
        : isLight
          ? '#DC2626'
          : '#EF4444'
      : isLight
        ? '#0F172A'
        : '#E5E7EB';
  ctx.fillText(
    `${formatOutcomeLabel(possession.outcome)}${possession.points > 0 ? ` (+${possession.points})` : ''}`,
    width - 24,
    27
  );

  // Court projection
  const padM = 0.85;
  const worldW = COURT_LENGTH_M + padM * 2;
  const worldH = COURT_WIDTH_M + padM * 2;
  const scale = Math.min(width / worldW, stageH / worldH);
  const offsetX = (width - worldW * scale) / 2;
  const offsetY = headerH + (stageH - worldH * scale) / 2;

  const toX = (mx: number) => offsetX + (mx + padM) * scale;
  const toY = (my: number) => offsetY + (my + padM) * scale;
  const toR = (mr: number) => mr * scale;

  const courtLeft = toX(0);
  const courtTop = toY(0);
  const courtW = toR(COURT_LENGTH_M);
  const courtH = toR(COURT_WIDTH_M);

  const floorGrad = ctx.createLinearGradient(courtLeft, courtTop, courtLeft + courtW, courtTop + courtH);
  if (isLight) {
    floorGrad.addColorStop(0, '#F6F3EB');
    floorGrad.addColorStop(0.5, '#F1EDE2');
    floorGrad.addColorStop(1, '#F5F2E9');
  } else {
    floorGrad.addColorStop(0, '#16181E');
    floorGrad.addColorStop(0.5, '#191C22');
    floorGrad.addColorStop(1, '#15171D');
  }
  ctx.fillStyle = floorGrad;
  ctx.fillRect(courtLeft, courtTop, courtW, courtH);

  // Grain
  ctx.strokeStyle = isLight ? 'rgba(100,116,139,0.08)' : 'rgba(255,255,255,0.02)';
  ctx.lineWidth = 1;
  for (let yM = 1; yM < COURT_WIDTH_M; yM += 1) {
    ctx.beginPath();
    ctx.moveTo(courtLeft, toY(yM));
    ctx.lineTo(courtLeft + courtW, toY(yM));
    ctx.stroke();
  }

  // Paints
  const paintYTop = 7.5 - 2.45;
  const paintH = 4.9;
  const paintL = 5.8;
  ctx.fillStyle = hexToRgba(teamAccount.primaryColor, isLight ? 0.14 : 0.09);
  ctx.fillRect(toX(0), toY(paintYTop), toR(paintL), toR(paintH));
  ctx.fillRect(toX(COURT_LENGTH_M - paintL), toY(paintYTop), toR(paintL), toR(paintH));

  // Center watermark (active team code)
  const centerX = toX(14);
  const centerY = toY(7.5);
  ctx.save();
  ctx.beginPath();
  ctx.arc(centerX, centerY, toR(1.8), 0, Math.PI * 2);
  ctx.fillStyle = hexToRgba(teamAccount.primaryColor, isLight ? 0.12 : 0.09);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(centerX, centerY, toR(1.42), -0.4, Math.PI * 1.45);
  ctx.strokeStyle = hexToRgba(teamAccount.primaryColor, isLight ? 0.36 : 0.28);
  ctx.lineWidth = Math.max(1.5, toR(0.08));
  ctx.stroke();

  ctx.fillStyle = isLight ? 'rgba(15,23,42,0.24)' : 'rgba(255,255,255,0.22)';
  ctx.font = `800 ${Math.round(toR(0.9))}px "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(teamAccount.code.toUpperCase(), centerX, centerY + 1);
  ctx.restore();

  // Lines
  const lineStroke = isLight ? 'rgba(51,65,85,0.68)' : 'rgba(255,255,255,0.26)';
  ctx.strokeStyle = lineStroke;
  ctx.lineWidth = Math.max(1.4, toR(0.055));
  ctx.strokeRect(courtLeft, courtTop, courtW, courtH);

  ctx.beginPath();
  ctx.moveTo(centerX, courtTop);
  ctx.lineTo(centerX, courtTop + courtH);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(centerX, centerY, toR(1.8), 0, Math.PI * 2);
  ctx.stroke();

  const drawHalf = (isLeft: boolean) => {
    const hoopX = isLeft ? LEFT_HOOP.x : RIGHT_HOOP.x;
    const hoopY = 7.5;
    const ftX = isLeft ? paintL : COURT_LENGTH_M - paintL;
    const baseX = isLeft ? 0 : COURT_LENGTH_M;
    const dir = isLeft ? 1 : -1;

    ctx.strokeStyle = lineStroke;
    ctx.strokeRect(isLeft ? toX(0) : toX(COURT_LENGTH_M - paintL), toY(paintYTop), toR(paintL), toR(paintH));

    ctx.beginPath();
    ctx.arc(
      toX(ftX),
      toY(hoopY),
      toR(1.8),
      isLeft ? -Math.PI / 2 : Math.PI / 2,
      isLeft ? Math.PI / 2 : (Math.PI * 3) / 2
    );
    ctx.stroke();

    const cornerYTop = 0.9;
    const cornerYBot = COURT_WIDTH_M - 0.9;
    const cornerDy = hoopY - cornerYTop;
    const arcRadius = 6.75;
    const cornerDx = Math.sqrt(arcRadius * arcRadius - cornerDy * cornerDy);
    const joinX = hoopX + dir * cornerDx;
    const cornerAngle = Math.asin(cornerDy / arcRadius);

    ctx.beginPath();
    ctx.moveTo(toX(baseX), toY(cornerYTop));
    ctx.lineTo(toX(joinX), toY(cornerYTop));
    if (isLeft) {
      ctx.arc(toX(hoopX), toY(hoopY), toR(arcRadius), -cornerAngle, cornerAngle, false);
    } else {
      ctx.arc(toX(hoopX), toY(hoopY), toR(arcRadius), Math.PI + cornerAngle, Math.PI - cornerAngle, true);
    }
    ctx.lineTo(toX(baseX), toY(cornerYBot));
    ctx.stroke();

    ctx.strokeStyle = isLight ? 'rgba(180,138,30,0.65)' : 'rgba(212,175,55,0.38)';
    ctx.beginPath();
    ctx.arc(
      toX(hoopX),
      toY(hoopY),
      toR(1.25),
      isLeft ? -Math.PI / 2 : Math.PI / 2,
      isLeft ? Math.PI / 2 : (Math.PI * 3) / 2
    );
    ctx.stroke();

    const bbX = isLeft ? 1.2 : COURT_LENGTH_M - 1.2;
    ctx.strokeStyle = isLight ? '#334155' : 'rgba(255,255,255,0.58)';
    ctx.lineWidth = Math.max(2, toR(0.08));
    ctx.beginPath();
    ctx.moveTo(toX(bbX), toY(6.6));
    ctx.lineTo(toX(bbX), toY(8.4));
    ctx.stroke();

    ctx.strokeStyle = '#EA580C';
    ctx.lineWidth = Math.max(2, toR(0.07));
    ctx.beginPath();
    ctx.arc(toX(hoopX), toY(hoopY), Math.max(4, toR(0.24)), 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = Math.max(1.4, toR(0.055));
  };
  drawHalf(true);
  drawHalf(false);

  const liveState = interpolateExportFrame(possession.frames, timeMs, possession.ball_handler_id);
  const activeHedgeAlert = liveState.closestDefenders.some((d) => d.isHedgeAlert);

  // Trails
  if (possession.frames.length > 1) {
    const currentIdx = possession.frames.findIndex((fr) => fr.t_ms >= liveState.t_ms);
    const endIdx = currentIdx === -1 ? possession.frames.length - 1 : currentIdx;
    const startIdx = Math.max(0, endIdx - 14);
    if (endIdx > startIdx) {
      for (const pl of liveState.players) {
        const isBH = pl.id === possession.ball_handler_id;
        const isOur = pl.team === 'OUR';
        for (let k = startIdx; k < endIdx; k++) {
          const pA = possession.frames[k].players.find((p) => p.id === pl.id);
          const pB = possession.frames[k + 1].players.find((p) => p.id === pl.id);
          if (!pA || !pB) continue;
          const frac = (k - startIdx + 1) / (endIdx - startIdx);
          ctx.beginPath();
          ctx.moveTo(toX(pA.x), toY(pA.y));
          ctx.lineTo(toX(pB.x), toY(pB.y));
          if (isBH) {
            ctx.strokeStyle = isOur
              ? isLight
                ? `rgba(180,138,30,${(0.22 + frac * 0.62).toFixed(2)})`
                : `rgba(243,208,107,${(0.14 + frac * 0.56).toFixed(2)})`
              : isLight
                ? `rgba(30,41,59,${(0.2 + frac * 0.55).toFixed(2)})`
                : `rgba(255,255,255,${(0.14 + frac * 0.52).toFixed(2)})`;
            ctx.lineWidth = Math.max(2, toR(0.11 * frac));
          } else {
            ctx.strokeStyle = isOur
              ? isLight
                ? `rgba(180,138,30,${(0.08 + frac * 0.3).toFixed(2)})`
                : `rgba(212,175,55,${(0.06 + frac * 0.24).toFixed(2)})`
              : isLight
                ? `rgba(71,85,105,${(0.08 + frac * 0.26).toFixed(2)})`
                : `rgba(203,213,225,${(0.05 + frac * 0.18).toFixed(2)})`;
            ctx.lineWidth = Math.max(1.2, toR(0.065 * frac));
          }
          ctx.lineCap = 'round';
          ctx.stroke();
        }
      }
    }
  }

  // Hedge ring & spacing lines
  if (liveState.ballHandler) {
    const bhX = toX(liveState.ballHandler.x);
    const bhY = toY(liveState.ballHandler.y);
    ctx.save();
    ctx.beginPath();
    ctx.arc(bhX, bhY, toR(1.2), 0, Math.PI * 2);
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = activeHedgeAlert
      ? isLight
        ? 'rgba(220,38,38,0.88)'
        : 'rgba(239,68,68,0.8)'
      : isLight
        ? 'rgba(180,138,30,0.52)'
        : 'rgba(212,175,55,0.3)';
    ctx.lineWidth = activeHedgeAlert ? 2.2 : 1.3;
    ctx.stroke();
    ctx.restore();

    for (const item of liveState.closestDefenders) {
      const defX = toX(item.defender.x);
      const defY = toY(item.defender.y);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(bhX, bhY);
      ctx.lineTo(defX, defY);
      ctx.strokeStyle = item.isHedgeAlert
        ? isLight
          ? '#DC2626'
          : '#EF4444'
        : isLight
          ? 'rgba(180,138,30,0.82)'
          : 'rgba(243,208,107,0.58)';
      ctx.lineWidth = item.isHedgeAlert ? 2.6 : 1.6;
      ctx.setLineDash(item.isHedgeAlert ? [] : [6, 4]);
      ctx.stroke();

      const midX = (bhX + defX) / 2;
      const midY = (bhY + defY) / 2 - 12;
      const label = item.isHedgeAlert ? `${item.distM.toFixed(2)}m HEDGE` : `${item.distM.toFixed(2)}m`;
      ctx.font = '700 12px "JetBrains Mono", monospace';
      const boxW = ctx.measureText(label).width + 12;
      ctx.fillStyle = item.isHedgeAlert
        ? isLight
          ? '#DC2626'
          : 'rgba(239,68,68,0.92)'
        : isLight
          ? 'rgba(255,255,255,0.96)'
          : 'rgba(14,15,18,0.9)';
      ctx.beginPath();
      ctx.roundRect(midX - boxW / 2, midY - 9, boxW, 18, 4);
      ctx.fill();
      if (isLight && !item.isHedgeAlert) {
        ctx.strokeStyle = '#B48A1E';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.fillStyle = item.isHedgeAlert ? '#FFFFFF' : isLight ? '#0F172A' : '#F3D06B';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, midX, midY);
      ctx.restore();
    }
  }

  // Players
  const playerRadius = Math.max(12, toR(0.47));
  for (const p of liveState.players) {
    const px = toX(p.x);
    const py = toY(p.y);
    const isOur = p.team === 'OUR';
    const isBH = p.id === possession.ball_handler_id;

    ctx.beginPath();
    ctx.arc(px + 1.5, py + 3, playerRadius, 0, Math.PI * 2);
    ctx.fillStyle = isLight ? 'rgba(15,23,42,0.22)' : 'rgba(0,0,0,0.42)';
    ctx.fill();

    if (isBH) {
      ctx.beginPath();
      ctx.arc(px, py, playerRadius + 4.5, 0, Math.PI * 2);
      ctx.strokeStyle = isOur ? teamAccount.primaryColor : isLight ? '#0F172A' : '#FFFFFF';
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(px, py, playerRadius, 0, Math.PI * 2);
    ctx.fillStyle = isOur ? teamAccount.primaryColor : isLight ? '#FFFFFF' : '#E5E7EB';
    ctx.fill();
    ctx.strokeStyle = isOur
      ? isLight
        ? '#0F172A'
        : teamAccount.secondaryColor || '#FFFFFF'
      : isLight
        ? '#334155'
        : '#F8FAFC';
    ctx.lineWidth = isLight ? 1.8 : 1.6;
    ctx.stroke();

    ctx.fillStyle = isOur ? getContrastTextColor(teamAccount.primaryColor) : '#0F172A';
    ctx.font = `700 ${Math.round(playerRadius * 0.9)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(p.number), px, py + 1);
  }

  // Basketball with z shadow
  const bx = toX(liveState.ball.x);
  const by = toY(liveState.ball.y);
  const bz = Math.max(0, liveState.ball.z);
  const ballR = Math.max(6, toR(0.24) * (1 + bz * 0.08));

  ctx.beginPath();
  ctx.ellipse(
    bx + bz * 2.4,
    by + bz * 3.0,
    ballR * Math.max(0.55, 1 - bz * 0.09),
    ballR * Math.max(0.4, 0.72 - bz * 0.06),
    0,
    0,
    Math.PI * 2
  );
  ctx.fillStyle = isLight ? 'rgba(15,23,42,0.28)' : 'rgba(0,0,0,0.45)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(bx, by, ballR, 0, Math.PI * 2);
  ctx.fillStyle = '#F97316';
  ctx.fill();
  ctx.strokeStyle = '#431407';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Burn telestration annotations directly into exported MP4 frame
  if (annotations.length > 0) {
    drawTelestrationAnnotations(ctx, annotations, toX, toY, toR, theme);
  }

  // Footer strip
  ctx.fillStyle = isLight ? '#FFFFFF' : '#121318';
  ctx.fillRect(0, height - footerH, width, footerH);
  if (isLight) {
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(0, height - footerH, width, 1);
  }
  ctx.font = '500 11px "JetBrains Mono", monospace';
  ctx.fillStyle = isLight ? '#475569' : '#9CA3AF';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const maxT = possession.frames.length > 0 ? possession.frames[possession.frames.length - 1].t_ms : 6200;
  ctx.fillText(
    `Drive: ${possession.drive_direction}  ·  ${(liveState.t_ms / 1000).toFixed(1)}s / ${(maxT / 1000).toFixed(1)}s`,
    24,
    height - footerH / 2
  );

  ctx.textAlign = 'right';
  ctx.fillStyle = isLight ? '#B48A1E' : 'rgba(243,208,107,0.72)';
  ctx.font = '600 11px "DM Sans", sans-serif';
  ctx.fillText('Powered by Aureon Coach', width - 24, height - footerH / 2);
}

export async function exportPossessionMp4(
  possession: Possession,
  teamAccount: TeamAccount,
  onProgress?: (pct: number) => void,
  annotations: TelestrationAnnotation[] = [],
  theme: ThemeMode = 'dark'
): Promise<{ filename: string; mimeType: string }> {
  const width = 1280;
  const height = 720;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D export canvas.');
  }

  const maxT =
    possession.frames.length > 0 ? possession.frames[possession.frames.length - 1].t_ms : 4000;
  // Render smoothly across ~3.6 seconds real-time for fast, crisp downloads
  const exportDurationMs = Math.min(4200, Math.max(2400, maxT * 0.65));

  const { mimeType, ext } = pickSupportedMime();
  const baseName = `${sanitizePart(teamAccount.code)}_${sanitizePart(
    possession.detected_set
  )}_${sanitizePart(possession.defensive_coverage)}_${sanitizePart(possession.id)}`;
  const filename = `${baseName}.${ext}`;

  // Draw frame 0 before starting capture
  drawOffscreenCourtFrame(ctx, width, height, possession, teamAccount, 0, annotations, theme);

  if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
    throw new Error('Video recording is not supported in this browser.');
  }

  const stream = canvas.captureStream(30);
  const recorder = mimeType
    ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 3_500_000 })
    : new MediaRecorder(stream);

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const stopped = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
    };
    recorder.onerror = () => {
      reject(new Error('MediaRecorder encountered an error while rendering clip.'));
    };
  });

  recorder.start(100);

  const startWall = performance.now();
  await new Promise<void>((resolve) => {
    const step = (now: number) => {
      const elapsed = now - startWall;
      const frac = Math.min(1, elapsed / exportDurationMs);
      const simT = frac * maxT;

      drawOffscreenCourtFrame(ctx, width, height, possession, teamAccount, simT, annotations, theme);
      onProgress?.(Math.round(frac * 100));

      if (frac < 1) {
        requestAnimationFrame(step);
      } else {
        // Hold final frame slightly so players see outcome cleanly
        window.setTimeout(() => resolve(), 220);
      }
    };
    requestAnimationFrame(step);
  });

  recorder.stop();
  const blob = await stopped;
  stream.getTracks().forEach((t) => t.stop());

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);

  return { filename, mimeType: blob.type || mimeType };
}
