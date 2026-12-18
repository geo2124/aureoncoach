import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Film,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Video,
  X,
} from 'lucide-react';
import { Possession, TeamAccount } from '../types/aureon';
import {
  formatActionLabel,
  formatCoverageLabel,
  formatGameClock,
  formatOutcomeLabel,
  formatSetLabel,
  getPlayerById,
} from '../utils/analytics';
import {
  formatVideoTimestamp,
  loadYouTubeIframeApi,
  YTPlayerInstance,
} from '../utils/youtube';
import { useBridge } from '../context/BridgeContext';

interface FilmPlaylistModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  clips: Possession[];
  teamAccount: TeamAccount;
  initialIndex?: number;
  actionLabel?: string;
}

const SPEED_OPTIONS = [0.5, 1, 1.5] as const;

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

export const FilmPlaylistModal: React.FC<FilmPlaylistModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  clips,
  teamAccount,
  initialIndex = 0,
  actionLabel,
}) => {
  const { requestClipDownload, downloadingClipId, isSettingsOpen, offlineFallback } =
    useBridge();

  const [activeIndex, setActiveIndex] = useState<number>(initialIndex);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [isFinished, setIsFinished] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [currentSec, setCurrentSec] = useState<number>(0);
  const [isApiReady, setIsApiReady] = useState<boolean>(false);
  const [playerError, setPlayerError] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const loadedVideoIdRef = useRef<string | null>(null);
  const activeIndexRef = useRef<number>(0);
  const clipsRef = useRef<Possession[]>(clips);
  const advancingRef = useRef<boolean>(false);

  const safeIndex = clips.length > 0 ? Math.min(Math.max(0, activeIndex), clips.length - 1) : 0;
  const activeClip = clips[safeIndex] ?? null;
  const activeWindow = useMemo(
    () => (activeClip ? getClipWindow(activeClip) : { startSec: 0, endSec: 12 }),
    [activeClip]
  );

  clipsRef.current = clips;
  activeIndexRef.current = safeIndex;

  // Reset queue cursor whenever modal opens
  useEffect(() => {
    if (isOpen) {
      const bounded =
        clips.length > 0 ? Math.min(Math.max(0, initialIndex), clips.length - 1) : 0;
      setActiveIndex(bounded);
      setIsFinished(false);
      setIsPlaying(true);
      setPlayerError(null);
      if (clips[bounded]) {
        setCurrentSec(getClipWindow(clips[bounded]).startSec);
      }
    }
  }, [isOpen, initialIndex, clips]);

  // Prevent background page scroll while theatre modal is open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  const advanceToNext = useCallback((isAuto = false) => {
    const list = clipsRef.current;
    if (list.length === 0) return;
    const cur = activeIndexRef.current;
    if (cur >= list.length - 1) {
      if (isAuto) {
        setIsFinished(true);
        setIsPlaying(false);
        try {
          playerRef.current?.pauseVideo();
        } catch {
          // Ignore player errors
        }
      } else {
        setActiveIndex(0);
        setIsFinished(false);
      }
      return;
    }
    setActiveIndex(cur + 1);
    setIsFinished(false);
  }, []);

  const goToPrev = useCallback(() => {
    if (clips.length === 0) return;
    setIsFinished(false);
    setActiveIndex((prev) => (prev <= 0 ? clips.length - 1 : prev - 1));
  }, [clips.length]);

  const handleTogglePlay = useCallback(() => {
    const player = playerRef.current;
    if (!player || !activeClip) return;
    if (isFinished) {
      setIsFinished(false);
      setActiveIndex(0);
      const firstWin = getClipWindow(clips[0]);
      try {
        if (loadedVideoIdRef.current === clips[0].video_id) {
          player.seekTo(firstWin.startSec, true);
          player.playVideo();
        } else if (clips[0].video_id) {
          loadedVideoIdRef.current = clips[0].video_id;
          player.loadVideoById({
            videoId: clips[0].video_id,
            startSeconds: firstWin.startSec,
          });
        }
        setIsPlaying(true);
      } catch {
        // Ignore player errors
      }
      return;
    }

    try {
      const state = player.getPlayerState();
      if (state === 1) {
        player.pauseVideo();
        setIsPlaying(false);
      } else {
        player.playVideo();
        setIsPlaying(true);
      }
    } catch {
      // Ignore player errors
    }
  }, [activeClip, clips, isFinished]);

  const handleReplayClip = useCallback(() => {
    const player = playerRef.current;
    if (!player || !activeClip) return;
    setIsFinished(false);
    setCurrentSec(activeWindow.startSec);
    try {
      player.seekTo(activeWindow.startSec, true);
      player.playVideo();
      setIsPlaying(true);
    } catch {
      // Ignore player errors
    }
  }, [activeClip, activeWindow.startSec]);

  const handleSpeedChange = (rate: number) => {
    setPlaybackRate(rate);
    try {
      playerRef.current?.setPlaybackRate(rate);
    } catch {
      // Ignore player errors
    }
  };

  // Mount YouTube IFrame Player into isolated child node
  useEffect(() => {
    if (!isOpen || !activeClip?.video_id) return;

    let cancelled = false;
    setIsApiReady(false);
    setPlayerError(null);

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !containerRef.current) return;

        // Destroy any previous instance
        if (playerRef.current) {
          try {
            playerRef.current.destroy();
          } catch {
            // Ignore cleanup errors
          }
          playerRef.current = null;
        }

        // Create isolated mount node so YouTube iframe replacement never breaks React DOM
        containerRef.current.innerHTML = '';
        const mountEl = document.createElement('div');
        mountEl.className = 'w-full h-full';
        containerRef.current.appendChild(mountEl);

        const initialWin = getClipWindow(clipsRef.current[activeIndexRef.current] ?? activeClip);
        const startVideoId = (clipsRef.current[activeIndexRef.current] ?? activeClip).video_id!;
        loadedVideoIdRef.current = startVideoId;

        const instance = new YT.Player(mountEl, {
          videoId: startVideoId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            controls: 1,
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            start: Math.floor(initialWin.startSec),
            origin: window.location.origin,
          },
          events: {
            onReady: (event) => {
              if (cancelled) return;
              setIsApiReady(true);
              try {
                event.target.seekTo(initialWin.startSec, true);
                event.target.setPlaybackRate(playbackRate);
                event.target.playVideo();
                setIsPlaying(true);
              } catch {
                // Ignore autoplay restrictions
              }
            },
            onStateChange: (event) => {
              if (cancelled) return;
              if (event.data === YT.PlayerState.PLAYING) {
                advancingRef.current = false;
                setIsPlaying(true);
              } else if (event.data === YT.PlayerState.PAUSED) {
                setIsPlaying(false);
              } else if (event.data === YT.PlayerState.ENDED && !advancingRef.current) {
                advancingRef.current = true;
                advanceToNext(true);
              }
            },
            onError: () => {
              if (cancelled) return;
              setPlayerError('YouTube could not play this clip. It may be private or embed-disabled.');
            },
          },
        });

        playerRef.current = instance;
      })
      .catch(() => {
        if (!cancelled) {
          setPlayerError('Could not load YouTube IFrame Player API.');
        }
      });

    return () => {
      cancelled = true;
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // Ignore cleanup errors
        }
        playerRef.current = null;
      }
      loadedVideoIdRef.current = null;
      if (containerRef.current) {
        containerRef.current.innerHTML = '';
      }
    };
    // Only re-create player on modal open/close
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Seek or switch video smoothly when active clip index changes
  useEffect(() => {
    if (!isOpen || !isApiReady || !playerRef.current || !activeClip?.video_id) return;
    const player = playerRef.current;
    const { startSec } = getClipWindow(activeClip);
    advancingRef.current = true;
    setCurrentSec(startSec);
    setPlayerError(null);

    try {
      if (loadedVideoIdRef.current === activeClip.video_id) {
        player.seekTo(startSec, true);
        if (!isFinished) player.playVideo();
      } else {
        loadedVideoIdRef.current = activeClip.video_id;
        player.loadVideoById({
          videoId: activeClip.video_id,
          startSeconds: startSec,
        });
      }
      player.setPlaybackRate(playbackRate);
    } catch {
      // Ignore transient player exceptions
    }

    const releaseTimer = window.setTimeout(() => {
      advancingRef.current = false;
    }, 650);

    return () => window.clearTimeout(releaseTimer);
  }, [isOpen, isApiReady, safeIndex, activeClip, isFinished, playbackRate]);

  // Poll timestamp to enforce exact stop at video_end_sec and auto-advance
  useEffect(() => {
    if (!isOpen || !isApiReady || !activeClip || isFinished) return;
    const { endSec } = getClipWindow(activeClip);

    const interval = window.setInterval(() => {
      const player = playerRef.current;
      if (!player) return;
      try {
        const t = player.getCurrentTime();
        if (Number.isFinite(t)) {
          setCurrentSec(t);
        }
        if (
          !advancingRef.current &&
          player.getPlayerState() === 1 &&
          t >= endSec - 0.08
        ) {
          advancingRef.current = true;
          advanceToNext(true);
        }
      } catch {
        // Ignore polling errors
      }
    }, 150);

    return () => window.clearInterval(interval);
  }, [isOpen, isApiReady, activeClip, isFinished, advanceToNext]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (isSettingsOpen || offlineFallback) return;
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === ' ') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        advanceToNext(false);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSettingsOpen, offlineFallback, onClose, handleTogglePlay, advanceToNext, goToPrev]);

  if (!isOpen || !activeClip) return null;

  const bh = getPlayerById(activeClip.ball_handler_id);
  const clipDuration = Math.max(1, activeWindow.endSec - activeWindow.startSec);
  const elapsedInClip = Math.min(clipDuration, Math.max(0, currentSec - activeWindow.startSec));
  const progressPct = Math.min(100, (elapsedInClip / clipDuration) * 100);
  const primaryActionName =
    actionLabel ||
    (activeClip.actions && activeClip.actions.length > 0
      ? formatActionLabel(activeClip.actions[0].type)
      : '—');
  const isDownloadingActive = downloadingClipId === activeClip.id;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-2 sm:p-5 bg-slate-900/65 dark:bg-black/85 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="w-full max-w-[1280px] max-h-[94vh] flex flex-col rounded-2xl bg-white dark:bg-[#141519] border border-slate-200 dark:border-white/[0.12] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Theatre Modal Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/40 dark:border-[#D4AF37]/40 flex items-center justify-center shrink-0">
              <Film className="w-4 h-4 text-[#9A7214] dark:text-[#F3D06B]" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white truncate">
                {title}
              </h2>
              <p className="text-[11px] text-slate-600 dark:text-neutral-400 truncate">
                {subtitle ?? `${teamAccount.name} · Auto-playing ${clips.length} real YouTube clips`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void requestClipDownload(activeClip, teamAccount.code)}
              disabled={isDownloadingActive}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 dark:bg-[#0E0F12] border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
            >
              {isDownloadingActive ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Exporting...
                </>
              ) : (
                <>
                  <Video className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Download Video MP4</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close film playlist"
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body: Video Stage + Queue */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[1fr_320px] overflow-hidden">
          {/* LEFT: Video Player + Overlay Badge + Precision Controls */}
          <div className="flex flex-col min-w-0 bg-slate-950">
            <div className="relative w-full aspect-video bg-black overflow-hidden">
              <div ref={containerRef} className="w-full h-full" />

              {/* High-Contrast Film Overlay Badge (Set / Coverage / Action / Outcome) */}
              <div className="pointer-events-none absolute top-3 left-3 right-3 flex flex-wrap items-start justify-between gap-2 z-10">
                <div className="inline-flex flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-2 rounded-xl bg-black/82 border border-white/15 backdrop-blur-md text-white shadow-xl">
                  <span className="font-mono text-[10px] font-bold tracking-wider uppercase text-[#F3D06B]">
                    CLIP {safeIndex + 1} / {clips.length}
                  </span>
                  <span className="h-3 w-px bg-white/20" />
                  <div className="text-[11px] leading-tight">
                    <span className="text-neutral-400 mr-1">Set</span>
                    <span className="font-semibold text-white">
                      {formatSetLabel(activeClip.detected_set)}
                    </span>
                  </div>
                  <span className="h-3 w-px bg-white/20" />
                  <div className="text-[11px] leading-tight">
                    <span className="text-neutral-400 mr-1">Cov</span>
                    <span className="font-semibold text-white">
                      {formatCoverageLabel(activeClip.defensive_coverage)}
                    </span>
                  </div>
                  <span className="h-3 w-px bg-white/20" />
                  <div className="text-[11px] leading-tight">
                    <span className="text-neutral-400 mr-1">Action</span>
                    <span className="font-semibold text-[#F3D06B]">{primaryActionName}</span>
                  </div>
                  <span className="h-3 w-px bg-white/20" />
                  <div className="text-[11px] leading-tight font-semibold">
                    <span
                      className={
                        activeClip.points > 0
                          ? activeClip.offense_team === 'OUR'
                            ? 'text-[#34D399]'
                            : 'text-[#F87171]'
                          : 'text-neutral-200'
                      }
                    >
                      {formatOutcomeLabel(activeClip.outcome)}
                      {activeClip.points > 0 ? ` (+${activeClip.points})` : ''}
                    </span>
                  </div>
                </div>
              </div>

              {playerError && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 bg-black/90 text-center space-y-3">
                  <div className="text-sm font-semibold text-white">{playerError}</div>
                  <button
                    type="button"
                    onClick={() => advanceToNext(false)}
                    className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#D4AF37] text-[#0E0F12] cursor-pointer"
                  >
                    Skip to Next Clip
                  </button>
                </div>
              )}

              {isFinished && !playerError && (
                <div className="absolute inset-0 z-20 flex flex-col items-center justify-center p-6 bg-black/80 text-center space-y-3">
                  <div className="text-base font-display font-bold text-white">
                    Playlist Complete ({clips.length} Clips)
                  </div>
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#D4AF37] text-[#0E0F12] hover:bg-[#F3D06B] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Replay All Clips
                  </button>
                </div>
              )}
            </div>

            {/* Progress Bar within active clip window */}
            <div className="h-1 w-full bg-white/10">
              <div
                className="h-full bg-[#D4AF37] transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>

            {/* Playback Controls Bar */}
            <div className="px-4 py-3 bg-white dark:bg-[#18191D] border-t border-slate-200 dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={goToPrev}
                  aria-label="Previous clip"
                  className="p-2 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/60 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  aria-label={isPlaying ? 'Pause' : 'Play'}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] cursor-pointer"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5 fill-current" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 fill-current" />
                      {isFinished ? 'Replay All' : 'Play'}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleReplayClip}
                  title="Replay current clip"
                  aria-label="Replay current clip"
                  className="p-2 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/60 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => advanceToNext(false)}
                  aria-label="Next clip"
                  className="p-2 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/60 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>

                <span className="ml-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-neutral-400">
                  {formatVideoTimestamp(currentSec)} / {formatVideoTimestamp(activeWindow.endSec)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="hidden sm:flex items-center gap-1 text-[11px] text-slate-500 dark:text-neutral-500 mr-1">
                  Q{activeClip.period} {formatGameClock(activeClip.game_clock_ms)} · #{bh?.number}
                </div>
                <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08]">
                  {SPEED_OPTIONS.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => handleSpeedChange(rate)}
                      className={`px-2 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors cursor-pointer ${
                        playbackRate === rate
                          ? 'bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12]'
                          : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {rate}x
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: Clip Queue List */}
          <aside className="flex flex-col min-h-0 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-white/[0.08] bg-slate-50 dark:bg-[#0E0F12]">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-white/[0.06] flex items-center justify-between shrink-0">
              <span className="text-xs font-display font-bold text-slate-900 dark:text-white">
                Playlist Queue
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-neutral-400">
                {safeIndex + 1} / {clips.length}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-200/70 dark:divide-white/[0.05] max-h-60 lg:max-h-none">
              {clips.map((clip, idx) => {
                const win = getClipWindow(clip);
                const isActive = idx === safeIndex;
                const pAction =
                  actionLabel ||
                  (clip.actions && clip.actions.length > 0
                    ? formatActionLabel(clip.actions[0].type)
                    : null);
                return (
                  <button
                    key={`${clip.id}-${idx}`}
                    type="button"
                    onClick={() => {
                      setIsFinished(false);
                      setActiveIndex(idx);
                      setIsPlaying(true);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 transition-colors cursor-pointer space-y-1 ${
                      isActive
                        ? 'bg-amber-50 dark:bg-[#D4AF37]/16 border-l-2 border-[#B48A1E] dark:border-[#F3D06B]'
                        : 'hover:bg-white dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono font-bold text-[#9A7214] dark:text-[#F3D06B]">
                        #{idx + 1} · {clip.id}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-neutral-400">
                        {formatVideoTimestamp(win.startSec)}–{formatVideoTimestamp(win.endSec)}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                      {formatSetLabel(clip.detected_set)}{' '}
                      <span className="font-normal text-slate-600 dark:text-neutral-400">
                        / {formatCoverageLabel(clip.defensive_coverage)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px]">
                      <span className="text-slate-600 dark:text-neutral-400 truncate">
                        {pAction ? `${pAction} · ` : ''}Q{clip.period} {formatGameClock(clip.game_clock_ms)}
                      </span>
                      <span
                        className={`font-mono font-semibold shrink-0 ${
                          clip.points > 0
                            ? clip.offense_team === 'OUR'
                              ? 'text-[#059669] dark:text-[#10B981]'
                              : 'text-[#DC2626] dark:text-[#EF4444]'
                            : 'text-slate-500 dark:text-neutral-400'
                        }`}
                      >
                        {formatOutcomeLabel(clip.outcome)}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
