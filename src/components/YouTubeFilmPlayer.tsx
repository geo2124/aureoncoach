import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Film,
  Repeat,
  AlertCircle,
  Loader2,
  ExternalLink,
} from 'lucide-react';
import {
  buildCanonicalYouTubeUrl,
  formatVideoTimestamp,
  loadYouTubeIframeApi,
  YTPlayerInstance,
} from '../utils/youtube';

export interface ActiveClipWindow {
  token: number;
  possessionId: string;
  videoId: string;
  startSec: number;
  endSec?: number;
}

export interface YouTubeFilmPlayerHandle {
  getCurrentTime: () => number;
  getDuration: () => number;
  seekTo: (seconds: number) => void;
  seekBy: (deltaSec: number) => void;
  togglePlayPause: () => void;
  playClipWindow: (clip: ActiveClipWindow) => void;
}

interface YouTubeFilmPlayerProps {
  videoId: string | null;
  sessionTitle?: string;
  clipRequest?: ActiveClipWindow | null;
  onTimeUpdate?: (currentSec: number, durationSec: number) => void;
  onFocusUrlInput?: () => void;
  headerSlot?: React.ReactNode;
}

const PLAYBACK_SPEEDS = [0.5, 1, 1.5] as const;

function getYouTubeErrorMessage(code: number): string {
  switch (code) {
    case 2:
      return 'Invalid YouTube video ID. Check the pasted URL and try again.';
    case 5:
      return 'The video could not be played in this browser HTML5 player.';
    case 100:
      return 'This YouTube video was not found or is marked private.';
    case 101:
    case 150:
      return 'The video owner disabled embedded playback for this video. Try another game upload or stream.';
    default:
      return 'Unable to load this YouTube stream. Verify the URL is public or unlisted.';
  }
}

