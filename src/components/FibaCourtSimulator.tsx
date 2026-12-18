import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Maximize2,
  Minimize2,
  Activity,
  GitCommitHorizontal,
} from 'lucide-react';
import { COURT_LENGTH_M, COURT_WIDTH_M, DEFAULT_TEAM_ACCOUNTS, LEFT_HOOP, RIGHT_HOOP } from '../data/mockGame';
import { Frame, PlayerCoord, Possession, TeamAccount } from '../types/aureon';
import {
  formatCoverageLabel,
  formatGameClock,
  formatOutcomeLabel,
  formatSetLabel,
  formatShotClock,
  getContrastTextColor,
  getPlayerById,
  hexToRgba,
} from '../utils/analytics';

interface FibaCourtSimulatorProps {
  possession: Possession;
  teamAccount?: TeamAccount;
  autoPlay?: boolean;
  compact?: boolean;
  loop?: boolean;
  forceCamera?: 'full' | 'half';
  seekToMs?: number | null;
  seekToken?: number;
  liveShotClockOverrideMs?: number | null;
  liveGameClockOverrideMs?: number | null;
  onClipComplete?: () => void;
  onPrevPossession?: () => void;
  onNextPossession?: () => void;
  possessionIndex?: number;
  totalPossessions?: number;
  canvasHeaderSlot?: React.ReactNode;
}

type PlaybackSpeed = 0.5 | 1 | 2;
type CourtCamera = 'full' | 'half';

interface InterpolatedState {
  t_ms: number;
  ball: { x: number; y: number; z: number };
  players: PlayerCoord[];
  closestDefenders: { defender: PlayerCoord; distM: number; isHedgeAlert: boolean }[];
  ballHandler: PlayerCoord | undefined;
}

function interpolateFrame(frames: Frame[], timeMs: number, ballHandlerId: string): InterpolatedState {
  if (frames.length === 0) {
    return { t_ms: 0, ball: { x: 14, y: 7.5, z: 1 }, players: [], closestDefenders: [], ballHandler: undefined };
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
          return {
            defender,
            distM,
            isHedgeAlert: distM <= 1.2,
          };
        })
        .sort((a, b) => a.distM - b.distM)
        .slice(0, 2)
    : [];

  return { t_ms: clampedT, ball, players, closestDefenders, ballHandler };
}

