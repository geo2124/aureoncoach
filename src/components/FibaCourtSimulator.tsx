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
  Download,
  Video,
  Loader2,
  PenTool,
  MoveUpRight,
  CircleDot,
  Undo2,
  Trash2,
  BookMarked,
  Minus,
} from 'lucide-react';
import { COURT_LENGTH_M, COURT_WIDTH_M, DEFAULT_TEAM_ACCOUNTS, LEFT_HOOP, RIGHT_HOOP } from '../data/mockGame';
import {
  Frame,
  PlayerCoord,
  Possession,
  TeamAccount,
  TelestrationAnnotation,
  TelestrationTool,
} from '../types/aureon';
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
import { exportPossessionMp4 } from '../utils/clipExport';
import { drawTelestrationAnnotations } from '../utils/telestration';
import { useTheme } from '../context/ThemeContext';

interface FibaCourtSimulatorProps {
  possession: Possession;
  teamAccount?: TeamAccount;
  autoPlay?: boolean;
  compact?: boolean;
  loop?: boolean;
  forceCamera?: 'full' | 'half';
  seekToMs?: number | null;
  seekToken?: number;
  clipStartMs?: number | null;
  clipEndMs?: number | null;
  initialAnnotations?: TelestrationAnnotation[];
  liveShotClockOverrideMs?: number | null;
  liveGameClockOverrideMs?: number | null;
  onClipComplete?: () => void;
  onPrevPossession?: () => void;
  onNextPossession?: () => void;
  onSaveToPlaybook?: (payload: {
    possession: Possession;
    annotations: TelestrationAnnotation[];
    freezeTimeMs: number;
  }) => void;
  possessionIndex?: number;
  totalPossessions?: number;
  canvasHeaderSlot?: React.ReactNode;
  readOnly?: boolean;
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
  clipStartMs = null,
  clipEndMs = null,
  initialAnnotations,
  liveShotClockOverrideMs = null,
  liveGameClockOverrideMs = null,
  onClipComplete,
  onPrevPossession,
  onNextPossession,
  onSaveToPlaybook,
  possessionIndex,
  totalPossessions,
  canvasHeaderSlot,
  readOnly = false,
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

  const effectiveStartMs = typeof clipStartMs === 'number' ? Math.max(0, clipStartMs) : 0;
  const effectiveEndMs =
    typeof clipEndMs === 'number' ? Math.min(maxTimeMs, Math.max(effectiveStartMs + 400, clipEndMs)) : maxTimeMs;

  const [isPlaying, setIsPlaying] = useState<boolean>(autoPlay);
  const [speed, setSpeed] = useState<PlaybackSpeed>(1);
  const [currentTimeMs, setCurrentTimeMs] = useState<number>(effectiveStartMs);
  const [showTrails, setShowTrails] = useState<boolean>(true);
  const [showSpacing, setShowSpacing] = useState<boolean>(true);
  const [camera, setCamera] = useState<CourtCamera>(forceCamera ?? 'full');
  const [canvasWidth, setCanvasWidth] = useState<number>(800);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  // Interactive 2D Telestration state
  const [telestrateOpen, setTelestrateOpen] = useState<boolean>(false);
  const [activeTool, setActiveTool] = useState<TelestrationTool>('solid_arrow');
  const [annotations, setAnnotations] = useState<TelestrationAnnotation[]>(
    initialAnnotations ?? []
  );
  const [draftAnnotation, setDraftAnnotation] = useState<TelestrationAnnotation | null>(null);
  const [playbookSavedToast, setPlaybookSavedToast] = useState<boolean>(false);
  const viewportMetaRef = useRef<{
    viewMinX: number;
    viewMinY: number;
    scale: number;
  }>({ viewMinX: -0.85, viewMinY: -0.85, scale: 26 });

  const { theme, isLight } = useTheme();

  const TOOL_COLORS: Record<Exclude<TelestrationTool, 'none'>, string> = {
    solid_arrow: isLight ? '#B48A1E' : '#F3D06B',
    dashed_arrow: isLight ? '#0284C7' : '#38BDF8',
    screen_tbar: isLight ? '#DC2626' : '#EF4444',
    spotlight: isLight ? '#B48A1E' : '#F3D06B',
  };

