import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Compass,
  FileDown,
  Film,
  Loader2,
  Moon,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  Sun,
  Target,
  Video,
  X,
} from 'lucide-react';
import {
  OpponentTeamProfile,
  PositionDefinition,
  Possession,
  RepoBin,
  RepoClipItem,
  TeamAccount,
  TeamPlayerProfile,
} from '../types/aureon';
import {
  formatActionLabel,
  formatCoverageLabel,
  formatGameClock,
  formatOutcomeLabel,
  formatSetLabel,
  getContrastTextColor,
  getPlayerById,
} from '../utils/analytics';
import {
  evaluatePlayerBenchmarks,
  formatPlayerPosition,
} from '../utils/benchmarks';
import {
  buildMatchupAlerts,
  formatHeightImperial,
  PortalAlertTone,
  selectPortalMatchupClips,
} from '../utils/portal';
import { exportPlayerPortalPdf } from '../utils/pdfExport';
import {
  formatVideoTimestamp,
  hasVideoTimestamp,
  loadYouTubeIframeApi,
  YTPlayerInstance,
} from '../utils/youtube';
import { useTheme } from '../context/ThemeContext';
import { FibaCourtSimulator } from './FibaCourtSimulator';

const DARK_LOGO_SRC = '/assets/aistudio/aureoncoachblack_9711a3b2.png';
const LIGHT_LOGO_SRC = '/assets/aistudio/aureoncoachwhite_79b2c9eb.png';

interface PlayerPortalViewProps {
  teamAccount: TeamAccount;
  opponent: OpponentTeamProfile | null;
  player: TeamPlayerProfile | null;
  possessions: Possession[];
  positions: PositionDefinition[];
  bin?: RepoBin | null;
  binClips?: RepoClipItem[];
  /** Provided ONLY when previewing inside the coach app; omitted on shared ?portal=true URLs */
  onExitPreview?: () => void;
}

const ALERT_TONE_STYLES: Record<PortalAlertTone, { box: string; title: string; dot: string }> = {
  red: {
    box: 'bg-red-50 dark:bg-[#EF4444]/12 border-red-200 dark:border-[#EF4444]/35',
    title: 'text-[#DC2626] dark:text-[#FCA5A5]',
    dot: 'bg-[#DC2626] dark:bg-[#EF4444]',
  },
  gold: {
    box: 'bg-amber-50 dark:bg-[#D4AF37]/12 border-[#B48A1E]/35 dark:border-[#D4AF37]/35',
    title: 'text-[#9A7214] dark:text-[#F3D06B]',
    dot: 'bg-[#B48A1E] dark:bg-[#D4AF37]',
  },
  emerald: {
    box: 'bg-emerald-50 dark:bg-[#10B981]/12 border-emerald-200 dark:border-[#10B981]/35',
    title: 'text-[#059669] dark:text-[#6EE7B7]',
    dot: 'bg-[#059669] dark:bg-[#10B981]',
  },
  blue: {
    box: 'bg-sky-50 dark:bg-sky-500/12 border-sky-200 dark:border-sky-500/35',
    title: 'text-sky-700 dark:text-sky-300',
    dot: 'bg-sky-600 dark:bg-sky-400',
  },
};

function getClipWindow(clip: Possession): { startSec: number; endSec: number } {
  const startSec =
    typeof clip.video_start_sec === 'number' && Number.isFinite(clip.video_start_sec)
      ? Math.max(0, clip.video_start_sec)
      : 0;
  const endSec =
    typeof clip.video_end_sec === 'number' &&
    Number.isFinite(clip.video_end_sec) &&
    clip.video_end_sec > startSec
      ? clip.video_end_sec
      : startSec + 12;
  return { startSec, endSec };
}

