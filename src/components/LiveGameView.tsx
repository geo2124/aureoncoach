import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Square,
  Check,
  Radio,
  LogIn,
  Database,
  Bookmark,
  BookmarkCheck,
  Keyboard,
  FolderPlus,
  FileJson,
  Film,
  LayoutGrid,
  Columns2,
  Link2,
  SlidersHorizontal,
  Trash2,
  Clock,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { ACTION_CATALOG, GAME_META } from '../data/mockGame';
import {
  ClipNote,
  DefensiveCoverage,
  GameSession,
  LiveViewportMode,
  Possession,
  TeamAccount,
  TelestrationAnnotation,
} from '../types/aureon';
import {
  computeScoreSummary,
  formatActionLabel,
  formatCoverageLabel,
  formatGameClock,
  formatOutcomeLabel,
  formatSetLabel,
  formatShotClock,
  getAiConfidencePct,
  getPlayerById,
} from '../utils/analytics';
import {
  buildCanonicalYouTubeUrl,
  extractYouTubeVideoId,
  formatVideoTimestamp,
} from '../utils/youtube';
import { FibaCourtSimulator } from './FibaCourtSimulator';
import {
  ActiveClipWindow,
  YouTubeFilmPlayer,
  YouTubeFilmPlayerHandle,
} from './YouTubeFilmPlayer';

const VIEWPORT_MODE_STORAGE_KEY = 'aureon_coach_live_viewport_mode_v1';
const STAMP_WINDOW_STORAGE_KEY = 'aureon_coach_yt_stamp_window_v1';

interface LiveGameViewProps {
  possessions: Possession[];
  teamAccount: TeamAccount;
  gameSessions: GameSession[];
  onSaveGameSession: (input: Omit<GameSession, 'id' | 'team_account_id'>) => GameSession;
  onDeleteGameSession: (sessionId: string) => void;
  selectedPossessionId: string;
  onSelectPossession: (id: string) => void;
  clipNotes: Record<string, ClipNote>;
  onToggleBookmark: (id: string) => void;
  onConfirmPossession: (confirmed: {
    basePossession: Possession;
    selectedCoverage: DefensiveCoverage;
    selectedSet: string;
    selectedActions: string[];
    confidencePct: number;
    gameClockMs: number;
    shotClockMs: number;
    videoMeta?: {
      video_url: string;
      video_id: string;
      video_start_sec: number;
      video_end_sec: number;
    };
  }) => Promise<string | void>;
  loggedCount: number;
  cloudSyncedCount: number;
  user: User | null;
  onSignIn: () => Promise<void>;
  onJumpToScouting: (playerId: string) => void;
  onOpenSaveToBin?: (possessionId: string) => void;
  onOpenFibaImport?: () => void;
  onSaveToPlaybook?: (payload: {
    possession: Possession;
    annotations: TelestrationAnnotation[];
    freezeTimeMs: number;
  }) => void;
}

const COVERAGE_HOTKEYS: { key: string; value: DefensiveCoverage; label: string }[] = [
  { key: 'H', value: 'Hard_Hedge', label: 'Hard Hedge' },
  { key: 'D', value: 'Drop', label: 'Drop' },
  { key: 'S', value: 'Switch', label: 'Switch' },
  { key: 'I', value: 'ICE', label: 'ICE' },
  { key: 'B', value: 'Blitz', label: 'Blitz' },
];

const SET_HOTKEYS: { key: string; value: string; label: string }[] = [
  { key: '1', value: 'Horns_Right', label: 'Horns Right' },
  { key: '2', value: 'Spain_PnR', label: 'Spain PnR' },
  { key: '3', value: 'Delay_Split', label: 'Delay Split' },
  { key: '4', value: 'Empty_Corner', label: 'Empty Corner' },
];