  const handleDownload2dClip = async () => {
    if (isExporting) return;
    setIsExporting(true);
    setExportStatus('Rendering Clip...');
    try {
      const { filename } = await exportPossessionMp4(
        possession,
        teamAccount,
        undefined,
        annotations,
        theme
      );
      setExportStatus(`Saved ${filename}`);
      window.setTimeout(() => setExportStatus(null), 2600);
    } catch {
      setExportStatus('Export unavailable');
      window.setTimeout(() => setExportStatus(null), 2600);
    } finally {
      setIsExporting(false);
    }
  };

  useEffect(() => {
    if (forceCamera) setCamera(forceCamera);
  }, [forceCamera]);

  // Reset playback clock & load initial annotations when switching possessions
  useEffect(() => {
    completedFiredRef.current = false;
    setCurrentTimeMs(effectiveStartMs);
    setIsPlaying(autoPlay);
    setAnnotations(initialAnnotations ?? []);
    setDraftAnnotation(null);
  }, [possession.id, autoPlay, effectiveStartMs, initialAnnotations]);

  // Jump directly to a specific timestamp (e.g., broken rule moment or saved diagram frame)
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
        if (next >= effectiveEndMs) {
          if (!loop && onClipCompleteRef.current) {
            if (!completedFiredRef.current) {
              completedFiredRef.current = true;
              window.setTimeout(() => onClipCompleteRef.current?.(), 0);
            }
            return effectiveEndMs;
          }
          return effectiveStartMs; // Loop smoothly during tactical review
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, speed, effectiveStartMs, effectiveEndMs, loop]);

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
    viewportMetaRef.current = { viewMinX, viewMinY, scale };
    const toX = (mx: number) => (mx - viewMinX) * scale;
    const toY = (my: number) => (my - viewMinY) * scale;
    const toR = (mr: number) => mr * scale;

    // 1. Outer Apron (Cool Slate in Light Mode, Matte Obsidian in Dark Mode)
    ctx.fillStyle = isLight ? '#E2E8F0' : '#0E0F12';
    ctx.fillRect(0, 0, cssW, cssH);

    // 2. Playing Court Surface (Architectural Light Hardwood vs Deep Charcoal)
    const courtLeft = toX(0);
    const courtTop = toY(0);
    const courtW = toR(COURT_LENGTH_M);
    const courtH = toR(COURT_WIDTH_M);

    const floorGrad = ctx.createLinearGradient(courtLeft, courtTop, courtLeft + courtW, courtTop + courtH);
    if (isLight) {
      floorGrad.addColorStop(0, '#F6F3EB');
      floorGrad.addColorStop(0.5, '#F0ECE0');
      floorGrad.addColorStop(1, '#F5F1E7');
    } else {
      floorGrad.addColorStop(0, '#16181E');
      floorGrad.addColorStop(0.5, '#191C22');
      floorGrad.addColorStop(1, '#15171D');
    }
    ctx.fillStyle = floorGrad;
    ctx.fillRect(courtLeft, courtTop, courtW, courtH);

    // Subtle horizontal floor grain lines
    ctx.strokeStyle = isLight ? 'rgba(100, 116, 139, 0.08)' : 'rgba(255, 255, 255, 0.018)';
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

    ctx.fillStyle = hexToRgba(teamAccount.primaryColor, isLight ? 0.14 : 0.08);
    ctx.fillRect(toX(0), toY(paintYTop), toR(paintL), toR(paintH));
    ctx.fillRect(toX(COURT_LENGTH_M - paintL), toY(paintYTop), toR(paintL), toR(paintH));

    // Highlight active attacking half slightly
    const attackZoneX = possession.offense_team === 'OUR' ? toX(14) : toX(0);
    ctx.fillStyle = hexToRgba(teamAccount.primaryColor, isLight ? 0.04 : 0.025);
    ctx.fillRect(attackZoneX, courtTop, toR(14), courtH);

    // 4. Active Team Account Center-Court Watermark (3-letter code, NOT Aureon)
    const centerX = toX(14);
    const centerY = toY(7.5);
    ctx.save();
    // Subtle center circle fill tinted with active team primary color
    ctx.beginPath();
    ctx.arc(centerX, centerY, toR(1.8), 0, Math.PI * 2);
    ctx.fillStyle = hexToRgba(teamAccount.primaryColor, isLight ? 0.12 : 0.08);
    ctx.fill();

    // Stylized faint orbital ring in active team color
    ctx.beginPath();
    ctx.arc(centerX, centerY, toR(1.42), -0.4, Math.PI * 1.45);
    ctx.strokeStyle = hexToRgba(teamAccount.primaryColor, isLight ? 0.36 : 0.25);
    ctx.lineWidth = Math.max(1.2, toR(0.08));
    ctx.stroke();

    // Team 3-letter code watermark
    ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.24)' : 'rgba(255, 255, 255, 0.2)';
    ctx.font = `800 ${Math.max(12, Math.round(toR(0.9)))}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(teamAccount.code.toUpperCase(), centerX, centerY + 0.5);
    ctx.restore();

    // 5. Crisp FIBA Court Lines
    const mainLineStroke = isLight ? 'rgba(51, 65, 85, 0.65)' : 'rgba(255, 255, 255, 0.24)';
    ctx.strokeStyle = mainLineStroke;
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
      ctx.strokeStyle = mainLineStroke;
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
      ctx.strokeStyle = isLight ? 'rgba(71, 85, 105, 0.36)' : 'rgba(255, 255, 255, 0.14)';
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

      ctx.strokeStyle = isLight ? 'rgba(30, 41, 59, 0.72)' : 'rgba(255, 255, 255, 0.28)';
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
      ctx.strokeStyle = isLight ? 'rgba(180, 138, 30, 0.65)' : 'rgba(212, 175, 55, 0.35)';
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
      ctx.strokeStyle = isLight ? '#334155' : 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = Math.max(2, toR(0.08));
      ctx.beginPath();
      ctx.moveTo(toX(bbX), toY(6.6));
      ctx.lineTo(toX(bbX), toY(8.4));
      ctx.stroke();

      // Rim (0.225m radius)
      ctx.strokeStyle = '#EA580C';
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
                ? isLight
                  ? `rgba(180, 138, 30, ${(0.22 + frac * 0.62).toFixed(2)})`
                  : `rgba(243, 208, 107, ${(0.12 + frac * 0.58).toFixed(2)})`
                : isLight
                  ? `rgba(30, 41, 59, ${(0.22 + frac * 0.56).toFixed(2)})`
                  : `rgba(255, 255, 255, ${(0.12 + frac * 0.52).toFixed(2)})`;
              ctx.lineWidth = Math.max(1.8, toR(0.11 * frac));
            } else {
              ctx.strokeStyle = isOur
                ? isLight
                  ? `rgba(180, 138, 30, ${(0.08 + frac * 0.3).toFixed(2)})`
                  : `rgba(212, 175, 55, ${(0.05 + frac * 0.24).toFixed(2)})`
                : isLight
                  ? `rgba(71, 85, 105, ${(0.08 + frac * 0.28).toFixed(2)})`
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
        ? isLight
          ? 'rgba(220, 38, 38, 0.85)'
          : 'rgba(239, 68, 68, 0.72)'
        : isLight
          ? 'rgba(180, 138, 30, 0.5)'
          : 'rgba(212, 175, 55, 0.26)';
      ctx.lineWidth = activeHedgeAlert ? 1.8 : 1.1;
      ctx.stroke();
      if (activeHedgeAlert) {
        ctx.fillStyle = isLight ? 'rgba(220, 38, 38, 0.1)' : 'rgba(239, 68, 68, 0.08)';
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
          ctx.strokeStyle = isLight ? '#DC2626' : '#EF4444';
          ctx.lineWidth = 2.4;
          ctx.setLineDash([]);
        } else {
          ctx.strokeStyle = isLight ? 'rgba(180, 138, 30, 0.82)' : 'rgba(243, 208, 107, 0.55)';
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

        ctx.fillStyle = item.isHedgeAlert
          ? isLight
            ? '#DC2626'
            : 'rgba(239, 68, 68, 0.92)'
          : isLight
            ? 'rgba(255, 255, 255, 0.96)'
            : 'rgba(14, 15, 18, 0.88)';
        ctx.strokeStyle = item.isHedgeAlert
          ? isLight
            ? '#991B1B'
            : '#F3D06B'
          : isLight
            ? '#B48A1E'
            : 'rgba(212, 175, 55, 0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(midX - boxW / 2, midY - boxH / 2, boxW, boxH, 3);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = item.isHedgeAlert ? '#FFFFFF' : isLight ? '#0F172A' : '#F3D06B';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, midX, midY + 0.5);
        ctx.restore();
      }
    }

    // 8. Draw 10 Players (OUR = Active Team Primary Color, OPP = High-Contrast White/Slate)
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
      ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.22)' : 'rgba(0, 0, 0, 0.42)';
      ctx.fill();

      // Active ball-handler outer halo
      if (isBH) {
        ctx.beginPath();
        ctx.arc(px, py, playerRadius + 3.5, 0, Math.PI * 2);
        ctx.strokeStyle = isOur ? teamAccount.primaryColor : isLight ? '#0F172A' : '#FFFFFF';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Hedging defender alert ring
      if (isHedgingDef) {
        ctx.beginPath();
        ctx.arc(px, py, playerRadius + 4.5, 0, Math.PI * 2);
        ctx.strokeStyle = isLight ? '#DC2626' : '#EF4444';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Player token gradient (OUR uses active team jersey color, OPP uses crisp bordered token)
      if (isOur) {
        ctx.beginPath();
        ctx.arc(px, py, playerRadius, 0, Math.PI * 2);
        ctx.fillStyle = teamAccount.primaryColor;
        ctx.fill();
        ctx.strokeStyle = isLight ? '#0F172A' : teamAccount.secondaryColor || '#FFFFFF';
        ctx.lineWidth = isLight ? 1.6 : 1.5;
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
        if (isLight) {
          grad.addColorStop(0, '#FFFFFF');
          grad.addColorStop(0.75, '#F1F5F9');
          grad.addColorStop(1, '#CBD5E1');
        } else {
          grad.addColorStop(0, '#FFFFFF');
          grad.addColorStop(0.7, '#D8DFE8');
          grad.addColorStop(1, '#94A3B8');
        }

        ctx.beginPath();
        ctx.arc(px, py, playerRadius, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.strokeStyle = isLight ? '#334155' : '#F8FAFC';
        ctx.lineWidth = isLight ? 1.8 : 1.2;
        ctx.stroke();
      }

      // Bold Jersey Number with contrast-safe color
      ctx.fillStyle = isOur ? getContrastTextColor(teamAccount.primaryColor) : '#0F172A';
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
    ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.28)' : 'rgba(0, 0, 0, 0.45)';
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

    // 10. Draw Interactive Telestration Layer directly on same canvas
    const renderList = draftAnnotation ? [...annotations, draftAnnotation] : annotations;
    if (renderList.length > 0) {
      drawTelestrationAnnotations(ctx, renderList, toX, toY, toR, theme);
    }

    // Subtle platform attribution tag in bottom-right corner of the court canvas
    ctx.save();
    ctx.font = `500 10px "DM Sans", sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.48)' : 'rgba(255, 255, 255, 0.32)';
    ctx.fillText('Powered by Aureon Coach', cssW - 10, cssH - 6);
    ctx.restore();
  }, [
    liveState,
    possession,
    showTrails,
    showSpacing,
    camera,
    canvasWidth,
    activeHedgeAlert,
    teamAccount,
    annotations,
    draftAnnotation,
    isLight,
    theme,
  ]);

  const pointerToCourtMeters = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const px = e.clientX - rect.left;
    const py = e.clientY - rect.top;
    const { viewMinX, viewMinY, scale } = viewportMetaRef.current;
    return {
      mx: Math.max(-0.5, Math.min(COURT_LENGTH_M + 0.5, viewMinX + px / scale)),
      my: Math.max(-0.5, Math.min(COURT_WIDTH_M + 0.5, viewMinY + py / scale)),
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!telestrateOpen || activeTool === 'none') return;
    const pt = pointerToCourtMeters(e);
    if (!pt) return;
    setIsPlaying(false);
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraftAnnotation({
      id: `tel-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      tool: activeTool,
      x1: pt.mx,
      y1: pt.my,
      x2: pt.mx,
      y2: pt.my,
      color: TOOL_COLORS[activeTool],
    });
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draftAnnotation) return;
    const pt = pointerToCourtMeters(e);
    if (!pt) return;
    setDraftAnnotation((prev) => (prev ? { ...prev, x2: pt.mx, y2: pt.my } : null));
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!draftAnnotation) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const distM = Math.hypot(
      draftAnnotation.x2 - draftAnnotation.x1,
      draftAnnotation.y2 - draftAnnotation.y1
    );
    if (draftAnnotation.tool === 'spotlight' || distM >= 0.3) {
      setAnnotations((prev) => [...prev, draftAnnotation]);
    }
    setDraftAnnotation(null);
  };

  const handleSavePlaybookClick = () => {
    if (!onSaveToPlaybook) return;
    onSaveToPlaybook({
      possession,
      annotations,
      freezeTimeMs: Math.round(liveState.t_ms),
    });
    setPlaybookSavedToast(true);
    window.setTimeout(() => setPlaybookSavedToast(false), 2400);
  };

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
    <div className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] rounded-xl overflow-hidden shadow-xs dark:shadow-none">
      {/* Compact Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-slate-200 dark:border-white/[0.06]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
          <span className="font-mono font-semibold text-[#B48A1E] dark:text-[#F3D06B] tabular-nums">
            {possession.id}
          </span>
          <span className="text-slate-300 dark:text-white/25" aria-hidden="true">·</span>
          <span className="font-mono text-slate-900 dark:text-white tabular-nums">
            Q{possession.period} {formatGameClock(displayedGameClockMs)}
          </span>
          <span className="text-slate-300 dark:text-white/25" aria-hidden="true">·</span>
          <span className="font-semibold text-slate-900 dark:text-white">
            {formatSetLabel(possession.detected_set)}
          </span>
          <span className="text-slate-300 dark:text-white/25" aria-hidden="true">/</span>
          <span className="text-slate-600 dark:text-neutral-300">
            {formatCoverageLabel(possession.defensive_coverage)}
          </span>
          <span className="text-slate-300 dark:text-white/25" aria-hidden="true">·</span>
          <span className="text-slate-500 dark:text-neutral-400">
            Handler: <span className="text-slate-900 dark:text-white font-medium">#{ballHandlerMeta?.number} {ballHandlerMeta?.name}</span>
          </span>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono tabular-nums shrink-0">
          {nearestDefender && (
            <span
              className={
                activeHedgeAlert
                  ? 'text-[#DC2626] dark:text-[#EF4444] font-semibold'
                  : 'text-slate-500 dark:text-neutral-400'
              }
            >
              {activeHedgeAlert ? 'HEDGE ALERT ' : 'Closest Def '}
              {nearestDefender.distM.toFixed(2)}m
            </span>
          )}
          <span className="text-slate-300 dark:text-white/20" aria-hidden="true">|</span>
          <span className="text-slate-500 dark:text-neutral-400">
            SC <span className="text-slate-900 dark:text-white font-semibold">{formatShotClock(liveShotClockMs)}</span>
          </span>
          <span className="text-slate-300 dark:text-white/20" aria-hidden="true">|</span>
          <span
            className={
              possession.points > 0
                ? possession.offense_team === 'OUR'
                  ? 'text-[#059669] dark:text-[#10B981] font-semibold'
                  : 'text-[#DC2626] dark:text-[#EF4444] font-semibold'
                : 'text-slate-700 dark:text-neutral-300 font-medium'
            }
          >
            {formatOutcomeLabel(possession.outcome)}
            {possession.points > 0 ? ` (+${possession.points})` : ''}
          </span>
        </div>
      </div>

      {/* Interactive Telestration Toggle Toolbar above Court Stage (hidden in read-only Player Portal) */}
      {!readOnly && (
      <div className="px-4 py-2 bg-slate-50 dark:bg-[#14151A] border-b border-slate-200 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setTelestrateOpen((v) => !v);
              if (!telestrateOpen) setIsPlaying(false);
            }}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
              telestrateOpen
                ? 'bg-[#C59B27] dark:bg-[#D4AF37] border-[#B48A1E] dark:border-[#F3D06B] text-[#0E0F12]'
                : 'bg-white dark:bg-[#0E0F12] border-slate-300 dark:border-white/[0.1] text-slate-700 dark:text-neutral-300 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/45 hover:text-[#B48A1E] dark:hover:text-[#F3D06B]'
            }`}
          >
            <PenTool className="w-3 h-3" />
            Telestrate {annotations.length > 0 ? `(${annotations.length})` : ''}
          </button>

          {telestrateOpen && (
            <>
              {(
                [
                  { id: 'solid_arrow', label: 'Cut / Drive', icon: MoveUpRight },
                  { id: 'dashed_arrow', label: 'Pass', icon: Minus },
                  { id: 'screen_tbar', label: 'Screen T-Bar', icon: GitCommitHorizontal },
                  { id: 'spotlight', label: 'Spotlight', icon: CircleDot },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = activeTool === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTool(t.id)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-[#C59B27]/15 dark:bg-[#D4AF37]/20 border-[#B48A1E] dark:border-[#F3D06B] text-[#9A7214] dark:text-[#F3D06B]'
                        : 'bg-white dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-3 h-3" />
                    {t.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setAnnotations((prev) => prev.slice(0, -1))}
                disabled={annotations.length === 0}
                title="Undo last drawing"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-white dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-35 cursor-pointer"
              >
                <Undo2 className="w-3 h-3" />
                Undo
              </button>

              <button
                type="button"
                onClick={() => setAnnotations([])}
                disabled={annotations.length === 0}
                title="Clear all drawings"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium bg-white dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:text-[#DC2626] dark:hover:text-[#EF4444] disabled:opacity-35 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                Clear
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          {telestrateOpen && (
            <span className="hidden xl:inline text-[10px] text-slate-500 dark:text-neutral-500">
              Drag directly on court · Burned into MP4 export
            </span>
          )}
          {onSaveToPlaybook && (
            <button
              type="button"
              onClick={handleSavePlaybookClick}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-white dark:bg-[#0E0F12] border border-[#B48A1E]/45 dark:border-[#D4AF37]/40 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] transition-colors whitespace-nowrap cursor-pointer"
            >
              <BookMarked className="w-3 h-3" />
              {playbookSavedToast ? 'Saved to Playbook ✓' : 'Save to Playbook'}
            </button>
          )}
        </div>
      </div>
      )}

      {/* 28m x 15m FIBA Canvas Stage */}
      {canvasHeaderSlot}
      <div ref={containerRef} className="relative w-full bg-[#E2E8F0] dark:bg-[#0E0F12] select-none">
        <canvas
          ref={canvasRef}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          className={`block w-full touch-none ${telestrateOpen ? 'cursor-crosshair' : ''}`}
        />

        {/* Subtle Legend Overlay in Bottom-Left Apron */}
        {!compact && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-slate-50 dark:bg-[#121318] border-t border-slate-200 dark:border-white/[0.05] text-[11px] text-slate-600 dark:text-neutral-400">
            <div className="flex items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block border border-slate-900/30 dark:border-white/40"
                  style={{ backgroundColor: teamAccount.primaryColor }}
                />
                <span>
                  {teamAccount.code} ({possession.offense_team === 'OUR' ? 'Offense →' : 'Defense'})
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-white dark:bg-[#E5E7EB] border border-slate-500 dark:border-transparent inline-block" />
                <span>OPP ({possession.offense_team === 'OPP' ? '← Offense' : 'Defense'})</span>
              </span>
              <span className="hidden sm:inline text-slate-500 dark:text-neutral-500">
                FIBA 28.0m × 15.0m · 6.75m Arc · 5.80m FT
              </span>
            </div>
            <div className="font-mono tabular-nums text-slate-600 dark:text-neutral-400">
              Drive: <span className="text-slate-900 dark:text-white font-medium">{possession.drive_direction}</span>
              {typeof possession.hedge_distance_m === 'number' && (
                <>
                  <span className="mx-2 text-slate-300 dark:text-white/20">·</span>
                  Min Hedge:{' '}
                  <span
                    className={
                      possession.hedge_distance_m <= 1.2
                        ? 'text-[#B48A1E] dark:text-[#F3D06B] font-semibold'
                        : 'text-slate-800 dark:text-neutral-200'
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
      <div className="px-4 py-3 bg-white dark:bg-[#18191D] border-t border-slate-200 dark:border-white/[0.06] space-y-2.5">
        {/* Timeline Scrubber */}
        <div className="flex items-center gap-3">
          <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-neutral-400 w-10 shrink-0">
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
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-neutral-500 w-10 text-right shrink-0">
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
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isPlaying ? 'Pause' : 'Play'}
            </button>

            <button
              type="button"
              onClick={() => stepFrame(-1)}
              title="Step back 200ms"
              aria-label="Step back"
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-white/20 transition-colors cursor-pointer"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => stepFrame(1)}
              title="Step forward 200ms"
              aria-label="Step forward"
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-white/20 transition-colors cursor-pointer"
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
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-white/20 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            {/* Speed Segmented Control */}
            <div
              className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] ml-1"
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
                      ? 'bg-white dark:bg-[#262932] text-[#9A7214] dark:text-[#F3D06B] shadow-2xs dark:shadow-none'
                      : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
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
                  ? 'bg-[#C59B27]/12 dark:bg-[#D4AF37]/15 border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B]'
                  : 'bg-slate-100 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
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
                  ? 'bg-[#C59B27]/12 dark:bg-[#D4AF37]/15 border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B]'
                  : 'bg-slate-100 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <GitCommitHorizontal className="w-3.5 h-3.5" />
              Spacing
            </button>

            <button
              type="button"
              onClick={() => setCamera((c) => (c === 'full' ? 'half' : 'full'))}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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

            {!readOnly && (
              <>
                <button
                  type="button"
                  onClick={() => void handleDownload2dClip()}
                  disabled={isExporting}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-[#0E0F12] border border-[#B48A1E]/45 dark:border-[#D4AF37]/40 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] disabled:opacity-55 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isExporting ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Rendering Clip...
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      Download 2D Clip (.mp4)
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void handleDownload2dClip()}
                  disabled={isExporting}
                  title="Connect Local Bridge for Raw Arena MP4"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-white/25 disabled:opacity-55 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Video className="w-3.5 h-3.5" />
                  Download Video MP4
                </button>

                {exportStatus && !isExporting && (
                  <span className="text-[11px] font-mono text-[#059669] dark:text-[#10B981] whitespace-nowrap">
                    {exportStatus}
                  </span>
                )}
              </>
            )}

            {onPrevPossession && onNextPossession && (
              <div className="inline-flex items-center gap-1 ml-1 pl-2 border-l border-slate-200 dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={onPrevPossession}
                  className="px-2 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Prev
                </button>
                {typeof possessionIndex === 'number' && typeof totalPossessions === 'number' && (
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-neutral-400 px-1">
                    {possessionIndex + 1}/{totalPossessions}
                  </span>
                )}
                <button
                  type="button"
                  onClick={onNextPossession}
                  className="px-2 py-1.5 rounded-lg text-xs font-medium bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