/** Lightweight read-only YouTube timestamp player optimized for mobile portals */
const PortalYouTubeClipPlayer: React.FC<{
  clip: Possession;
  onEnded?: () => void;
  onFallbackTo2D: () => void;
}> = ({ clip, onEnded, onFallbackTo2D }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const [isReady, setIsReady] = useState<boolean>(false);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const endedFiredRef = useRef<boolean>(false);

  const { startSec, endSec } = useMemo(() => getClipWindow(clip), [clip]);
  const videoId = clip.video_id ?? '';

  useEffect(() => {
    let active = true;
    endedFiredRef.current = false;
    setErrorMsg(null);
    setIsReady(false);

    if (!videoId) {
      setErrorMsg('No YouTube video attached to this clip.');
      return;
    }

    loadYouTubeIframeApi()
      .then((YT) => {
        if (!active || !containerRef.current) return;
        if (playerRef.current) {
          try {
            playerRef.current.destroy();
          } catch {
            // Ignore cleanup errors
          }
          playerRef.current = null;
        }
        const host = document.createElement('div');
        containerRef.current.innerHTML = '';
        containerRef.current.appendChild(host);

        playerRef.current = new YT.Player(host, {
          videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
            start: Math.floor(startSec),
          },
          events: {
            onReady: (ev) => {
              if (!active) return;
              setIsReady(true);
              ev.target.seekTo(startSec, true);
              ev.target.playVideo();
            },
            onStateChange: (ev) => {
              if (!active) return;
              if (ev.data === YT.PlayerState.PLAYING) setIsPlaying(true);
              if (ev.data === YT.PlayerState.PAUSED) setIsPlaying(false);
              if (ev.data === YT.PlayerState.ENDED && onEnded && !endedFiredRef.current) {
                endedFiredRef.current = true;
                onEnded();
              }
            },
            onError: () => {
              if (!active) return;
              setErrorMsg('Video embed unavailable. Use 2D Court replay below.');
            },
          },
        });
      })
      .catch(() => {
        if (active) setErrorMsg('Could not load YouTube player. Use 2D Court replay.');
      });

    return () => {
      active = false;
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // Ignore destroy errors
        }
        playerRef.current = null;
      }
    };
  }, [videoId, startSec, endSec, onEnded]);

  // Enforce clip end timestamp window
  useEffect(() => {
    if (!isReady) return;
    const timer = window.setInterval(() => {
      const yt = playerRef.current;
      if (!yt) return;
      try {
        const t = yt.getCurrentTime();
        if (typeof t === 'number' && t >= endSec - 0.15) {
          yt.pauseVideo();
          setIsPlaying(false);
          if (onEnded && !endedFiredRef.current) {
            endedFiredRef.current = true;
            onEnded();
          }
        }
      } catch {
        // Ignore transient state errors
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [isReady, endSec, onEnded]);

  const handleReplay = () => {
    const yt = playerRef.current;
    if (!yt) return;
    endedFiredRef.current = false;
    yt.seekTo(startSec, true);
    yt.playVideo();
    setIsPlaying(true);
  };

  const handleTogglePlay = () => {
    const yt = playerRef.current;
    if (!yt) return;
    if (isPlaying) {
      yt.pauseVideo();
      setIsPlaying(false);
    } else {
      const t = yt.getCurrentTime();
      if (t >= endSec - 0.25) {
        endedFiredRef.current = false;
        yt.seekTo(startSec, true);
      }
      yt.playVideo();
      setIsPlaying(true);
    }
  };

  return (
    <div className="bg-black rounded-xl overflow-hidden border border-slate-200 dark:border-white/[0.1]">
      <div className="relative aspect-video w-full bg-[#0A0B0E]">
        <div ref={containerRef} className="w-full h-full" />
        {!isReady && !errorMsg && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#0A0B0E] text-neutral-300 text-xs">
            <Loader2 className="w-5 h-5 animate-spin text-[#D4AF37]" />
            Loading clip window ({formatVideoTimestamp(startSec)}–{formatVideoTimestamp(endSec)})...
          </div>
        )}
        {errorMsg && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-4 text-center bg-[#0A0B0E]">
            <p className="text-xs text-neutral-300">{errorMsg}</p>
            <button
              type="button"
              onClick={onFallbackTo2D}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#D4AF37] text-[#0E0F12] cursor-pointer"
            >
              Switch to 2D Court Replay
            </button>
          </div>
        )}
      </div>
      <div className="px-3 py-2 bg-[#14151A] flex items-center justify-between gap-2 text-xs text-neutral-200">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleTogglePlay}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#D4AF37] text-[#0E0F12] font-semibold cursor-pointer"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            onClick={handleReplay}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-white cursor-pointer"
            title="Replay clip"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono text-[10px] text-neutral-400 ml-1">
            {formatVideoTimestamp(startSec)}–{formatVideoTimestamp(endSec)}
          </span>
        </div>
        <button
          type="button"
          onClick={onFallbackTo2D}
          className="text-[11px] font-medium text-[#F3D06B] hover:underline cursor-pointer"
        >
          2D Court
        </button>
      </div>
    </div>
  );
};

export const PlayerPortalView: React.FC<PlayerPortalViewProps> = ({
  teamAccount,
  opponent,
  player,
  possessions,
  positions,
  bin,
  binClips,
  onExitPreview,
}) => {
  const { isDark, toggleTheme } = useTheme();
  const [logoFailed, setLogoFailed] = useState<boolean>(false);
  const [activeClipIndex, setActiveClipIndex] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<'video' | 'court'>('court');
  const [autoAdvance, setAutoAdvance] = useState<boolean>(false);
  const [pdfToast, setPdfToast] = useState<boolean>(false);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const logoSrc = isDark ? DARK_LOGO_SRC : LIGHT_LOGO_SRC;
  const logoBlend = isDark ? 'mix-blend-lighten' : 'mix-blend-multiply';
  const teamBadgeText = getContrastTextColor(teamAccount.primaryColor);

  useEffect(() => {
    setLogoFailed(false);
  }, [logoSrc]);

  // Matchup alerts (position-weighted + hand + tags)
  const alerts = useMemo(
    () => (player ? buildMatchupAlerts(player, positions) : []),
    [player, positions]
  );

  // Benchmark grades for the player stat strip
  const benchmarks = useMemo(
    () => (player ? evaluatePlayerBenchmarks(player, positions) : []),
    [player, positions]
  );

  const binClipNotesMap = useMemo(() => {
    const map = new Map<string, string>();
    if (binClips) {
      for (const bc of binClips) {
        if (bc.note) map.set(bc.possession_id, bc.note);
      }
    }
    return map;
  }, [binClips]);

  // Select top 5–8 tagged clips for this matchup or bin
  const clipSelection = useMemo(() => {
    const binIds = bin && binClips ? binClips.map((c) => c.possession_id) : undefined;
    return selectPortalMatchupClips({
      player,
      possessions,
      binClipIds: binIds,
      maxClips: 8,
      minTarget: 5,
    });
  }, [player, possessions, bin, binClips]);

  const clips = clipSelection.clips;
  const videoClipCount = useMemo(() => clips.filter(hasVideoTimestamp).length, [clips]);

  const activeClip =
    activeClipIndex !== null && clips[activeClipIndex] ? clips[activeClipIndex] : null;

  const openClipAt = useCallback(
    (idx: number, autoPlayQueue = false) => {
      const target = clips[idx];
      if (!target) return;
      setActiveClipIndex(idx);
      setAutoAdvance(autoPlayQueue);
      setViewMode(hasVideoTimestamp(target) ? 'video' : 'court');
      window.setTimeout(() => {
        stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    },
    [clips]
  );

  const handleClipEnded = useCallback(() => {
    if (!autoAdvance || activeClipIndex === null) return;
    const nextIdx = activeClipIndex + 1;
    if (nextIdx < clips.length) {
      openClipAt(nextIdx, true);
    } else {
      setAutoAdvance(false);
    }
  }, [autoAdvance, activeClipIndex, clips.length, openClipAt]);

  const handleDownloadPdf = () => {
    exportPlayerPortalPdf({
      teamAccount,
      opponent,
      player,
      alerts,
      clips,
      positions,
      binTitle: bin?.name ?? null,
    });
    setPdfToast(true);
    window.setTimeout(() => setPdfToast(false), 2400);
  };

  const fgGrade = benchmarks.find((b) => b.metric === 'FG%')?.grade;
  const tpGrade = benchmarks.find((b) => b.metric === '3P%')?.grade;
  const ftGrade = benchmarks.find((b) => b.metric === 'FT%')?.grade;

  const statColor = (grade?: 'emerald' | 'gold' | 'red') => {
    if (grade === 'emerald') return 'text-[#059669] dark:text-[#10B981]';
    if (grade === 'red') return 'text-[#DC2626] dark:text-[#EF4444]';
    if (grade === 'gold') return 'text-[#9A7214] dark:text-[#F3D06B]';
    return 'text-slate-900 dark:text-white';
  };

  return (
    <div className="min-h-screen bg-[#F4F5F7] dark:bg-[#0E0F12] text-[#0F172A] dark:text-white transition-colors duration-150 pb-28">
      {/* Top Team-Branded Accent Strip */}
      <div
        className="h-1 w-full sticky top-0 z-40"
        style={{ backgroundColor: teamAccount.primaryColor }}
      />

      {/* Clean Read-Only Mobile Header */}
      <header className="sticky top-1 z-30 bg-white/95 dark:bg-[#18191D]/95 backdrop-blur-md border-b border-slate-200 dark:border-white/[0.08]">
        <div className="max-w-lg mx-auto px-4 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {onExitPreview && (
              <button
                type="button"
                onClick={onExitPreview}
                aria-label="Back to Coach Workspace"
                title="Back to Coach Workspace"
                className="p-1.5 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-300 hover:border-[#B48A1E] dark:hover:border-[#D4AF37] cursor-pointer shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div className="h-10 w-28 overflow-hidden flex items-center shrink-0">
              {!logoFailed ? (
                <img
                  src={logoSrc}
                  alt="Aureon Coach"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className={`w-full h-full object-contain scale-[1.4] ${logoBlend} select-none pointer-events-none`}
                />
              ) : (
                <span className="font-display font-extrabold tracking-tight text-xs text-slate-900 dark:text-white">
                  Aureon <span className="text-[#B48A1E] dark:text-[#F3D06B]">Coach</span>
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className="px-2 py-1 rounded-md text-[10px] font-mono font-bold tracking-wide"
              style={{
                backgroundColor: teamAccount.primaryColor,
                color: teamBadgeText,
              }}
            >
              {teamAccount.code} SCOUT
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-[#F3D06B] cursor-pointer"
            >
              {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Mobile-First Scouting Packet Container */}
      <main className="max-w-lg mx-auto px-4 pt-4 space-y-4">
        {/* Preview Indicator Banner (only visible when coach previews inside app) */}
        {onExitPreview && (
          <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-[#D4AF37]/12 border border-[#B48A1E]/35 dark:border-[#D4AF37]/30 flex items-center justify-between gap-2 text-[11px]">
            <span className="font-medium text-[#9A7214] dark:text-[#F3D06B]">
              Player Portal Preview · Read-Only Mobile View
            </span>
            <button
              type="button"
              onClick={onExitPreview}
              className="font-semibold text-slate-900 dark:text-white underline cursor-pointer shrink-0"
            >
              Exit Preview
            </button>
          </div>
        )}

        {/* TOP CARD: Direct Matchup Scouting Card */}
        {player ? (
          <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.08] rounded-2xl overflow-hidden shadow-sm">
            {/* Branded Sub-Header Strip */}
            <div
              className="px-4 py-2 flex items-center justify-between text-[10px] font-mono uppercase tracking-wider font-semibold"
              style={{
                backgroundColor: teamAccount.primaryColor,
                color: teamBadgeText,
              }}
            >
              <span>Direct Matchup Assignment</span>
              <span>{opponent ? `vs. ${opponent.code}` : teamAccount.code}</span>
            </div>

            <div className="p-4 space-y-4">
              {/* Opponent Identity Row */}
              <div className="flex items-center gap-4">
                <div
                  className="w-20 h-20 rounded-2xl overflow-hidden flex items-center justify-center shrink-0 border-2 bg-slate-100 dark:bg-[#0E0F12] shadow-xs"
                  style={{ borderColor: opponent?.primaryColor ?? teamAccount.primaryColor }}
                >
                  {player.photoDataUrl ? (
                    <img
                      src={player.photoDataUrl}
                      alt={player.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center">
                      <span className="font-mono text-2xl font-extrabold text-slate-900 dark:text-white leading-none">
                        #{player.number}
                      </span>
                      <span className="text-[9px] font-mono text-slate-500 dark:text-neutral-400 mt-1">
                        {formatPlayerPosition(player).split(' / ')[0]}
                      </span>
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-extrabold text-[#9A7214] dark:text-[#F3D06B]">
                      #{player.number}
                    </span>
                    {opponent && (
                      <span
                        className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold text-white"
                        style={{ backgroundColor: opponent.primaryColor }}
                      >
                        {opponent.name}
                      </span>
                    )}
                  </div>
                  <h1 className="text-xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight truncate mt-0.5">
                    {player.name}
                  </h1>

                  {/* Position, Height, Hand */}
                  <div className="flex flex-wrap items-center gap-1.5 mt-2">
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-[11px] font-mono font-semibold text-slate-900 dark:text-white">
                      {formatPlayerPosition(player)}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-[11px] font-mono text-slate-700 dark:text-neutral-200">
                      {player.heightCm} cm ({formatHeightImperial(player.heightCm)})
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-sky-50 dark:bg-sky-500/12 border border-sky-200 dark:border-sky-500/30 text-[11px] font-mono font-semibold text-sky-700 dark:text-sky-300 inline-flex items-center gap-1">
                      <Compass className="w-3 h-3" />
                      {player.dominantHand} Hand
                    </span>
                  </div>
                </div>
              </div>

              {/* Compact 6-Stat Strip */}
              <div className="grid grid-cols-6 gap-1 bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.06] rounded-xl px-1.5 py-2.5 text-center font-mono tabular-nums">
                <div>
                  <div className="text-[9px] text-slate-500 dark:text-neutral-500">PPG</div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white mt-0.5">
                    {player.stats.ppg.toFixed(1)}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-slate-500 dark:text-neutral-500">FG%</div>
                  <div className={`text-xs font-bold mt-0.5 ${statColor(fgGrade)}`}>
                    {player.stats.fgPct.toFixed(0)}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-slate-500 dark:text-neutral-500">3P%</div>
                  <div className={`text-xs font-bold mt-0.5 ${statColor(tpGrade)}`}>
                    {player.stats.threePct.toFixed(0)}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-slate-500 dark:text-neutral-500">FT%</div>
                  <div className={`text-xs font-bold mt-0.5 ${statColor(ftGrade)}`}>
                    {player.stats.ftPct.toFixed(0)}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-slate-500 dark:text-neutral-500">AST</div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white mt-0.5">
                    {player.stats.ast.toFixed(1)}
                  </div>
                </div>
                <div>
                  <div className="text-[9px] text-slate-500 dark:text-neutral-500">TOV</div>
                  <div className="text-xs font-bold text-slate-700 dark:text-neutral-300 mt-0.5">
                    {player.stats.tov.toFixed(1)}
                  </div>
                </div>
              </div>

              {/* Position-Weighted Tactical Alerts ("Force Left", "Close Out Hard", etc.) */}
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-neutral-400">
                  <ShieldAlert className="w-3.5 h-3.5 text-[#B48A1E] dark:text-[#F3D06B]" />
                  Key Matchup Alerts
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {alerts.map((alert) => {
                    const style = ALERT_TONE_STYLES[alert.tone];
                    return (
                      <div
                        key={alert.id}
                        className={`rounded-xl border px-3 py-2.5 ${style.box}`}
                      >
                        <div className={`flex items-center gap-1.5 text-xs font-bold ${style.title}`}>
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`} />
                          {alert.label}
                        </div>
                        <p className="text-[11px] text-slate-700 dark:text-neutral-300 mt-1 leading-snug">
                          {alert.detail}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Coach Scouting Note */}
              {player.scoutingNote && (
                <div className="rounded-xl bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.06] px-3.5 py-2.5">
                  <div className="text-[9px] font-mono uppercase tracking-wider font-bold text-[#9A7214] dark:text-[#F3D06B]">
                    Coach Note
                  </div>
                  <p className="text-xs text-slate-700 dark:text-neutral-200 mt-1 leading-relaxed">
                    {player.scoutingNote}
                  </p>
                </div>
              )}
            </div>
          </section>
        ) : (
          /* Bin-only / Team Film Packet Header Card */
          <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.08] rounded-2xl overflow-hidden shadow-sm">
            <div
              className="px-4 py-2 flex items-center justify-between text-[10px] font-mono uppercase tracking-wider font-semibold"
              style={{
                backgroundColor: teamAccount.primaryColor,
                color: teamBadgeText,
              }}
            >
              <span>Team Film Packet</span>
              <span>{teamAccount.code}</span>
            </div>
            <div className="p-4 space-y-1.5">
              <h1 className="text-xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight">
                {bin?.name ?? 'Pre-Game Scouting Packet'}
              </h1>
              <p className="text-xs text-slate-600 dark:text-neutral-400">
                Curated by {teamAccount.coachName} · {clips.length} tagged scouting clips ready to study.
              </p>
            </div>
          </section>
        )}

        {/* Active Playback Stage (appears smoothly when a player taps any clip) */}
        <div ref={stageRef}>
          {activeClip && activeClipIndex !== null && (
            <section className="bg-white dark:bg-[#18191D] border border-[#B48A1E]/40 dark:border-[#D4AF37]/35 rounded-2xl overflow-hidden shadow-md">
              <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-[#14151A] border-b border-slate-200 dark:border-white/[0.06] flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white truncate">
                    <span className="font-mono text-[#9A7214] dark:text-[#F3D06B]">
                      #{activeClipIndex + 1}/{clips.length}
                    </span>
                    <span className="truncate">{formatSetLabel(activeClip.detected_set)}</span>
                  </div>
                  <div className="text-[10px] font-mono text-slate-500 dark:text-neutral-400 truncate mt-0.5">
                    Q{activeClip.period} {formatGameClock(activeClip.game_clock_ms)} ·{' '}
                    {formatCoverageLabel(activeClip.defensive_coverage)} ·{' '}
                    {formatOutcomeLabel(activeClip.outcome)}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {hasVideoTimestamp(activeClip) && (
                    <button
                      type="button"
                      onClick={() => setViewMode((m) => (m === 'video' ? 'court' : 'video'))}
                      className="px-2 py-1 rounded-md text-[10px] font-semibold bg-white dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 cursor-pointer"
                    >
                      {viewMode === 'video' ? '2D' : 'Video'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAutoAdvance(false);
                      setActiveClipIndex(null);
                    }}
                    aria-label="Close clip player"
                    className="p-1.5 rounded-lg text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-white/[0.08] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-2.5">
                {viewMode === 'video' && hasVideoTimestamp(activeClip) ? (
                  <PortalYouTubeClipPlayer
                    clip={activeClip}
                    onEnded={handleClipEnded}
                    onFallbackTo2D={() => setViewMode('court')}
                  />
                ) : (
                  <FibaCourtSimulator
                    possession={activeClip}
                    teamAccount={teamAccount}
                    autoPlay={true}
                    compact={true}
                    forceCamera="half"
                    loop={!autoAdvance}
                    readOnly={true}
                    onClipComplete={autoAdvance ? handleClipEnded : undefined}
                  />
                )}
              </div>

              {/* Prev / Next Clip Navigation */}
              <div className="px-3.5 py-2 border-t border-slate-200 dark:border-white/[0.06] flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  disabled={activeClipIndex <= 0}
                  onClick={() => openClipAt(activeClipIndex - 1, autoAdvance)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-medium bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-200 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Prev Clip
                </button>
                <span className="text-[10px] font-mono text-slate-500 dark:text-neutral-400">
                  {activeClip.drive_direction !== 'None'
                    ? `Drive: ${activeClip.drive_direction}`
                    : activeClip.id}
                </span>
                <button
                  type="button"
                  disabled={activeClipIndex >= clips.length - 1}
                  onClick={() => openClipAt(activeClipIndex + 1, autoAdvance)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-medium bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-200 disabled:opacity-40 cursor-pointer"
                >
                  Next Clip
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </section>
          )}
        </div>

        {/* FILM STRIP: 1-Tap Vertical List of Top 5–8 Tagged Clips */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div>
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Film className="w-4 h-4 text-[#B48A1E] dark:text-[#F3D06B]" />
                Film Strip ({clips.length} Clips)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5">
                {clipSelection.source === 'bin'
                  ? 'Tap any clip to study film or 2D spacing.'
                  : clipSelection.directCount > 0
                  ? `${clipSelection.directCount} direct matchup reps · Tap to play instantly.`
                  : `Key ${opponent?.name ?? 'opponent'} possessions · Tap to play instantly.`}
              </p>
            </div>

            {clips.length > 0 && (
              <button
                type="button"
                onClick={() => openClipAt(0, true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] transition-colors shrink-0 cursor-pointer"
              >
                <Play className="w-3 h-3 fill-current" />
                {videoClipCount > 0 ? `Play All (${videoClipCount} Video)` : 'Play All'}
              </button>
            )}
          </div>

          {clips.length === 0 ? (
            <div className="bg-white dark:bg-[#18191D] border border-dashed border-slate-300 dark:border-white/[0.12] rounded-2xl p-8 text-center">
              <Target className="w-6 h-6 text-slate-400 dark:text-neutral-500 mx-auto mb-2" />
              <p className="text-xs text-slate-600 dark:text-neutral-400">
                No tagged clips are assigned to this packet yet.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {clips.map((clip, idx) => {
                const isSelected = activeClipIndex === idx;
                const isRealVideo = hasVideoTimestamp(clip);
                const bh = getPlayerById(clip.ball_handler_id);
                const binNote = binClipNotesMap.get(clip.id);
                const isScored = clip.points > 0;

                return (
                  <button
                    key={`${clip.id}-${idx}`}
                    type="button"
                    onClick={() => openClipAt(idx, false)}
                    className={`w-full text-left rounded-xl p-3.5 border transition-all active:scale-[0.99] cursor-pointer flex items-start gap-3 ${
                      isSelected
                        ? 'bg-amber-50/90 dark:bg-[#D4AF37]/14 border-[#B48A1E] dark:border-[#D4AF37] shadow-xs'
                        : 'bg-white dark:bg-[#18191D] border-slate-200 dark:border-white/[0.07] hover:border-[#B48A1E]/45 dark:hover:border-[#D4AF37]/40'
                    }`}
                  >
                    {/* Play Number Badge */}
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 font-mono text-xs font-bold border ${
                        isSelected
                          ? 'bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] border-[#B48A1E]'
                          : isRealVideo
                          ? 'bg-emerald-50 dark:bg-[#10B981]/15 text-[#059669] dark:text-[#10B981] border-emerald-200 dark:border-[#10B981]/30'
                          : 'bg-slate-100 dark:bg-[#0E0F12] text-slate-700 dark:text-neutral-200 border-slate-200 dark:border-white/[0.08]'
                      }`}
                    >
                      {isSelected ? <Play className="w-3.5 h-3.5 fill-current" /> : idx + 1}
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-sm font-display font-bold text-slate-900 dark:text-white truncate">
                            {formatSetLabel(clip.detected_set)}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-neutral-400">
                            Q{clip.period} {formatGameClock(clip.game_clock_ms)} ·{' '}
                            {formatCoverageLabel(clip.defensive_coverage)}
                            {!player && bh ? ` · #${bh.number} ${bh.name}` : ''}
                          </div>
                        </div>

                        <span
                          className={`text-[11px] font-mono font-bold shrink-0 ${
                            isScored
                              ? 'text-[#DC2626] dark:text-[#EF4444]'
                              : clip.outcome === 'Turnover'
                              ? 'text-[#059669] dark:text-[#10B981]'
                              : 'text-slate-600 dark:text-neutral-400'
                          }`}
                        >
                          {formatOutcomeLabel(clip.outcome)}
                          {clip.points > 0 ? ` +${clip.points}` : ''}
                        </span>
                      </div>

                      {/* Tags row: Video vs 2D + Actions + Direction */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isRealVideo ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 dark:bg-[#10B981]/15 border border-emerald-200 dark:border-[#10B981]/30 text-[10px] font-mono font-semibold text-[#059669] dark:text-[#10B981]">
                            <Video className="w-2.5 h-2.5" />
                            YouTube {formatVideoTimestamp(clip.video_start_sec)}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-white/[0.05] text-[10px] font-mono font-medium text-slate-600 dark:text-neutral-300">
                            <Film className="w-2.5 h-2.5" />
                            2D Court Replay
                          </span>
                        )}
                        {clip.drive_direction !== 'None' && (
                          <span className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-500/12 text-[10px] font-mono font-medium text-sky-700 dark:text-sky-300">
                            {clip.drive_direction}
                          </span>
                        )}
                        {clip.actions?.slice(0, 2).map((act, aIdx) => (
                          <span
                            key={`${act.type}-${aIdx}`}
                            className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-[#D4AF37]/12 text-[10px] font-mono text-[#9A7214] dark:text-[#F3D06B]"
                          >
                            {formatActionLabel(act.type)}
                          </span>
                        ))}
                      </div>

                      {binNote && (
                        <p className="text-[11px] text-slate-600 dark:text-neutral-300 italic leading-snug pt-0.5">
                          “{binNote}”
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Subtle Branded Footer */}
        <footer className="pt-3 pb-2 text-center text-[10px] font-mono text-slate-400 dark:text-neutral-500">
          Aureon Coach Player Portal · {teamAccount.name} ({teamAccount.code}) · Read-Only Scout
        </footer>
      </main>

      {/* STICKY BOTTOM ACTION: 1-Tap "Download Game Plan PDF" */}
      <div className="fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-[#18191D]/95 backdrop-blur-md border-t border-slate-200 dark:border-white/[0.08] px-4 py-3">
        <div className="max-w-lg mx-auto">
          <button
            type="button"
            onClick={handleDownloadPdf}
            className="w-full h-12 rounded-xl font-display font-bold text-sm flex items-center justify-center gap-2 shadow-lg transition-transform active:scale-[0.98] cursor-pointer"
            style={{
              backgroundColor: teamAccount.primaryColor,
              color: teamBadgeText,
            }}
          >
            <FileDown className="w-4 h-4" />
            {pdfToast ? 'Game Plan PDF Saved!' : 'Download Game Plan PDF'}
          </button>
        </div>
      </div>
    </div>
  );
};