function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const LiveGameView: React.FC<LiveGameViewProps> = ({
  possessions,
  teamAccount,
  gameSessions,
  onSaveGameSession,
  onDeleteGameSession,
  selectedPossessionId,
  onSelectPossession,
  clipNotes,
  onToggleBookmark,
  onConfirmPossession,
  loggedCount,
  cloudSyncedCount,
  user,
  onSignIn,
  onOpenSaveToBin,
  onOpenFibaImport,
  onSaveToPlaybook,
}) => {
  // Dual-View mode: YouTube Film | 2D Court | Split View
  const [viewportMode, setViewportMode] = useState<LiveViewportMode>(() => {
    try {
      const saved = localStorage.getItem(VIEWPORT_MODE_STORAGE_KEY);
      if (saved === 'youtube' || saved === 'court' || saved === 'split') return saved;
    } catch {
      // Ignore storage errors
    }
    return 'youtube';
  });

  useEffect(() => {
    try {
      localStorage.setItem(VIEWPORT_MODE_STORAGE_KEY, viewportMode);
    } catch {
      // Ignore storage errors
    }
  }, [viewportMode]);

  // Adjustable lead/lag seconds for YouTube possession stamping (default -10s / +2s)
  const [stampWindow, setStampWindow] = useState<{ leadSec: number; lagSec: number }>(() => {
    try {
      const raw = localStorage.getItem(STAMP_WINDOW_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { leadSec?: number; lagSec?: number };
        const lead = Number(parsed.leadSec);
        const lag = Number(parsed.lagSec);
        if (Number.isFinite(lead) && Number.isFinite(lag)) {
          return {
            leadSec: Math.max(1, Math.min(30, Math.round(lead))),
            lagSec: Math.max(0, Math.min(15, Math.round(lag))),
          };
        }
      }
    } catch {
      // Ignore storage errors
    }
    return { leadSec: 10, lagSec: 2 };
  });

  const [stampPopoverOpen, setStampPopoverOpen] = useState<boolean>(false);

  useEffect(() => {
    try {
      localStorage.setItem(STAMP_WINDOW_STORAGE_KEY, JSON.stringify(stampWindow));
    } catch {
      // Ignore storage errors
    }
  }, [stampWindow]);

  // YouTube Film Session state scoped to active Team Account
  const ytPlayerRef = useRef<YouTubeFilmPlayerHandle | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(
    gameSessions[0]?.id ?? null
  );
  const [adHocVideo, setAdHocVideo] = useState<{ videoId: string; url: string } | null>(null);
  const [urlInput, setUrlInput] = useState<string>('');
  const [opponentInput, setOpponentInput] = useState<string>(GAME_META.oppTeamName);
  const [sessionDateInput, setSessionDateInput] = useState<string>(getTodayIsoDate);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [ytCurrentSec, setYtCurrentSec] = useState<number>(0);
  const [clipRequest, setClipRequest] = useState<ActiveClipWindow | null>(null);

  // Sync active session cleanly when Team Account or saved sessions list changes
  useEffect(() => {
    setAdHocVideo(null);
    setClipRequest(null);
    if (gameSessions.length === 0) {
      setSelectedSessionId(null);
      setUrlInput('');
      return;
    }
    const stillExists = gameSessions.find((s) => s.id === selectedSessionId);
    if (!stillExists) {
      const first = gameSessions[0];
      setSelectedSessionId(first.id);
      setUrlInput(first.youtube_url);
      setOpponentInput(first.opponent_name);
      setSessionDateInput(first.date);
    }
  }, [teamAccount.id, gameSessions, selectedSessionId]);

  const activeSession = useMemo(
    () => gameSessions.find((s) => s.id === selectedSessionId) ?? null,
    [gameSessions, selectedSessionId]
  );

  const activeVideoId = adHocVideo?.videoId ?? activeSession?.video_id ?? null;
  const activeVideoUrl = adHocVideo?.url ?? activeSession?.youtube_url ?? null;

  // Live Simulation state (streams possessions one by one with ticking game + 24s shot clock)
  const [isLiveSim, setIsLiveSim] = useState<boolean>(false);
  const [simStreamIndex, setSimStreamIndex] = useState<number>(0);
  const [simGameClockMs, setSimGameClockMs] = useState<number>(600000); // 10:00 FIBA Quarter
  const [simShotClockMs, setSimShotClockMs] = useState<number>(24000); // 24.0s Shot Clock

  // Active Bench Assist selections
  const [selectedCoverage, setSelectedCoverage] = useState<DefensiveCoverage>('Hard_Hedge');
  const [selectedSet, setSelectedSet] = useState<string>('Spain_PnR');
  const [selectedActions, setSelectedActions] = useState<string[]>([]);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveToast, setSaveToast] = useState<{ label: string; isCloud: boolean } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const summary = useMemo(() => computeScoreSummary(possessions), [possessions]);

  const activePossession = useMemo(() => {
    const found = possessions.find((p) => p.id === selectedPossessionId);
    return found ?? possessions[0];
  }, [possessions, selectedPossessionId]);

  const activeIdx = possessions.findIndex((p) => p.id === activePossession.id);
  const confidencePct = useMemo(() => getAiConfidencePct(activePossession), [activePossession]);
  const handler = getPlayerById(activePossession.ball_handler_id);
  const isBookmarked = Boolean(clipNotes[activePossession.id]?.bookmarked);

  const videoTaggedCount = useMemo(
    () => possessions.filter((p) => Boolean(p.video_id && typeof p.video_start_sec === 'number')).length,
    [possessions]
  );

  // Sync Bench Assist pre-selection to AI auto-detected tags whenever active possession changes
  useEffect(() => {
    setSelectedCoverage(activePossession.defensive_coverage);
    if (SET_HOTKEYS.some((s) => s.value === activePossession.detected_set)) {
      setSelectedSet(activePossession.detected_set);
    } else {
      setSelectedSet('Horns_Right');
    }
    setSelectedActions((activePossession.actions ?? []).map((a) => a.type));
  }, [
    activePossession.id,
    activePossession.defensive_coverage,
    activePossession.detected_set,
    activePossession.actions,
  ]);

  // Live Simulation ticking clock (100ms precision)
  useEffect(() => {
    if (!isLiveSim) return;
    const interval = window.setInterval(() => {
      setSimGameClockMs((prev) => (prev <= 100 ? 600000 : prev - 100));
      setSimShotClockMs((prev) => (prev <= 100 ? 24000 : prev - 100));
    }, 100);
    return () => window.clearInterval(interval);
  }, [isLiveSim]);

  const advanceLiveStream = useCallback(() => {
    if (possessions.length === 0) return;
    const next = (simStreamIndex + 1) % possessions.length;
    const nextPos = possessions[next];
    setSimStreamIndex(next);
    onSelectPossession(nextPos.id);
    setSimShotClockMs(24000);
    setSimGameClockMs(nextPos.game_clock_ms);
  }, [possessions, simStreamIndex, onSelectPossession]);

  const toggleLiveSimulation = () => {
    if (!isLiveSim) {
      if (viewportMode === 'youtube') {
        setViewportMode('split');
      }
      const startPos = possessions[simStreamIndex % possessions.length];
      onSelectPossession(startPos.id);
      setSimGameClockMs(startPos.game_clock_ms);
      setSimShotClockMs(24000);
      setIsLiveSim(true);
    } else {
      setIsLiveSim(false);
    }
  };

  const handleLoadYouTubeForm = (e: React.FormEvent) => {
    e.preventDefault();
    const extractedId = extractYouTubeVideoId(urlInput);
    if (!extractedId) {
      setUrlError(
        'Enter a valid YouTube URL (youtube.com/watch?v=..., youtu.be/..., or youtube.com/live/...).'
      );
      return;
    }

    setUrlError(null);
    const trimmedUrl = urlInput.trim();
    const canonicalUrl = trimmedUrl.includes('youtube.com') || trimmedUrl.includes('youtu.be')
      ? trimmedUrl
      : buildCanonicalYouTubeUrl(extractedId);
    const opponentName = opponentInput.trim() || GAME_META.oppTeamName;
    const dateValue = sessionDateInput || getTodayIsoDate();

    const saved = onSaveGameSession({
      opponent_name: opponentName,
      youtube_url: canonicalUrl,
      video_id: extractedId,
      date: dateValue,
    });
    setAdHocVideo(null);
    setClipRequest(null);
    setSelectedSessionId(saved.id);
    setUrlInput(saved.youtube_url);
  };

  const handleSelectSavedSession = (sessionId: string) => {
    const found = gameSessions.find((s) => s.id === sessionId);
    if (!found) return;
    setAdHocVideo(null);
    setClipRequest(null);
    setSelectedSessionId(found.id);
    setUrlInput(found.youtube_url);
    setOpponentInput(found.opponent_name);
    setSessionDateInput(found.date);
    setUrlError(null);
  };

  const handleDeleteCurrentSession = () => {
    if (!activeSession) return;
    onDeleteGameSession(activeSession.id);
    setSelectedSessionId(null);
    setClipRequest(null);
  };

  const handleSelectPossessionRow = useCallback(
    (p: Possession) => {
      setIsLiveSim(false);
      onSelectPossession(p.id);

      if (p.video_id && typeof p.video_start_sec === 'number') {
        const matchingSession = gameSessions.find((s) => s.video_id === p.video_id);
        if (matchingSession) {
          setAdHocVideo(null);
          setSelectedSessionId(matchingSession.id);
          setUrlInput(matchingSession.youtube_url);
        } else {
          setAdHocVideo({
            videoId: p.video_id,
            url: p.video_url ?? buildCanonicalYouTubeUrl(p.video_id),
          });
        }

        if (viewportMode === 'court') {
          setViewportMode('split');
        }

        setClipRequest({
          token: Date.now(),
          possessionId: p.id,
          videoId: p.video_id,
          startSec: p.video_start_sec,
          endSec: p.video_end_sec,
        });
      }
    },
    [onSelectPossession, gameSessions, viewportMode]
  );

  const isFilmModeActive = viewportMode === 'youtube' || viewportMode === 'split';
  const canStampYouTube = Boolean(isFilmModeActive && activeVideoId && activeVideoUrl);

  const handleConfirmSave = useCallback(async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      let videoMeta:
        | {
            video_url: string;
            video_id: string;
            video_start_sec: number;
            video_end_sec: number;
          }
        | undefined;

      if (canStampYouTube && activeVideoId && activeVideoUrl) {
        const nowSec = ytPlayerRef.current?.getCurrentTime() ?? ytCurrentSec;
        const startSec = Math.max(0, Math.round((nowSec - stampWindow.leadSec) * 10) / 10);
        const endSec = Math.round((nowSec + stampWindow.lagSec) * 10) / 10;
        videoMeta = {
          video_url: activeVideoUrl,
          video_id: activeVideoId,
          video_start_sec: startSec,
          video_end_sec: endSec,
        };
      }

      await onConfirmPossession({
        basePossession: activePossession,
        selectedCoverage,
        selectedSet,
        selectedActions,
        confidencePct,
        gameClockMs: isLiveSim ? simGameClockMs : activePossession.game_clock_ms,
        shotClockMs: isLiveSim ? simShotClockMs : activePossession.shot_clock_ms,
        videoMeta,
      });

      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      const clipLabel = videoMeta
        ? ` · Clip ${formatVideoTimestamp(videoMeta.video_start_sec)}–${formatVideoTimestamp(
            videoMeta.video_end_sec
          )}`
        : '';
      setSaveToast({
        label: `Logged ${formatSetLabel(selectedSet)} / ${formatCoverageLabel(
          selectedCoverage
        )}${clipLabel}`,
        isCloud: Boolean(user),
      });
      toastTimerRef.current = window.setTimeout(() => setSaveToast(null), 3000);

      if (isLiveSim) {
        advanceLiveStream();
      }
    } finally {
      setIsSaving(false);
    }
  }, [
    isSaving,
    canStampYouTube,
    activeVideoId,
    activeVideoUrl,
    ytCurrentSec,
    stampWindow.leadSec,
    stampWindow.lagSec,
    onConfirmPossession,
    activePossession,
    selectedCoverage,
    selectedSet,
    selectedActions,
    confidencePct,
    isLiveSim,
    simGameClockMs,
    simShotClockMs,
    user,
    advanceLiveStream,
  ]);

  // Keyboard shortcuts for 1-Click Bench Assist: [H/D/S/I/B], [1/2/3/4], [Enter]
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          (target.tagName === 'BUTTON' && (target as HTMLButtonElement).type === 'submit'))
      ) {
        return;
      }

      const key = e.key.toUpperCase();
      const covMatch = COVERAGE_HOTKEYS.find((c) => c.key === key);
      if (covMatch) {
        e.preventDefault();
        setSelectedCoverage(covMatch.value);
        return;
      }

      const setMatch = SET_HOTKEYS.find((s) => s.key === e.key);
      if (setMatch) {
        e.preventDefault();
        setSelectedSet(setMatch.value);
        return;
      }

      if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        void handleConfirmSave();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleConfirmSave]);

  const handlePrev = () => {
    if (possessions.length === 0) return;
    const prevIdx = activeIdx <= 0 ? possessions.length - 1 : activeIdx - 1;
    handleSelectPossessionRow(possessions[prevIdx]);
  };

  const handleNext = () => {
    if (possessions.length === 0) return;
    const nextIdx = activeIdx >= possessions.length - 1 ? 0 : activeIdx + 1;
    handleSelectPossessionRow(possessions[nextIdx]);
  };

  const broadcastHeaderSlot = (
    <div className="bg-slate-50 dark:bg-[#121318] border-b border-slate-200 dark:border-white/[0.06] px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span
          className={`inline-flex items-center gap-1.5 font-mono font-semibold text-[11px] ${
            isLiveSim ? 'text-[#DC2626] dark:text-[#EF4444]' : 'text-slate-600 dark:text-neutral-400'
          }`}
        >
          {isLiveSim && (
            <span className="w-2 h-2 rounded-full bg-[#DC2626] dark:bg-[#EF4444] animate-pulse" />
          )}
          {isLiveSim ? 'LIVE FEED' : '2D TACTICAL COURT'}
        </span>
        <span className="text-slate-300 dark:text-white/20" aria-hidden="true">|</span>
        <span className="font-mono tabular-nums text-slate-900 dark:text-white">
          <span className="font-semibold" style={{ color: teamAccount.primaryColor }}>
            {teamAccount.code}
          </span>{' '}
          {summary.ourPoints}–{summary.oppPoints}{' '}
          <span className="text-slate-500 dark:text-neutral-400">{GAME_META.oppTeamCode}</span>
        </span>
        <span className="text-slate-300 dark:text-white/20" aria-hidden="true">·</span>
        <span className="font-mono tabular-nums text-slate-600 dark:text-neutral-300">
          Q{activePossession.period}{' '}
          <span className="text-slate-900 dark:text-white font-semibold">
            {formatGameClock(isLiveSim ? simGameClockMs : activePossession.game_clock_ms)}
          </span>
        </span>
        <span className="font-mono tabular-nums px-1.5 py-0.5 rounded bg-white dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-[#B48A1E] dark:text-[#F3D06B] font-bold">
          {formatShotClock(isLiveSim ? simShotClockMs : activePossession.shot_clock_ms)}
        </span>
      </div>

      <span className="text-[11px] text-slate-500 dark:text-neutral-500 hidden sm:inline">
        {isLiveSim
          ? 'Broadcast Feed · Stream Auto-Advances'
          : `${possessions.length} Possessions Tracked`}
      </span>
    </div>
  );

  const filmHeaderSlot = (
    <div className="bg-slate-50 dark:bg-[#121318] border-b border-slate-200 dark:border-white/[0.06] px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
        <span className="inline-flex items-center gap-1.5 font-display font-semibold text-slate-900 dark:text-white">
          <Film className="w-3.5 h-3.5 text-[#B48A1E] dark:text-[#F3D06B]" />
          YouTube Film Room
        </span>
        <span className="text-slate-300 dark:text-white/20" aria-hidden="true">|</span>
        <span className="text-slate-700 dark:text-neutral-300 truncate">
          {activeSession
            ? `${teamAccount.name} vs ${activeSession.opponent_name} · ${activeSession.date}`
            : activeVideoId
            ? `Loaded Stream · ${activeVideoId}`
            : `${teamAccount.name} · Ready to load game film`}
        </span>
      </div>

      <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-neutral-400 shrink-0">
        <span>{videoTaggedCount} Film Clips</span>
        {activeVideoId && (
          <>
            <span className="text-slate-300 dark:text-white/20" aria-hidden="true">·</span>
            <span className="text-[#9A7214] dark:text-[#F3D06B] font-semibold">
              Stamp -{stampWindow.leadSec}s / +{stampWindow.lagSec}s
            </span>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Compact Broadcast Control Bar + Viewport Mode Switcher */}
      <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 shadow-xs dark:shadow-none">
        <div className="flex flex-wrap items-center gap-4 min-w-0">
          <div>
            <h1 className="text-lg font-display font-bold text-slate-900 dark:text-white leading-tight">
              Live Game Film Room
            </h1>
            <p className="text-xs text-slate-600 dark:text-neutral-400">
              {teamAccount.name} vs {activeSession?.opponent_name ?? GAME_META.oppTeamName} ·{' '}
              {activeSession?.date ?? GAME_META.competition}
            </p>
          </div>

          {/* Dual-View Mode Switcher: YouTube Film | 2D Court | Split View */}
          <div
            className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08]"
            role="tablist"
            aria-label="Live Game viewport mode"
          >
            {(
              [
                { id: 'youtube', label: 'YouTube Film', icon: Film },
                { id: 'court', label: '2D Court', icon: LayoutGrid },
                { id: 'split', label: 'Split View', icon: Columns2 },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = viewportMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setViewportMode(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-[#18191D] text-[#9A7214] dark:text-[#F3D06B] shadow-xs dark:shadow-none border border-slate-200/80 dark:border-[#D4AF37]/35'
                      : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenFibaImport && (
            <button
              type="button"
              onClick={onOpenFibaImport}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.12] text-slate-800 dark:text-white hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/60 hover:text-[#9A7214] dark:hover:text-[#F3D06B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileJson className="w-3.5 h-3.5 text-[#B48A1E] dark:text-[#F3D06B]" />
              Import FIBA JSON
            </button>
          )}

          {!user ? (
            <button
              type="button"
              onClick={() => void onSignIn()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/60 hover:text-[#9A7214] dark:hover:text-[#F3D06B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              Connect Live DB
            </button>
          ) : (
            <div className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-mono tabular-nums bg-emerald-50 dark:bg-[#0E0F12] border border-[#059669]/35 dark:border-[#10B981]/30 text-[#059669] dark:text-[#10B981] whitespace-nowrap shrink-0">
              <Database className="w-3.5 h-3.5" />
              DB Synced ({cloudSyncedCount})
            </div>
          )}

          {viewportMode !== 'youtube' && (
            <button
              type="button"
              onClick={toggleLiveSimulation}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isLiveSim
                  ? 'bg-[#DC2626] dark:bg-[#EF4444] text-white hover:bg-[#b91c1c] dark:hover:bg-[#dc2626]'
                  : 'bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B]'
              }`}
            >
              {isLiveSim ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop Sim
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  2D Live Sim
                </>
              )}
            </button>
          )}
        </div>
      </section>

      {/* Load YouTube Game / Live Stream Bar + Saved Film Sessions Switcher */}
      {isFilmModeActive && (
        <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] rounded-xl px-4 py-3 space-y-2.5 shadow-xs dark:shadow-none">
          <form
            onSubmit={handleLoadYouTubeForm}
            className="flex flex-col lg:flex-row lg:items-center gap-2.5"
          >
            <div className="relative flex-1 min-w-0">
              <Link2 className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={urlInputRef}
                type="text"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (urlError) setUrlError(null);
                }}
                placeholder="Paste YouTube game film or live stream URL (youtube.com/watch?v=..., youtu.be/..., or /live/...)"
                aria-label="YouTube Game or Live Stream URL"
                className="w-full pl-8 pr-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
              />
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
              <input
                type="text"
                value={opponentInput}
                onChange={(e) => setOpponentInput(e.target.value)}
                placeholder="Opponent name"
                aria-label="Opponent name for film session"
                className="w-full sm:w-40 px-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
              />

              <input
                type="date"
                value={sessionDateInput}
                onChange={(e) => setSessionDateInput(e.target.value)}
                aria-label="Game date"
                className="px-2.5 py-2 rounded-lg text-xs font-mono tabular-nums bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
              />

              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Film className="w-3.5 h-3.5" />
                Load YouTube Film
              </button>
            </div>
          </form>

          {urlError && (
            <p className="text-[11px] font-medium text-[#DC2626] dark:text-[#EF4444]">{urlError}</p>
          )}

          {/* Saved Game Sessions Strip for Active Team Account */}
          {gameSessions.length > 0 && (
            <div className="pt-2 border-t border-slate-200/80 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="text-[11px] font-medium text-slate-500 dark:text-neutral-400 whitespace-nowrap">
                  Saved {teamAccount.code} Film Sessions ({gameSessions.length}):
                </span>
                <select
                  aria-label="Select saved YouTube game session"
                  value={activeSession?.id ?? ''}
                  onChange={(e) => handleSelectSavedSession(e.target.value)}
                  className="bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-2.5 py-1 text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37] max-w-xs"
                >
                  {gameSessions.map((session) => (
                    <option key={session.id} value={session.id}>
                      vs {session.opponent_name} · {session.date} ({session.video_id})
                    </option>
                  ))}
                </select>

                {activeSession && (
                  <button
                    type="button"
                    onClick={handleDeleteCurrentSession}
                    title="Remove saved film session"
                    aria-label="Remove saved film session"
                    className="p-1.5 rounded-lg text-slate-500 dark:text-neutral-400 hover:text-[#DC2626] dark:hover:text-[#EF4444] hover:bg-slate-100 dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-neutral-400">
                Press <kbd className="px-1 py-0.5 rounded bg-slate-100 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] text-slate-800 dark:text-neutral-200">Enter</kbd> to stamp live clip at{' '}
                <span className="text-[#9A7214] dark:text-[#F3D06B] font-semibold">
                  {formatVideoTimestamp(ytCurrentSec)}
                </span>
              </span>
            </div>
          )}
        </section>
      )}

      {/* AI Auto-Detection Banner (visible when 2D Court is visible) */}
      {viewportMode !== 'youtube' && (
        <section className="bg-white dark:bg-[#18191D] border border-[#B48A1E]/40 dark:border-[#D4AF37]/30 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs dark:shadow-none">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="inline-flex items-center gap-1.5 font-display font-semibold text-[#9A7214] dark:text-[#F3D06B]">
              <Radio className="w-3.5 h-3.5" />
              AI Auto-Detection
            </span>
            <span className="text-slate-300 dark:text-white/20" aria-hidden="true">|</span>
            <span className="text-slate-600 dark:text-neutral-300">
              Handler:{' '}
              <span className="text-slate-900 dark:text-white font-semibold">
                #{handler?.number} {handler?.name}
              </span>
            </span>
            <span className="text-slate-300 dark:text-white/20" aria-hidden="true">·</span>
            <span className="text-slate-600 dark:text-neutral-300">
              Drive:{' '}
              <span className="text-slate-900 dark:text-white font-mono font-semibold">
                {activePossession.drive_direction}
              </span>
            </span>
            <span className="text-slate-300 dark:text-white/20" aria-hidden="true">·</span>
            <span className="text-slate-600 dark:text-neutral-300">
              Suggested Set:{' '}
              <span className="text-slate-900 dark:text-white font-semibold">
                {formatSetLabel(activePossession.detected_set)}
              </span>
            </span>
            <span className="text-slate-300 dark:text-white/20" aria-hidden="true">/</span>
            <span className="text-slate-600 dark:text-neutral-300">
              Coverage:{' '}
              <span className="text-slate-900 dark:text-white font-semibold">
                {formatCoverageLabel(activePossession.defensive_coverage)}
              </span>
            </span>
          </div>

          <span className="px-2.5 py-1 rounded-md bg-gradient-to-r from-[#C59B27] to-[#E5BE4B] dark:from-[#D4AF37] dark:to-[#F3D06B] text-[#0E0F12] text-[11px] font-mono font-bold tabular-nums whitespace-nowrap shrink-0">
            {confidencePct}% CONFIDENCE
          </span>
        </section>
      )}

      {/* Main Split: 65% Primary Viewport (YouTube / 2D Court / Split) | 35% 1-Click Bench Assist */}
      <div className="grid grid-cols-1 lg:grid-cols-[65fr_35fr] gap-5 items-start">
        {/* Left Viewport Column */}
        <div className="min-w-0 space-y-4">
          {isFilmModeActive && (
            <YouTubeFilmPlayer
              ref={ytPlayerRef}
              videoId={activeVideoId}
              sessionTitle={
                activeSession ? `vs ${activeSession.opponent_name}` : undefined
              }
              clipRequest={clipRequest}
              onTimeUpdate={(sec) => setYtCurrentSec(sec)}
              onFocusUrlInput={() => urlInputRef.current?.focus()}
              headerSlot={filmHeaderSlot}
            />
          )}

          {viewportMode !== 'youtube' && (
            <FibaCourtSimulator
              possession={activePossession}
              teamAccount={teamAccount}
              autoPlay={isLiveSim}
              loop={!isLiveSim}
              liveShotClockOverrideMs={isLiveSim ? simShotClockMs : null}
              liveGameClockOverrideMs={isLiveSim ? simGameClockMs : null}
              onClipComplete={isLiveSim ? advanceLiveStream : undefined}
              onPrevPossession={handlePrev}
              onNextPossession={handleNext}
              onSaveToPlaybook={onSaveToPlaybook}
              possessionIndex={activeIdx >= 0 ? activeIdx : 0}
              totalPossessions={possessions.length}
              canvasHeaderSlot={broadcastHeaderSlot}
            />
          )}
        </div>

        {/* Right: 1-Click Bench Assist Hotkey Panel */}
        <aside className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] rounded-xl p-4 space-y-4 min-w-0 shadow-xs dark:shadow-none lg:sticky lg:top-5">
          <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-200 dark:border-white/[0.06]">
            <div>
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
                1-Click Bench Assist
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5 flex items-center gap-1">
                <Keyboard className="w-3 h-3 text-[#B48A1E] dark:text-[#D4AF37]" />
                {canStampYouTube
                  ? 'Hotkeys stamp live YouTube clips'
                  : 'Click or press keyboard hotkeys'}
              </p>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Lead / Lag Timestamp Settings Popover Trigger */}
              {isFilmModeActive && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setStampPopoverOpen((v) => !v)}
                    title="Adjust clip lead/lag seconds"
                    aria-label="Adjust clip lead and lag seconds"
                    aria-expanded={stampPopoverOpen}
                    className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-mono font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                      stampPopoverOpen
                        ? 'bg-amber-50 dark:bg-[#D4AF37]/15 border-[#B48A1E] dark:border-[#F3D06B] text-[#9A7214] dark:text-[#F3D06B]'
                        : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/50'
                    }`}
                  >
                    <SlidersHorizontal className="w-3 h-3" />
                    -{stampWindow.leadSec}s/+{stampWindow.lagSec}s
                  </button>

                  {stampPopoverOpen && (
                    <div className="absolute right-0 top-full mt-1.5 z-40 w-64 bg-white dark:bg-[#121318] border border-slate-200 dark:border-white/[0.14] rounded-xl shadow-xl dark:shadow-2xl p-3.5 space-y-3 text-xs">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-white/[0.08]">
                        <span className="font-display font-bold text-slate-900 dark:text-white">
                          Clip Stamp Window
                        </span>
                        <button
                          type="button"
                          onClick={() => setStampPopoverOpen(false)}
                          className="p-0.5 rounded text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          aria-label="Close stamp settings"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <label className="block space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-600 dark:text-neutral-300">
                            Lead-in before Enter
                          </span>
                          <span className="font-mono font-bold text-[#9A7214] dark:text-[#F3D06B] tabular-nums">
                            -{stampWindow.leadSec}s
                          </span>
                        </div>
                        <input
                          type="range"
                          min={2}
                          max={30}
                          step={1}
                          value={stampWindow.leadSec}
                          onChange={(e) =>
                            setStampWindow((prev) => ({
                              ...prev,
                              leadSec: Number(e.target.value),
                            }))
                          }
                          className="aureon-scrubber w-full"
                        />
                      </label>

                      <label className="block space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-600 dark:text-neutral-300">
                            Lag-out after Enter
                          </span>
                          <span className="font-mono font-bold text-[#9A7214] dark:text-[#F3D06B] tabular-nums">
                            +{stampWindow.lagSec}s
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={15}
                          step={1}
                          value={stampWindow.lagSec}
                          onChange={(e) =>
                            setStampWindow((prev) => ({
                              ...prev,
                              lagSec: Number(e.target.value),
                            }))
                          }
                          className="aureon-scrubber w-full"
                        />
                      </label>

                      <div className="flex items-center justify-between pt-1.5 border-t border-slate-200 dark:border-white/[0.06] text-[11px]">
                        <span className="font-mono tabular-nums text-slate-500 dark:text-neutral-400">
                          Total: {stampWindow.leadSec + stampWindow.lagSec}s clip
                        </span>
                        <button
                          type="button"
                          onClick={() => setStampWindow({ leadSec: 10, lagSec: 2 })}
                          className="font-semibold text-[#9A7214] dark:text-[#F3D06B] hover:underline cursor-pointer"
                        >
                          Reset (-10/+2)
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {onOpenSaveToBin && (
                <button
                  type="button"
                  onClick={() => onOpenSaveToBin(activePossession.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-50 dark:bg-[#0E0F12] border border-[#B48A1E]/45 dark:border-[#D4AF37]/40 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                  Save to Bin
                </button>
              )}

              <button
                type="button"
                onClick={() => onToggleBookmark(activePossession.id)}
                className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                  isBookmarked
                    ? 'bg-[#C59B27]/15 dark:bg-[#D4AF37]/15 border-[#B48A1E]/50 dark:border-[#D4AF37]/50 text-[#9A7214] dark:text-[#F3D06B]'
                    : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
                }`}
                title={isBookmarked ? 'Bookmarked' : 'Bookmark clip'}
                aria-label="Bookmark possession"
              >
                {isBookmarked ? (
                  <BookmarkCheck className="w-4 h-4" />
                ) : (
                  <Bookmark className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* Coverage Hotkeys: [H] [D] [S] [I] [B] */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-600 dark:text-neutral-300">
                Defensive Coverage
              </span>
              <span className="font-mono font-semibold text-[#9A7214] dark:text-[#F3D06B]">
                {formatCoverageLabel(selectedCoverage)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {COVERAGE_HOTKEYS.map((item) => {
                const active = selectedCoverage === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setSelectedCoverage(item.value)}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      item.key === 'B' ? 'col-span-2' : ''
                    } ${
                      active
                        ? 'bg-[#C59B27]/15 dark:bg-[#D4AF37]/18 border-[#B48A1E] dark:border-[#F3D06B] text-slate-900 dark:text-white font-semibold'
                        : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:border-slate-300 dark:hover:border-white/20 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <kbd
                      className={`inline-flex items-center justify-center w-5 h-5 rounded text-[10px] font-mono font-bold shrink-0 ${
                        active
                          ? 'bg-[#B48A1E] dark:bg-[#F3D06B] text-white dark:text-[#0E0F12]'
                          : 'bg-white dark:bg-[#18191D] text-slate-700 dark:text-neutral-400 border border-slate-300 dark:border-white/[0.1]'
                      }`}
                    >
                      {item.key}
                    </kbd>
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Set Hotkeys: [1] [2] [3] [4] */}
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-white/[0.06]">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-600 dark:text-neutral-300">Offensive Set</span>
              <span className="font-mono font-semibold text-[#9A7214] dark:text-[#F3D06B]">
                {formatSetLabel(selectedSet)}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {SET_HOTKEYS.map((item) => {
                const active = selectedSet === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setSelectedSet(item.value)}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#C59B27]/15 dark:bg-[#D4AF37]/18 border-[#B48A1E] dark:border-[#F3D06B] text-slate-900 dark:text-white font-semibold'
                        : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:border-slate-300 dark:hover:border-white/20 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <kbd
                      className={`inline-flex items-center justify-center w-5 h-5 rounded text-[10px] font-mono font-bold shrink-0 ${
                        active
                          ? 'bg-[#B48A1E] dark:bg-[#F3D06B] text-white dark:text-[#0E0F12]'
                          : 'bg-white dark:bg-[#18191D] text-slate-700 dark:text-neutral-400 border border-slate-300 dark:border-white/[0.1]'
                      }`}
                    >
                      {item.key}
                    </kbd>
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Action Tag Chips (Action-Level Decomposition) */}
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-white/[0.06]">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-medium text-slate-600 dark:text-neutral-300">Action Tags</span>
              <span className="font-mono text-slate-500 dark:text-neutral-400">
                {selectedActions.length} active
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ACTION_CATALOG.map((act) => {
                const active = selectedActions.includes(act);
                return (
                  <button
                    key={act}
                    type="button"
                    onClick={() =>
                      setSelectedActions((prev) =>
                        prev.includes(act) ? prev.filter((x) => x !== act) : [...prev, act]
                      )
                    }
                    className={`px-2 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#C59B27] dark:bg-[#D4AF37] border-[#B48A1E] dark:border-[#F3D06B] text-[#0E0F12] font-semibold'
                        : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:border-slate-300 dark:hover:border-white/25'
                    }`}
                  >
                    {formatActionLabel(act)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* [Enter] Confirm & Stamp Possession */}
          <div className="pt-3 border-t border-slate-200 dark:border-white/[0.06] space-y-2">
            {canStampYouTube && (
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-neutral-400 px-0.5">
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3 h-3 text-[#B48A1E] dark:text-[#F3D06B]" />
                  Next Clip Window
                </span>
                <span className="font-semibold text-[#9A7214] dark:text-[#F3D06B]">
                  {formatVideoTimestamp(Math.max(0, ytCurrentSec - stampWindow.leadSec))} –{' '}
                  {formatVideoTimestamp(ytCurrentSec + stampWindow.lagSec)}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleConfirmSave()}
              disabled={isSaving}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-bold bg-[#059669] dark:bg-[#10B981] text-white dark:text-[#0E0F12] hover:bg-[#047857] dark:hover:bg-[#34d399] disabled:opacity-60 transition-colors cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>
                {isSaving
                  ? 'Saving...'
                  : canStampYouTube
                  ? 'Stamp YouTube Clip & Log'
                  : 'Confirm & Save to Live DB'}
              </span>
              <kbd className="ml-1 px-1.5 py-0.5 rounded bg-black/20 text-white dark:text-[#0E0F12] font-mono text-[10px]">
                Enter
              </kbd>
            </button>

            {saveToast && (
              <div className="text-[11px] font-mono text-[#059669] dark:text-[#10B981] text-center">
                ✓ {saveToast.label} ({saveToast.isCloud ? 'Firestore Live DB' : 'Local Live Store'})
              </div>
            )}

            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-neutral-500 pt-1">
              <span>{loggedCount} confirmed this session</span>
              <span className="font-mono text-slate-600 dark:text-neutral-400">
                {user ? 'Cloud Sync Active' : 'Sign in for Cloud Sync'}
              </span>
            </div>
          </div>

          {/* Active Counter Hint */}
          <div className="pt-3 border-t border-slate-200 dark:border-white/[0.06] text-xs space-y-1">
            <div className="text-[11px] text-slate-500 dark:text-neutral-400">AI Tactical Note</div>
            <div className="text-[#9A7214] dark:text-[#F3D06B] font-medium">
              {activePossession.ai_suggested_set}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-neutral-500">
              Outcome: {formatOutcomeLabel(activePossession.outcome)} ({activePossession.points} pts)
            </div>
          </div>
        </aside>
      </div>

      {/* Live Scrolling Possession Feed */}
      <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] rounded-xl overflow-hidden shadow-xs dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 border-b border-slate-200 dark:border-white/[0.06]">
          <div>
            <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
              Live Logged Possession Feed
            </h3>
            <p className="text-xs text-slate-600 dark:text-neutral-400">
              Click any film-stamped possession to seek YouTube to its clip window (auto-pauses at end), or click any row to replay on the 2D court
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
            {videoTaggedCount > 0 && (
              <span className="font-semibold text-[#059669] dark:text-[#10B981]">
                {videoTaggedCount} YouTube Clips
              </span>
            )}
            <span className="font-semibold text-[#B48A1E] dark:text-[#F3D06B]">
              {possessions.length} Possessions
            </span>
          </div>
        </div>

        <div className="max-h-80 overflow-y-auto overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50 dark:bg-[#18191D] z-10">
              <tr className="border-b border-slate-200 dark:border-white/[0.06] text-slate-600 dark:text-neutral-400 font-medium">
                <th className="py-2.5 pl-5 pr-3">ID</th>
                <th className="py-2.5 px-3">Film Clip</th>
                <th className="py-2.5 px-3">Clock</th>
                <th className="py-2.5 px-3">Off</th>
                <th className="py-2.5 px-3">Set</th>
                <th className="py-2.5 px-3">Coverage</th>
                <th className="py-2.5 px-3">Ball Handler</th>
                <th className="py-2.5 px-3">Drive</th>
                <th className="py-2.5 px-3 text-right">Hedge</th>
                <th className="py-2.5 px-3">Outcome</th>
                <th className="py-2.5 px-3 text-right">Pts</th>
                <th className="py-2.5 pl-2 pr-5 text-right">Bin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.04]">
              {[...possessions].reverse().map((p) => {
                const isSelected = p.id === activePossession.id;
                const bh = getPlayerById(p.ball_handler_id);
                const isLiveConfirmed = p.id.startsWith('LIVE-');
                const hasVideoClip = Boolean(
                  p.video_id && typeof p.video_start_sec === 'number'
                );

                return (
                  <tr
                    key={p.id}
                    onClick={() => handleSelectPossessionRow(p)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#C59B27]/12 dark:bg-[#D4AF37]/14 text-slate-900 dark:text-white'
                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.03] text-slate-700 dark:text-neutral-300'
                    }`}
                  >
                    <td className="py-2.5 pl-5 pr-3 font-mono tabular-nums whitespace-nowrap">
                      <span
                        className={
                          isLiveConfirmed
                            ? 'text-[#059669] dark:text-[#10B981] font-semibold'
                            : isSelected
                            ? 'text-[#9A7214] dark:text-[#F3D06B] font-semibold'
                            : 'text-slate-500 dark:text-neutral-400'
                        }
                      >
                        {p.id}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                      {hasVideoClip && typeof p.video_start_sec === 'number' ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-[#9A7214] dark:text-[#F3D06B]">
                          <Play className="w-3 h-3 fill-current shrink-0" />
                          {formatVideoTimestamp(p.video_start_sec)}
                          {typeof p.video_end_sec === 'number'
                            ? `–${formatVideoTimestamp(p.video_end_sec)}`
                            : ''}
                        </span>
                      ) : (
                        <span className="text-slate-400 dark:text-neutral-600">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                      Q{p.period} {formatGameClock(p.game_clock_ms)}
                    </td>
                    <td className="py-2.5 px-3 font-semibold whitespace-nowrap">
                      <span
                        style={
                          p.offense_team === 'OUR' ? { color: teamAccount.primaryColor } : undefined
                        }
                        className={
                          p.offense_team === 'OUR' ? '' : 'text-slate-500 dark:text-neutral-400'
                        }
                      >
                        {p.offense_team === 'OUR' ? teamAccount.code : GAME_META.oppTeamCode}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                      {formatSetLabel(p.detected_set)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {formatCoverageLabel(p.defensive_coverage)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="font-mono text-slate-400 dark:text-neutral-500 mr-1">
                        #{bh?.number}
                      </span>
                      <span>{bh?.name}</span>
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">{p.drive_direction}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {typeof p.hedge_distance_m === 'number' ? (
                        <span
                          className={
                            p.hedge_distance_m <= 1.2
                              ? 'text-[#059669] dark:text-[#10B981] font-medium'
                              : 'text-slate-500 dark:text-neutral-400'
                          }
                        >
                          {p.hedge_distance_m.toFixed(2)}m
                        </span>
                      ) : (
                        <span className="text-slate-400 dark:text-neutral-600">—</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={
                          p.points > 0
                            ? p.offense_team === 'OUR'
                              ? 'text-[#059669] dark:text-[#10B981] font-medium'
                              : 'text-[#DC2626] dark:text-[#EF4444] font-medium'
                            : 'text-slate-500 dark:text-neutral-400'
                        }
                      >
                        {formatOutcomeLabel(p.outcome)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                      {p.points}
                    </td>
                    <td className="py-2.5 pl-2 pr-5 text-right whitespace-nowrap">
                      {onOpenSaveToBin && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenSaveToBin(p.id);
                          }}
                          title="Save to Bin"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-[10px] font-medium text-slate-700 dark:text-neutral-300 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/50 hover:text-[#9A7214] dark:hover:text-[#F3D06B] cursor-pointer"
                        >
                          <FolderPlus className="w-3 h-3" />
                          + Bin
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