export const YouTubeFilmPlayer = forwardRef<YouTubeFilmPlayerHandle, YouTubeFilmPlayerProps>(
  ({ videoId, sessionTitle, clipRequest, onTimeUpdate, onFocusUrlInput, headerSlot }, ref) => {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const playerRef = useRef<YTPlayerInstance | null>(null);
    const loadedVideoIdRef = useRef<string | null>(null);
    const isReadyRef = useRef<boolean>(false);
    const currentTimeRef = useRef<number>(0);
    const durationRef = useRef<number>(0);
    const autoStopEndSecRef = useRef<number | null>(null);
    const pendingClipRef = useRef<ActiveClipWindow | null>(null);
    const onTimeUpdateRef = useRef(onTimeUpdate);

    const [isApiLoading, setIsApiLoading] = useState<boolean>(false);
    const [isPlayerReady, setIsPlayerReady] = useState<boolean>(false);
    const [isPlaying, setIsPlaying] = useState<boolean>(false);
    const [isMuted, setIsMuted] = useState<boolean>(false);
    const [currentTime, setCurrentTime] = useState<number>(0);
    const [duration, setDuration] = useState<number>(0);
    const [playbackRate, setPlaybackRate] = useState<number>(1);
    const [playerError, setPlayerError] = useState<string | null>(null);
    const [activeClip, setActiveClip] = useState<ActiveClipWindow | null>(null);
    const [clipAutoPaused, setClipAutoPaused] = useState<boolean>(false);

    useEffect(() => {
      onTimeUpdateRef.current = onTimeUpdate;
    }, [onTimeUpdate]);

    const applyClipWindow = useCallback((clip: ActiveClipWindow) => {
      setActiveClip(clip);
      setClipAutoPaused(false);
      setPlayerError(null);
      autoStopEndSecRef.current = typeof clip.endSec === 'number' ? clip.endSec : null;

      const player = playerRef.current;
      if (!player || !isReadyRef.current) {
        pendingClipRef.current = clip;
        return;
      }

      if (loadedVideoIdRef.current !== clip.videoId) {
        loadedVideoIdRef.current = clip.videoId;
        player.loadVideoById({
          videoId: clip.videoId,
          startSeconds: Math.max(0, clip.startSec),
        });
      } else {
        player.seekTo(Math.max(0, clip.startSec), true);
        player.playVideo();
      }
      currentTimeRef.current = Math.max(0, clip.startSec);
      setCurrentTime(Math.max(0, clip.startSec));
      pendingClipRef.current = null;
    }, []);

    // Initialize or switch YouTube IFrame Player whenever videoId changes
    useEffect(() => {
      if (!videoId) {
        if (playerRef.current) {
          try {
            playerRef.current.destroy();
          } catch {
            // Ignore destroy errors
          }
          playerRef.current = null;
        }
        if (containerRef.current) {
          containerRef.current.innerHTML = '';
        }
        loadedVideoIdRef.current = null;
        isReadyRef.current = false;
        setIsPlayerReady(false);
        setIsPlaying(false);
        setCurrentTime(0);
        setDuration(0);
        setPlayerError(null);
        setActiveClip(null);
        setClipAutoPaused(false);
        autoStopEndSecRef.current = null;
        return;
      }

      // If player is already mounted and ready, just switch video cleanly
      if (playerRef.current && isReadyRef.current) {
        if (loadedVideoIdRef.current !== videoId) {
          loadedVideoIdRef.current = videoId;
          setPlayerError(null);
          setClipAutoPaused(false);
          const pending =
            pendingClipRef.current && pendingClipRef.current.videoId === videoId
              ? pendingClipRef.current
              : null;
          if (pending) {
            autoStopEndSecRef.current =
              typeof pending.endSec === 'number' ? pending.endSec : null;
            playerRef.current.loadVideoById({
              videoId,
              startSeconds: Math.max(0, pending.startSec),
            });
            pendingClipRef.current = null;
          } else {
            autoStopEndSecRef.current = null;
            setActiveClip(null);
            playerRef.current.cueVideoById(videoId);
          }
        }
        return;
      }

      let cancelled = false;
      setIsApiLoading(true);
      setPlayerError(null);

      loadYouTubeIframeApi()
        .then((YT) => {
          if (cancelled || !containerRef.current) return;

          // Create an isolated mount node so YouTube iframe replacement never collides with React
          const mountNode = document.createElement('div');
          mountNode.style.width = '100%';
          mountNode.style.height = '100%';
          containerRef.current.innerHTML = '';
          containerRef.current.appendChild(mountNode);

          loadedVideoIdRef.current = videoId;
          const origin =
            typeof window !== 'undefined' && window.location.origin
              ? window.location.origin
              : undefined;

          const player = new YT.Player(mountNode, {
            videoId,
            width: '100%',
            height: '100%',
            playerVars: {
              rel: 0,
              modestbranding: 1,
              playsinline: 1,
              enablejsapi: 1,
              ...(origin ? { origin } : {}),
            },
            events: {
              onReady: (event) => {
                if (cancelled) return;
                playerRef.current = event.target;
                isReadyRef.current = true;
                setIsApiLoading(false);
                setIsPlayerReady(true);

                const dur = Number(event.target.getDuration?.() ?? 0);
                if (Number.isFinite(dur) && dur > 0) {
                  durationRef.current = dur;
                  setDuration(dur);
                }

                const pending = pendingClipRef.current;
                if (pending && pending.videoId === loadedVideoIdRef.current) {
                  autoStopEndSecRef.current =
                    typeof pending.endSec === 'number' ? pending.endSec : null;
                  event.target.seekTo(Math.max(0, pending.startSec), true);
                  event.target.playVideo();
                  setActiveClip(pending);
                  setClipAutoPaused(false);
                  pendingClipRef.current = null;
                }
              },
              onStateChange: (event) => {
                if (cancelled) return;
                const state = event.data;
                setIsPlaying(state === YT.PlayerState.PLAYING);
                const dur = Number(event.target.getDuration?.() ?? 0);
                if (Number.isFinite(dur) && dur > 0) {
                  durationRef.current = dur;
                  setDuration(dur);
                }
              },
              onPlaybackRateChange: (event) => {
                if (cancelled) return;
                setPlaybackRate(event.data);
              },
              onError: (event) => {
                if (cancelled) return;
                setIsApiLoading(false);
                setIsPlaying(false);
                setPlayerError(getYouTubeErrorMessage(event.data));
              },
            },
          });

          playerRef.current = player;
        })
        .catch(() => {
          if (cancelled) return;
          setIsApiLoading(false);
          setPlayerError('Could not initialize the YouTube IFrame Player API.');
        });

      return () => {
        cancelled = true;
      };
    }, [videoId]);

    // Cleanup player strictly on unmount
    useEffect(() => {
      return () => {
        if (playerRef.current) {
          try {
            playerRef.current.destroy();
          } catch {
            // Ignore cleanup errors
          }
          playerRef.current = null;
        }
        isReadyRef.current = false;
      };
    }, []);

    // Respond to external clipRequest changes (e.g., clicking a logged possession row)
    useEffect(() => {
      if (!clipRequest) return;
      applyClipWindow(clipRequest);
    }, [clipRequest, applyClipWindow]);

    // High-frequency poll (120ms) for live timestamp readout and exact auto-pause at video_end_sec
    useEffect(() => {
      if (!videoId || !isPlayerReady) return;
      const interval = window.setInterval(() => {
        const player = playerRef.current;
        if (!player || !isReadyRef.current) return;

        try {
          const t = Number(player.getCurrentTime?.() ?? 0);
          const d = Number(player.getDuration?.() ?? 0);
          if (Number.isFinite(t)) {
            currentTimeRef.current = t;
            setCurrentTime(t);
          }
          if (Number.isFinite(d) && d > 0 && Math.abs(d - durationRef.current) > 0.25) {
            durationRef.current = d;
            setDuration(d);
          }
          onTimeUpdateRef.current?.(currentTimeRef.current, durationRef.current);

          const stopAt = autoStopEndSecRef.current;
          const state = player.getPlayerState?.();
          if (stopAt !== null && state === 1 && t >= stopAt) {
            player.pauseVideo();
            autoStopEndSecRef.current = null; // Disarm so coach can resume past end if desired
            setClipAutoPaused(true);
            setIsPlaying(false);
          }
        } catch {
          // Ignore transient player access errors while switching videos
        }
      }, 120);

      return () => window.clearInterval(interval);
    }, [videoId, isPlayerReady]);

    const handleSeekTo = useCallback((seconds: number) => {
      const player = playerRef.current;
      if (!player || !isReadyRef.current) return;
      const maxDur = durationRef.current > 0 ? durationRef.current : Number.MAX_SAFE_INTEGER;
      const clamped = Math.max(0, Math.min(maxDur, seconds));
      autoStopEndSecRef.current = null;
      setClipAutoPaused(false);
      player.seekTo(clamped, true);
      currentTimeRef.current = clamped;
      setCurrentTime(clamped);
    }, []);

    const handleSeekBy = useCallback(
      (deltaSec: number) => {
        const player = playerRef.current;
        if (!player || !isReadyRef.current) return;
        const now = Number(player.getCurrentTime?.() ?? currentTimeRef.current);
        handleSeekTo(now + deltaSec);
      },
      [handleSeekTo]
    );

    const handleTogglePlayPause = useCallback(() => {
      const player = playerRef.current;
      if (!player || !isReadyRef.current) return;
      const state = player.getPlayerState?.();
      if (state === 1) {
        player.pauseVideo();
        setIsPlaying(false);
      } else {
        setClipAutoPaused(false);
        player.playVideo();
        setIsPlaying(true);
      }
    }, []);

    const handleSpeedChange = useCallback((speed: number) => {
      setPlaybackRate(speed);
      const player = playerRef.current;
      if (player && isReadyRef.current) {
        try {
          player.setPlaybackRate(speed);
        } catch {
          // Ignore unsupported rate errors
        }
      }
    }, []);

    const handleToggleMute = useCallback(() => {
      const player = playerRef.current;
      if (!player || !isReadyRef.current) return;
      if (player.isMuted?.()) {
        player.unMute();
        setIsMuted(false);
      } else {
        player.mute();
        setIsMuted(true);
      }
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        getCurrentTime: () => {
          const player = playerRef.current;
          if (player && isReadyRef.current) {
            try {
              const t = Number(player.getCurrentTime?.() ?? currentTimeRef.current);
              if (Number.isFinite(t)) {
                currentTimeRef.current = t;
                return t;
              }
            } catch {
              // Fall back to cached ref
            }
          }
          return currentTimeRef.current;
        },
        getDuration: () => durationRef.current,
        seekTo: handleSeekTo,
        seekBy: handleSeekBy,
        togglePlayPause: handleTogglePlayPause,
        playClipWindow: applyClipWindow,
      }),
      [handleSeekTo, handleSeekBy, handleTogglePlayPause, applyClipWindow]
    );

    const clipLeftPct =
      activeClip && duration > 0
        ? Math.max(0, Math.min(100, (activeClip.startSec / duration) * 100))
        : 0;
    const clipWidthPct =
      activeClip && typeof activeClip.endSec === 'number' && duration > 0
        ? Math.max(
            1,
            Math.min(100 - clipLeftPct, ((activeClip.endSec - activeClip.startSec) / duration) * 100)
          )
        : 0;

    return (
      <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] rounded-xl overflow-hidden shadow-xs dark:shadow-none">
        {headerSlot}

        {/* 16:9 Cinema Video Viewport */}
        <div className="relative aspect-video w-full bg-slate-950 overflow-hidden">
          {videoId ? (
            <>
              <div ref={containerRef} className="w-full h-full" />

              {isApiLoading && !playerError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/90 text-slate-200 pointer-events-none">
                  <Loader2 className="w-6 h-6 animate-spin text-[#D4AF37]" />
                  <span className="text-xs font-mono">Initializing YouTube Film Player...</span>
                </div>
              )}

              {playerError && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-950/95">
                  <AlertCircle className="w-7 h-7 text-[#EF4444] mb-2" />
                  <p className="text-sm font-display font-semibold text-white">
                    Playback Blocked or Unavailable
                  </p>
                  <p className="text-xs text-slate-300 max-w-md mt-1">{playerError}</p>
                  <a
                    href={buildCanonicalYouTubeUrl(videoId)}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/10 text-white hover:bg-white/20 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open on YouTube
                  </a>
                </div>
              )}
            </>
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-b from-slate-100 to-slate-200/80 dark:from-[#121318] dark:to-[#0E0F12]">
              <div className="w-12 h-12 rounded-xl bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.08] flex items-center justify-center mb-3 shadow-xs dark:shadow-none">
                <Film className="w-6 h-6 text-[#B48A1E] dark:text-[#F3D06B]" />
              </div>
              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                No Game Film Loaded
              </h3>
              <p className="text-xs text-slate-600 dark:text-neutral-400 max-w-md mt-1">
                Paste any YouTube game recording or live stream URL in the bar above to load real
                film and stamp possessions live with your bench hotkeys.
              </p>
              {onFocusUrlInput && (
                <button
                  type="button"
                  onClick={onFocusUrlInput}
                  className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] transition-colors cursor-pointer"
                >
                  Paste YouTube URL
                </button>
              )}
            </div>
          )}
        </div>

        {/* Active Clip Window Banner (appears when replaying a logged film possession) */}
        {activeClip && videoId && (
          <div className="px-4 py-2 bg-amber-50 dark:bg-[#D4AF37]/12 border-t border-slate-200 dark:border-[#D4AF37]/25 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono tabular-nums text-[#9A7214] dark:text-[#F3D06B]">
              <span className="font-semibold">Clip {activeClip.possessionId}</span>
              <span aria-hidden="true">·</span>
              <span>
                {formatVideoTimestamp(activeClip.startSec)}
                {typeof activeClip.endSec === 'number'
                  ? ` – ${formatVideoTimestamp(activeClip.endSec)}`
                  : ''}
              </span>
              {clipAutoPaused && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-700 dark:text-neutral-300 font-sans font-medium">
                    Auto-paused at clip end
                  </span>
                </>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => applyClipWindow({ ...activeClip, token: Date.now() })}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold bg-white dark:bg-[#0E0F12] border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Repeat className="w-3 h-3" />
                Replay Clip
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveClip(null);
                  setClipAutoPaused(false);
                  autoStopEndSecRef.current = null;
                }}
                className="text-[11px] font-medium text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* Precision Film-Room Transport Controls */}
        <div className="px-4 py-3 border-t border-slate-200 dark:border-white/[0.06] bg-slate-50/70 dark:bg-[#141519] space-y-2.5">
          {/* Interactive Timeline Scrubber with Clip Highlight Band */}
          <div className="flex items-center gap-3">
            <span className="font-mono tabular-nums text-[11px] font-semibold text-slate-900 dark:text-white w-12 shrink-0">
              {formatVideoTimestamp(currentTime)}
            </span>

            <div className="relative flex-1 flex items-center h-5">
              {clipWidthPct > 0 && (
                <div
                  className="absolute h-2 rounded-full bg-[#C59B27]/45 dark:bg-[#F3D06B]/45 pointer-events-none"
                  style={{ left: `${clipLeftPct}%`, width: `${clipWidthPct}%` }}
                />
              )}
              <input
                type="range"
                min={0}
                max={duration > 0 ? duration : 100}
                step={0.1}
                value={duration > 0 ? Math.min(currentTime, duration) : 0}
                disabled={!isPlayerReady || duration <= 0}
                onChange={(e) => handleSeekTo(Number(e.target.value))}
                aria-label="Film timeline scrubber"
                className="aureon-scrubber w-full relative z-10 disabled:opacity-40"
              />
            </div>

            <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-neutral-400 w-12 text-right shrink-0">
              {duration > 0 ? formatVideoTimestamp(duration) : '--:--'}
            </span>
          </div>

          {/* Transport Buttons + Speed Selector */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Step & Play/Pause Controls */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleSeekBy(-5)}
                disabled={!isPlayerReady}
                title="Rewind 5 seconds"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold bg-white dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/60 hover:text-[#9A7214] dark:hover:text-[#F3D06B] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                -5s
              </button>

              <button
                type="button"
                onClick={() => handleSeekBy(-2)}
                disabled={!isPlayerReady}
                title="Rewind 2 seconds"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold bg-white dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/60 hover:text-[#9A7214] dark:hover:text-[#F3D06B] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                -2s
              </button>

              <button
                type="button"
                onClick={handleTogglePlayPause}
                disabled={!isPlayerReady}
                aria-label={isPlaying ? 'Pause video' : 'Play video'}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5 fill-current" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    Play
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => handleSeekBy(2)}
                disabled={!isPlayerReady}
                title="Forward 2 seconds"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold bg-white dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/60 hover:text-[#9A7214] dark:hover:text-[#F3D06B] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                +2s
              </button>

              <button
                type="button"
                onClick={() => handleSeekBy(5)}
                disabled={!isPlayerReady}
                title="Forward 5 seconds"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-mono font-semibold bg-white dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/60 hover:text-[#9A7214] dark:hover:text-[#F3D06B] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                +5s
                <RotateCw className="w-3 h-3" />
              </button>
            </div>

            {/* Playback Speed + Audio Mute + Session Title */}
            <div className="flex items-center gap-2">
              {sessionTitle && (
                <span className="hidden xl:inline text-[11px] text-slate-500 dark:text-neutral-400 truncate max-w-[180px]">
                  {sessionTitle}
                </span>
              )}

              <div
                className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/75 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08]"
                role="group"
                aria-label="Playback speed"
              >
                {PLAYBACK_SPEEDS.map((speed) => {
                  const active = Math.abs(playbackRate - speed) < 0.05;
                  return (
                    <button
                      key={speed}
                      type="button"
                      disabled={!isPlayerReady}
                      onClick={() => handleSpeedChange(speed)}
                      className={`px-2 py-1 rounded-md text-[11px] font-mono font-semibold transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-white dark:bg-[#18191D] text-[#9A7214] dark:text-[#F3D06B] shadow-xs dark:shadow-none'
                          : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {speed}x
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={handleToggleMute}
                disabled={!isPlayerReady}
                aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                title={isMuted ? 'Unmute' : 'Mute'}
                className="p-1.5 rounded-lg bg-white dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 transition-colors cursor-pointer"
              >
                {isMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }
);

YouTubeFilmPlayer.displayName = 'YouTubeFilmPlayer';