export const FibaCourtSimulator: React.FC<FibaCourtSimulatorProps> = ({
  possession,
  teamAccount = DEFAULT_TEAM_ACCOUNTS[0],
  autoPlay = false,
  compact = false,
  loop = true,
  forceCamera,
  seekToMs = null,
  seekToken = 0,
  liveShotClockOverrideMs = null,
  liveGameClockOverrideMs = null,
  onClipComplete,
  onPrevPossession,
  onNextPossession,
  possessionIndex,
  totalPossessions,
  canvasHeaderSlot,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onClipCompleteRef = useRef(onClipComplete);
  onClipCompleteRef.current = onClipComplete;
  const completedFiredRef = useRef<boolean>(false);

  const maxTimeMs = useMemo(() => {
    const frames = possession.frames;
    return frames.length > 0 ? frames[frames.length - 1].t_ms : 6200;
  }, [possession]);

  const [isPlaying, setIsPlaying] = useState<boolean>(autoPlay);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [currentTimeMs, setCurrentTimeMs] = useState<number>(0);
  const [showTrails, setShowTrails] = useState<boolean>(true);
  const [showSpacing, setShowSpacing] = useState<boolean>(true);
  const [camera, setCamera] = useState<CourtCamera>(forceCamera ?? 'full');
  const [canvasWidth, setCanvasWidth] = useState<number>(800);

  useEffect(() => {
    if (forceCamera) setCamera(forceCamera);
  }, [forceCamera]);

  // Reset playback clock when switching possessions
  useEffect(() => {
    completedFiredRef.current = false;
    setCurrentTimeMs(0);
    setIsPlaying(autoPlay);
  }, [possession.id, autoPlay]);

  // Jump directly to a specific timestamp (e.g., broken rule moment)
  useEffect(() => {
    if (typeof seekToMs === 'number' && seekToken > 0) {
      completedFiredRef.current = false;
      setCurrentTimeMs(Math.max(0, Math.min(maxTimeMs, seekToMs)));
      setIsPlaying(false);
    }
  }, [seekToMs, seekToken, maxTimeMs]);

  // Keep canvas crisp on resize
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) setCanvasWidth(w);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Animation loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(now - lastTs, 80);
      lastTs = now;
      setCurrentTimeMs((prev) => {
        const next = prev + dt * speed;
        if (next >= maxTimeMs) {
          if (!loop && onClipCompleteRef.current) {
            if (!completedFiredRef.current) {
              completedFiredRef.current = true;
              window.setTimeout(() => onClipCompleteRef.current?.(), 0);
            }
            return maxTimeMs;
          }
          return 0; // Loop smoothly during tactical review
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed, maxTimeMs, loop]);

  const liveState = useMemo(
    () => interpolateFrame(possession.frames, currentTimeMs, possession.ball_handler_id),
    [possession.frames, currentTimeMs, possession.ball_handler_id]
  );

  const activeHedgeAlert = liveState.closestDefenders.some((d) => d.isHedgeAlert);
  const nearestDefender = liveState.closestDefenders[0];
  const ballHandlerMeta = getPlayerById(possession.ball_handler_id);

  // Render high-DPI 28m x 15m FIBA court + players + trails + spacing on Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    // Viewport window in court meters
    const padM = 0.85;
    let viewMinX = -padM;
    let viewMaxX = COURT_LENGTH_M + padM;
    const viewMinY = -padM;
    const viewMaxY = COURT_WIDTH_M + padM;

    if (camera === 'half') {
      if (possession.offense_team === 'OUR') {
        viewMinX = 12.2;
        viewMaxX = COURT_LENGTH_M + padM;
      } else {
        viewMinX = -padM;
        viewMaxX = 15.8;
      }
    }

    const worldW = viewMaxX - viewMinX;
    const worldH = viewMaxY - viewMinY;
    const aspect = worldW / worldH;

    const cssW = Math.max(280, canvasWidth);
    const cssH = Math.round(cssW / aspect);

    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const scale = cssW / worldW;
    const toX = (mx: number) => (mx - viewMinX) * scale;
    const toY = (my: number) => (my - viewMinY) * scale;
    const toR = (mr: number) => mr * scale;

    // 1. Outer Apron (Matte Obsidian)
    ctx.fillStyle = '#0E0F12';
    ctx.fillRect(0, 0, cssW, cssH);

    // 2. Playing Court Surface (Deep Charcoal with subtle hardwood plank sheen)
    const courtLeft = toX(0);
    const courtTop = toY(0);
    const courtW = toR(COURT_LENGTH_M);
    const courtH = toR(COURT_WIDTH_M);

    const floorGrad = ctx.createLinearGradient(courtLeft, courtTop, courtLeft + courtW, courtTop + courtH);
    floorGrad.addColorStop(0, '#16181E');
    floorGrad.addColorStop(0.5, '#191C22');
    floorGrad.addColorStop(1, '#15171D');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(courtLeft, courtTop, courtW, courtH);

    // Subtle horizontal floor grain lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.018)';
    ctx.lineWidth = 1;
    for (let yM = 1; yM < COURT_WIDTH_M; yM += 1) {
      ctx.beginPath();
      ctx.moveTo(courtLeft, toY(yM));
      ctx.lineTo(courtLeft + courtW, toY(yM));
      ctx.stroke();
    }

    // 3. FIBA Paint / Key Areas (5.80m x 4.90m)
    const paintYTop = 7.5 - 2.45; // 5.05m
    const paintH = 4.9;
    const paintL = 5.8;

    ctx.fillStyle = hexToRgba(teamAccount.primaryColor, 0.08);
    ctx.fillRect(toX(0), toY(paintYTop), toR(paintL), toR(paintH));
    ctx.fillRect(toX(COURT_LENGTH_M - paintL), toY(paintYTop), toR(paintL), toR(paintH));

    // Highlight active attacking half slightly
    const attackZoneX = possession.offense_team === 'OUR' ? toX(14) : toX(0);
    ctx.fillStyle = hexToRgba(teamAccount.primaryColor, 0.025);
    ctx.fillRect(attackZoneX, courtTop, toR(14), courtH);

    // 4. Active Team Account Center-Court Watermark (3-letter code, NOT Aureon)
    const centerX = toX(14);
    const centerY = toY(7.5);
    ctx.save();
    // Subtle center circle fill tinted with active team primary color
    ctx.beginPath();
    ctx.arc(centerX, centerY, toR(1.8), 0, Math.PI * 2);
    ctx.fillStyle = hexToRgba(teamAccount.primaryColor, 0.08);
    ctx.fill();

    // Stylized faint orbital ring in active team color
    ctx.beginPath();
    ctx.arc(centerX, centerY, toR(1.42), -0.4, Math.PI * 1.45);
    ctx.strokeStyle = hexToRgba(teamAccount.primaryColor, 0.25);
    ctx.lineWidth = Math.max(1.2, toR(0.08));
    ctx.stroke();

    // Team 3-letter code watermark
    ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.font = `800 ${Math.max(12, Math.round(toR(0.9)))}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(teamAccount.code.toUpperCase(), centerX, centerY + 0.5);
    ctx.restore();

    // 5. Crisp FIBA Court Lines
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = Math.max(1.2, toR(0.055));

    // Outer boundary
    ctx.strokeRect(courtLeft, courtTop, courtW, courtH);

    // Half-court line & center circle (r = 1.80m)
    ctx.beginPath();
    ctx.moveTo(centerX, courtTop);
    ctx.lineTo(centerX, courtTop + courtH);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(centerX, centerY, toR(1.8), 0, Math.PI * 2);
    ctx.stroke();

    // Draw both ends (left = +1 direction, right = -1 direction)
    const drawHalfMarkings = (isLeft: boolean) => {
      const hoopX = isLeft ? LEFT_HOOP.x : RIGHT_HOOP.x;
      const hoopY = 7.5;
      const ftX = isLeft ? paintL : COURT_LENGTH_M - paintL;
      const baseX = isLeft ? 0 : COURT_LENGTH_M;
      const dir = isLeft ? 1 : -1;

      // Paint rectangle
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
      ctx.strokeRect(
        isLeft ? toX(0) : toX(COURT_LENGTH_M - paintL),
        toY(paintYTop),
        toR(paintL),
        toR(paintH)
      );

      // Free-throw circle (solid outside paint, dashed inside)
      ctx.beginPath();
      ctx.arc(
        toX(ftX),
        toY(hoopY),
        toR(1.8),
        isLeft ? -Math.PI / 2 : Math.PI / 2,
        isLeft ? Math.PI / 2 : (Math.PI * 3) / 2
      );
      ctx.stroke();

      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.beginPath();
      ctx.arc(
        toX(ftX),
        toY(hoopY),
        toR(1.8),
        isLeft ? Math.PI / 2 : -Math.PI / 2,
        isLeft ? (Math.PI * 3) / 2 : Math.PI / 2
      );
      ctx.stroke();
      ctx.restore();

      // Official FIBA 6.75m 3-Point Line with 0.90m corner lines
      const cornerYTop = 0.9;
      const cornerYBot = COURT_WIDTH_M - 0.9;
      const cornerDy = hoopY - cornerYTop; // 6.60m
      const arcRadius = 6.75;
      const cornerDx = Math.sqrt(arcRadius * arcRadius - cornerDy * cornerDy); // ~1.415m
      const joinX = hoopX + dir * cornerDx;
      const cornerAngle = Math.asin(cornerDy / arcRadius);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.beginPath();
      // Top corner straight
      ctx.moveTo(toX(baseX), toY(cornerYTop));
      ctx.lineTo(toX(joinX), toY(cornerYTop));
      // 6.75m arc
      if (isLeft) {
        ctx.arc(toX(hoopX), toY(hoopY), toR(arcRadius), -cornerAngle, cornerAngle, false);
      } else {
        ctx.arc(
          toX(hoopX),
          toY(hoopY),
          toR(arcRadius),
          Math.PI + cornerAngle,
          Math.PI - cornerAngle,
          true
        );
      }
      // Bottom corner straight
      ctx.lineTo(toX(baseX), toY(cornerYBot));
      ctx.stroke();

      // Restricted area no-charge semicircle (1.25m)
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.35)';
      ctx.beginPath();
      ctx.arc(
        toX(hoopX),
        toY(hoopY),
        toR(1.25),
        isLeft ? -Math.PI / 2 : Math.PI / 2,
        isLeft ? Math.PI / 2 : (Math.PI * 3) / 2
      );
      ctx.stroke();

      // Backboard (1.20m from baseline, 1.80m wide)
      const bbX = isLeft ? 1.2 : COURT_LENGTH_M - 1.2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = Math.max(2, toR(0.08));
      ctx.beginPath();
      ctx.moveTo(toX(bbX), toY(6.6));
      ctx.lineTo(toX(bbX), toY(8.4));
      ctx.stroke();

      // Rim (0.225m radius)
      ctx.strokeStyle = '#F97316';
      ctx.lineWidth = Math.max(1.8, toR(0.07));
      ctx.beginPath();
      ctx.arc(toX(hoopX), toY(hoopY), Math.max(3.5, toR(0.24)), 0, Math.PI * 2);
      ctx.stroke();

      // Reset line width
      ctx.lineWidth = Math.max(1.2, toR(0.055));
    };

    drawHalfMarkings(true);
    drawHalfMarkings(false);

    // 6. Player Movement Trails (if toggled ON)
    if (showTrails && possession.frames.length > 1) {
      const currentIdx = possession.frames.findIndex((fr) => fr.t_ms >= liveState.t_ms);
      const endIdx = currentIdx === -1 ? possession.frames.length - 1 : currentIdx;
      const startIdx = Math.max(0, endIdx - 14);

      if (endIdx > startIdx) {
        const playerIds = liveState.players.map((p) => p.id);
        for (const pid of playerIds) {
          const isBH = pid === possession.ball_handler_id;
          const pSample = liveState.players.find((p) => p.id === pid);
          if (!pSample) continue;
          const isOur = pSample.team === 'OUR';

          // Draw tapered segments
          for (let k = startIdx; k < endIdx; k++) {
            const pA = possession.frames[k].players.find((p) => p.id === pid);
            const pB = possession.frames[k + 1].players.find((p) => p.id === pid);
            if (!pA || !pB) continue;
            const frac = (k - startIdx + 1) / (endIdx - startIdx);
            ctx.beginPath();
            ctx.moveTo(toX(pA.x), toY(pA.y));
            ctx.lineTo(toX(pB.x), toY(pB.y));
            if (isBH) {
              ctx.strokeStyle = isOur
                ? `rgba(243, 208, 107, ${(0.12 + frac * 0.58).toFixed(2)})`
                : `rgba(255, 255, 255, ${(0.12 + frac * 0.52).toFixed(2)})`;
              ctx.lineWidth = Math.max(1.8, toR(0.11 * frac));
            } else {
              ctx.strokeStyle = isOur
                ? `rgba(212, 175, 55, ${(0.05 + frac * 0.24).toFixed(2)})`
                : `rgba(203, 213, 225, ${(0.04 + frac * 0.18).toFixed(2)})`;
              ctx.lineWidth = Math.max(1, toR(0.065 * frac));
            }
            ctx.lineCap = 'round';
            ctx.stroke();
          }
        }
      }
    }

    // 7. Defensive Spacing Lines & <= 1.2m Hedge Alert Ring (if toggled ON)
    if (showSpacing && liveState.ballHandler) {
      const bh = liveState.ballHandler;
      const bhX = toX(bh.x);
      const bhY = toY(bh.y);

      // Draw subtle 1.2m hedge threshold ring around ball-handler
      ctx.save();
      ctx.beginPath();
      ctx.arc(bhX, bhY, toR(1.2), 0, Math.PI * 2);
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = activeHedgeAlert
        ? 'rgba(239, 68, 68, 0.72)'
        : 'rgba(212, 175, 55, 0.26)';
      ctx.lineWidth = activeHedgeAlert ? 1.8 : 1.1;
      ctx.stroke();
      if (activeHedgeAlert) {
        ctx.fillStyle = 'rgba(239, 68, 68, 0.08)';
        ctx.fill();
      }
      ctx.restore();

      for (const item of liveState.closestDefenders) {
        const defX = toX(item.defender.x);
        const defY = toY(item.defender.y);

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(bhX, bhY);
        ctx.lineTo(defX, defY);
        if (item.isHedgeAlert) {
          ctx.strokeStyle = '#EF4444';
          ctx.lineWidth = 2.4;
          ctx.setLineDash([]);
        } else {
          ctx.strokeStyle = 'rgba(243, 208, 107, 0.55)';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([5, 4]);
        }
        ctx.stroke();

        // Midpoint distance callout pill on canvas
        const midX = (bhX + defX) / 2;
        const midY = (bhY + defY) / 2 - 10;
        const label = item.isHedgeAlert
          ? `${item.distM.toFixed(2)}m HEDGE`
          : `${item.distM.toFixed(2)}m`;

        ctx.font = `600 ${Math.max(9, Math.round(toR(0.32)))}px "JetBrains Mono", monospace`;
        const metrics = ctx.measureText(label);
        const boxW = metrics.width + 10;
        const boxH = 16;

        ctx.fillStyle = item.isHedgeAlert ? 'rgba(239, 68, 68, 0.92)' : 'rgba(14, 15, 18, 0.88)';
        ctx.strokeStyle = item.isHedgeAlert ? '#F3D06B' : 'rgba(212, 175, 55, 0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(midX - boxW / 2, midY - boxH / 2, boxW, boxH, 3);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = item.isHedgeAlert ? '#FFFFFF' : '#F3D06B';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, midX, midY + 0.5);
        ctx.restore();
      }
    }

    // 8. Draw 10 Players (OUR = Metallic Gold, OPP = White/Slate)
    const playerRadius = Math.max(9, Math.min(15, toR(0.47)));

    for (const p of liveState.players) {
      const px = toX(p.x);
      const py = toY(p.y);
      const isOur = p.team === 'OUR';
      const isBH = p.id === possession.ball_handler_id;
      const isHedgingDef =
        showSpacing &&
        liveState.closestDefenders.some((d) => d.defender.id === p.id && d.isHedgeAlert);

      // Soft ground shadow
      ctx.beginPath();
      ctx.arc(px + 1, py + 2.5, playerRadius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.fill();

      // Active ball-handler outer halo
      if (isBH) {
        ctx.beginPath();
        ctx.arc(px, py, playerRadius + 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = isOur ? teamAccount.primaryColor : '#FFFFFF';
        ctx.lineWidth = 1.8;
        ctx.stroke();
      }

      // Hedging defender alert ring
      if (isHedgingDef) {
        ctx.beginPath();
        ctx.arc(px, py, playerRadius + 4.5, 0, Math.PI * 2);
        ctx.strokeStyle = '#EF4444';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Player token gradient (OUR uses active team jersey color, OPP uses White/Slate)
      if (isOur) {
        ctx.beginPath();
        ctx.arc(px, py, playerRadius, 0, Math.PI * 2);
        ctx.fillStyle = teamAccount.primaryColor;
        ctx.fill();
        ctx.strokeStyle = teamAccount.secondaryColor || '#FFFFFF';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else {
        const grad = ctx.createRadialGradient(
          px - playerRadius * 0.3,
          py - playerRadius * 0.3,
          playerRadius * 0.1,
          px,
          py,
          playerRadius
        );
        grad.addColorStop(0, '#FFFFFF');
        grad.addColorStop(0.7, '#D8DFE8');
        grad.addColorStop(1, '#94A3B8');

        ctx.beginPath();
        ctx.arc(px, py, playerRadius, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.strokeStyle = '#F8FAFC';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      // Bold Jersey Number with contrast-safe color
      ctx.fillStyle = isOur ? getContrastTextColor(teamAccount.primaryColor) : '#0E0F12';
      ctx.font = `700 ${Math.max(9, Math.round(playerRadius * 0.92))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(p.number), px, py + 0.5);
    }

    // 9. Draw Orange Basketball with Height (z) Elevation Shadow
    const bx = toX(liveState.ball.x);
    const by = toY(liveState.ball.y);
    const bz = Math.max(0, liveState.ball.z);
    const ballRadius = Math.max(4.5, Math.min(8.5, toR(0.24) * (1 + bz * 0.08)));

    // Ground shadow shifted by height z
    ctx.beginPath();
    ctx.ellipse(
      bx + bz * 2.2,
      by + bz * 2.8,
      ballRadius * Math.max(0.55, 1 - bz * 0.09),
      ballRadius * Math.max(0.4, 0.72 - bz * 0.06),
      0,
      0,
      Math.PI * 2
    );
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fill();

    // Basketball sphere
    const bGrad = ctx.createRadialGradient(
      bx - ballRadius * 0.3,
      by - ballRadius * 0.3,
      ballRadius * 0.1,
      bx,
      by,
      ballRadius
    );
    bGrad.addColorStop(0, '#FDBA74');
    bGrad.addColorStop(0.5, '#F97316');
    bGrad.addColorStop(1, '#C2410C');

    ctx.beginPath();
    ctx.arc(bx, by, ballRadius, 0, Math.PI * 2);
    ctx.fillStyle = bGrad;
    ctx.fill();
    ctx.strokeStyle = '#431407';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Seam cross on ball
    ctx.beginPath();
    ctx.moveTo(bx - ballRadius * 0.7, by);
    ctx.lineTo(bx + ballRadius * 0.7, by);
    ctx.moveTo(bx, by - ballRadius * 0.7);
    ctx.lineTo(bx, by + ballRadius * 0.7);
    ctx.strokeStyle = 'rgba(67, 20, 7, 0.65)';
    ctx.lineWidth = 0.7;
    ctx.stroke();

    // Subtle platform attribution tag in bottom-right corner of the court canvas
    ctx.save();
    ctx.font = `500 10px "DM Sans", sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.fillText('Powered by Aureon Coach', cssW - 10, cssH - 6);
    ctx.restore();
  }, [liveState, possession, showTrails, showSpacing, camera, canvasWidth, activeHedgeAlert, teamAccount]);

  const liveShotClockMs =
    typeof liveShotClockOverrideMs === 'number'
      ? Math.max(0, liveShotClockOverrideMs)
      : Math.max(0, possession.shot_clock_ms - liveState.t_ms);
  const displayedGameClockMs =
    typeof liveGameClockOverrideMs === 'number'
      ? Math.max(0, liveGameClockOverrideMs)
      : possession.game_clock_ms;
  const stepFrame = (delta: number) => {
    setIsPlaying(false);
    const stepMs = 200;
    setCurrentTimeMs((prev) => Math.max(0, Math.min(maxTimeMs, prev + delta * stepMs)));
  };

  return (
    <div className="bg-[#18191D] border border-white/[0.07] rounded-xl overflow-hidden">
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-white/[0.06]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
          <span className="font-mono font-semibold text-[#F3D06B] tabular-nums">
            {possession.id}
          </span>
          <span className="text-white/25" aria-hidden="true">·</span>
          <span className="font-mono text-white tabular-nums">
            Q{possession.period} {formatGameClock(displayedGameClockMs)}
          </span>
          <span className="text-white/25" aria-hidden="true">·</span>
          <span className="font-semibold text-white">
            {formatSetLabel(possession.detected_set)}
          </span>
          <span className="text-white/25" aria-hidden="true">/</span>
          <span className="text-neutral-300">
            {formatCoverageLabel(possession.defensive_coverage)}
          </span>
          <span className="text-white/25" aria-hidden="true">·</span>
          <span className="text-neutral-400">
            Handler: <span className="text-white font-medium">#{ballHandlerMeta?.number} {ballHandlerMeta?.name}</span>
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono tabular-nums shrink-0">
          {nearestDefender && (
            <span
              className={
                activeHedgeAlert
                  ? 'text-[#EF4444] font-semibold'
                  : 'text-neutral-400'
              }
            >
              {activeHedgeAlert ? 'HEDGE ALERT ' : 'Closest Def '}
              {nearestDefender.distM.toFixed(2)}m
            </span>
          )}
          <span className="text-white/20" aria-hidden="true">|</span>
          <span className="text-neutral-400">
            SC <span className="text-white font-semibold">{formatShotClock(liveShotClockMs)}</span>
          </span>
          <span className="text-white/20" aria-hidden="true">|</span>
          <span
            className={
              possession.points > 0
                ? possession.offense_team === 'OUR'
                  ? 'text-[#10B981] font-semibold'
                  : 'text-[#EF4444] font-semibold'
                : 'text-neutral-300 font-medium'
            }
          >
            {formatOutcomeLabel(possession.outcome)}
            {possession.points > 0 ? ` (+${possession.points})` : ''}
          </span>
        </div>
      </div>

      {/* 28m x 15m FIBA Canvas Stage */}
      {canvasHeaderSlot}
      <div ref={containerRef} className="relative w-full bg-[#0E0F12] select-none">
        <canvas ref={canvasRef} className="block w-full" />

        {/* Subtle Legend Overlay in Bottom-Left Apron */}
        {!compact && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-[#121318] border-t border-white/[0.05] text-[11px] text-neutral-400">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block border border-white/40"
                  style={{ backgroundColor: teamAccount.primaryColor }}
                />
                <span>
                  {teamAccount.code} ({possession.offense_team === 'OUR' ? 'Offense →' : 'Defense'})
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#E5E7EB] inline-block" />
                <span>OPP ({possession.offense_team === 'OPP' ? '← Offense' : 'Defense'})</span>
              </span>
              <span className="hidden sm:inline text-neutral-500">
                FIBA 28.0m × 15.0m · 6.75m Arc · 5.80m FT
              </span>
            </div>
            <div className="font-mono tabular-nums text-neutral-400">
              Drive: <span className="text-white">{possession.drive_direction}</span>
              {typeof possession.hedge_distance_m === 'number' && (
                <>
                  <span className="mx-2 text-white/20">·</span>
                  Min Hedge:{' '}
                  <span
                    className={
                      possession.hedge_distance_m <= 1.2
                        ? 'text-[#F3D06B] font-semibold'
                        : 'text-neutral-200'
                    }
                  >
                    {possession.hedge_distance_m.toFixed(2)}m
                  </span>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Transport Controls & Tactical Overlays */}
      <div className="px-4 py-3 bg-[#18191D] border-t border-white/[0.06] space-y-2.5">
        {/* Timeline Scrubber */}
        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono tabular-nums text-neutral-400 w-10 shrink-0">
            {(liveState.t_ms / 1000).toFixed(1)}s
          </span>
          <input
            type="range"
            min={0}
            max={maxTimeMs}
            step={20}
            value={Math.round(liveState.t_ms)}
            onChange={(e) => {
              setIsPlaying(false);
              setCurrentTimeMs(Number(e.target.value));
            }}
            aria-label="Possession timeline scrubber"
            className="aureon-scrubber w-full"
          />
          <span className="text-[11px] font-mono tabular-nums text-neutral-500 w-10 text-right shrink-0">
            {(maxTimeMs / 1000).toFixed(1)}s
          </span>
        </div>

        {/* Bottom Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Playback Buttons */}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#D4AF37] text-[#0E0F12] hover:bg-[#F3D06B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>

            <button
              type="button"
              onClick={() => stepFrame(-1)}
              title="Step back 200ms"
              aria-label="Step back"
              className="p-1.5 rounded-lg bg-[#0E0F12] border border-white/[0.08] text-neutral-300 hover:text-white hover:border-white/20 transition-colors cursor-pointer"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => stepFrame(1)}
              title="Step forward 200ms"
              aria-label="Step forward"
              className="p-1.5 rounded-lg bg-[#0E0F12] border border-white/[0.08] text-neutral-300 hover:text-white hover:border-white/20 transition-colors cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => {
                setCurrentTimeMs(0);
                setIsPlaying(true);
              }}
              title="Restart possession"
              aria-label="Restart possession"
              className="p-1.5 rounded-lg bg-[#0E0F12] border border-white/[0.08] text-neutral-300 hover:text-white hover:border-white/20 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            {/* Speed Segmented Control */}
            <div
              className="inline-flex items-center p-0.5 rounded-lg bg-[#0E0F12] border border-white/[0.08] ml-1"
              role="group"
              aria-label="Playback speed"
            >
              {([0.5, 1, 2] as PlaybackSpeed[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSpeed(s)}
                  className={`px-2 py-1 text-[11px] font-mono font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    speed === s
                      ? 'bg-[#262932] text-[#F3D06B]'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {s}x
                </button>
              ))}
            </div>
          </div>

          {/* Overlay Toggles + Clip Stepper */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowTrails((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showTrails
                  ? 'bg-[#D4AF37]/15 border-[#D4AF37]/45 text-[#F3D06B]'
                  : 'bg-[#0E0F12] border-white/[0.08] text-neutral-400 hover:text-white'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              Trails
            </button>

            <button
              type="button"
              onClick={() => setShowSpacing((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                showSpacing
                  ? 'bg-[#D4AF37]/15 border-[#D4AF37]/45 text-[#F3D06B]'
                  : 'bg-[#0E0F12] border-white/[0.08] text-neutral-400 hover:text-white'
              }`}
            >
              <GitCommitHorizontal className="w-3.5 h-3.5" />
              Spacing
            </button>

            <button
              type="button"
              onClick={() => setCamera((c) => (c === 'full' ? 'half' : 'full'))}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#0E0F12] border border-white/[0.08] text-neutral-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {camera === 'full' ? (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  Half Court
                </>
              ) : (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  Full 28m
                </>
              )}
            </button>

            {onPrevPossession && onNextPossession && (
              <div className="inline-flex items-center gap-1 ml-1 pl-2 border-l border-white/[0.08]">
                <button
                  type="button"
                  onClick={onPrevPossession}
                  className="px-2 py-1.5 rounded-lg text-xs font-medium bg-[#0E0F12] border border-white/[0.08] text-neutral-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Prev
                </button>
                {typeof possessionIndex === 'number' && typeof totalPossessions === 'number' && (
                  <span className="text-[11px] font-mono tabular-nums text-neutral-400 px-1">
                    {possessionIndex + 1}/{totalPossessions}
                  </span>
                )}
                <button
                  type="button"
                  onClick={onNextPossession}
                  className="px-2 py-1.5 rounded-lg text-xs font-medium bg-[#0E0F12] border border-white/[0.08] text-neutral-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
