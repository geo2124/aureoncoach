import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Play,
  Square,
  Search,
  RotateCcw,
  Bookmark,
  BookmarkCheck,
  Film,
  Radar,
  FileDown,
  Download,
  Video,
  Loader2,
  FolderPlus,
  Layers,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Legend,
} from 'recharts';
import { ALL_PLAYERS, ROSTER_OPP } from '../data/mockGame';
import {
  ClipNote,
  DefensiveCoverage,
  DriveDirection,
  Possession,
  TeamAccount,
  TelestrationAnnotation,
} from '../types/aureon';
import {
  ActionExplorerRow,
  computeActionExplorer,
  computeReadReactProfile,
  computeSetBreakdown,
  formatActionLabel,
  formatCoverageLabel,
  formatGameClock,
  formatOutcomeLabel,
  formatSetLabel,
  getPlayerById,
} from '../utils/analytics';
import { exportReadReactScoutPdf } from '../utils/pdfExport';
import { exportPossessionMp4 } from '../utils/clipExport';
import { useTheme } from '../context/ThemeContext';
import { useBridge } from '../context/BridgeContext';
import { formatVideoTimestamp, hasVideoTimestamp } from '../utils/youtube';
import { FibaCourtSimulator } from './FibaCourtSimulator';
import { FilmPlaylistModal } from './FilmPlaylistModal';

interface ScoutingClipsViewProps {
  possessions: Possession[];
  teamAccount: TeamAccount;
  selectedPossessionId: string;
  onSelectPossession: (id: string) => void;
  initialPlayerFilter: string | 'ALL';
  onClearInitialPlayer: () => void;
  initialSetFilter?: string | 'ALL';
  initialCoverageFilter?: DefensiveCoverage | 'ALL';
  onClearInitialTendency?: () => void;
  clipNotes: Record<string, ClipNote>;
  onToggleBookmark: (id: string) => void;
  onSaveNote: (id: string, note: string) => void;
  onOpenSaveToBin?: (possessionId: string) => void;
  onSaveToPlaybook?: (payload: {
    possession: Possession;
    annotations: TelestrationAnnotation[];
    freezeTimeMs: number;
  }) => void;
}

type OutcomeGroup = 'Made' | 'Missed' | 'Turnover';

function getOutcomeGroup(outcome: Possession['outcome']): OutcomeGroup | 'Foul' {
  if (outcome === 'Made_2PT' || outcome === 'Made_3PT') return 'Made';
  if (outcome === 'Missed_2PT' || outcome === 'Missed_3PT') return 'Missed';
  if (outcome === 'Turnover') return 'Turnover';
  return 'Foul';
}

export const ScoutingClipsView: React.FC<ScoutingClipsViewProps> = ({
  possessions,
  teamAccount,
  selectedPossessionId,
  onSelectPossession,
  initialPlayerFilter,
  onClearInitialPlayer,
  initialSetFilter = 'ALL',
  initialCoverageFilter = 'ALL',
  onClearInitialTendency,
  clipNotes,
  onToggleBookmark,
  onOpenSaveToBin,
  onSaveToPlaybook,
}) => {
  const { theme, isLight } = useTheme();
  const { requestClipDownload, downloadingClipId } = useBridge();
  const [subView, setSubView] = useState<'library' | 'actions' | 'hub'>('library');
  const [filmPlaylist, setFilmPlaylist] = useState<{
    title: string;
    subtitle?: string;
    clips: Possession[];
    actionLabel?: string;
  } | null>(null);

  // Multi-select filter chip state (Instant Clip Library)
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedPlayers, setSelectedPlayers] = useState<string[]>([]);
  const [selectedDirections, setSelectedDirections] = useState<DriveDirection[]>([]);
  const [selectedSets, setSelectedSets] = useState<string[]>([]);
  const [selectedCoverages, setSelectedCoverages] = useState<DefensiveCoverage[]>([]);
  const [selectedOutcomes, setSelectedOutcomes] = useState<OutcomeGroup[]>([]);

  // Playlist auto-play state
  const [isPlaylistPlaying, setIsPlaylistPlaying] = useState<boolean>(false);
  const [playlistIndex, setPlaylistIndex] = useState<number>(0);

  // Action Explorer dedicated playlist state
  const [actionScope, setActionScope] = useState<'OPP' | 'OUR' | 'ALL'>('OPP');
  const [selectedActionType, setSelectedActionType] = useState<string | null>(null);
  const [actionClipIdx, setActionClipIdx] = useState<number>(0);
  const [isActionPlaylistPlaying, setIsActionPlaylistPlaying] = useState<boolean>(false);

  // Per-row 2D MP4 export indicator
  const [exportingClipId, setExportingClipId] = useState<string | null>(null);

  // Read & React Hub state (default opponent #8 Marko Petrovic)
  const [scoutPlayerId, setScoutPlayerId] = useState<string>('opp-8');

  const handleExportRowClip = async (pos: Possession) => {
    if (exportingClipId) return;
    setExportingClipId(pos.id);
    try {
      await exportPossessionMp4(pos, teamAccount, undefined, [], theme);
    } finally {
      setExportingClipId(null);
    }
  };

  // Support external jump from Live Game or Teams & Coaching ("View Player Clips")
  useEffect(() => {
    if (initialPlayerFilter !== 'ALL') {
      setSubView('library');
      setSelectedPlayers([initialPlayerFilter]);
      setSelectedSets([]);
      setSelectedCoverages([]);
      setSelectedDirections([]);
      setSelectedOutcomes([]);
      setSearchQuery('');
      if (initialPlayerFilter.startsWith('opp-')) setScoutPlayerId(initialPlayerFilter);
      onClearInitialPlayer();
    }
  }, [initialPlayerFilter, onClearInitialPlayer]);

  // Support external jump from Head Coach Tendencies Profiler (ATO / SLOB / BLOB)
  useEffect(() => {
    if (initialSetFilter !== 'ALL' || initialCoverageFilter !== 'ALL') {
      setSubView('library');
      setSelectedPlayers([]);
      setSelectedDirections([]);
      setSelectedOutcomes([]);
      setSearchQuery('');
      setSelectedSets(initialSetFilter !== 'ALL' ? [initialSetFilter] : []);
      setSelectedCoverages(initialCoverageFilter !== 'ALL' ? [initialCoverageFilter] : []);
      onClearInitialTendency?.();
    }
  }, [initialSetFilter, initialCoverageFilter, onClearInitialTendency]);

  const toggleItem = <T,>(list: T[], item: T, setter: React.Dispatch<React.SetStateAction<T[]>>) => {
    setIsPlaylistPlaying(false);
    setter(list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);
  };

  // Compute opponent best scoring set dynamically for preset pill
  const oppSetBreakdown = useMemo(
    () => computeSetBreakdown(possessions, 'OPP'),
    [possessions]
  );

  const oppBestSet = useMemo(() => {
    if (oppSetBreakdown.length === 0) return 'Empty_Corner';
    return [...oppSetBreakdown].sort((a, b) => b.ppp - a.ppp)[0].setName;
  }, [oppSetBreakdown]);

  const filteredClips = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return possessions.filter((p) => {
      if (selectedPlayers.length > 0 && !selectedPlayers.includes(p.ball_handler_id)) return false;
      if (selectedDirections.length > 0 && !selectedDirections.includes(p.drive_direction)) {
        return false;
      }
      if (selectedSets.length > 0 && !selectedSets.includes(p.detected_set)) return false;
      if (selectedCoverages.length > 0 && !selectedCoverages.includes(p.defensive_coverage)) {
        return false;
      }
      if (selectedOutcomes.length > 0) {
        const grp = getOutcomeGroup(p.outcome);
        if (grp === 'Foul' || !selectedOutcomes.includes(grp)) return false;
      }
      if (q) {
        const bh = getPlayerById(p.ball_handler_id);
        const hay = `${p.id} ${p.detected_set} ${p.defensive_coverage} ${bh?.name ?? ''} #${bh?.number ?? ''} ${p.drive_direction} ${p.outcome}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    possessions,
    searchQuery,
    selectedPlayers,
    selectedDirections,
    selectedSets,
    selectedCoverages,
    selectedOutcomes,
  ]);

  const filteredVideoClips = useMemo(
    () => filteredClips.filter(hasVideoTimestamp),
    [filteredClips]
  );

  const safePlaylistIdx =
    filteredClips.length > 0 ? Math.min(playlistIndex, filteredClips.length - 1) : 0;

  const activeClip = useMemo(() => {
    if (isPlaylistPlaying && filteredClips[safePlaylistIdx]) {
      return filteredClips[safePlaylistIdx];
    }
    return (
      filteredClips.find((p) => p.id === selectedPossessionId) ??
      filteredClips[0] ??
      possessions[0]
    );
  }, [isPlaylistPlaying, filteredClips, safePlaylistIdx, selectedPossessionId, possessions]);

  const advancePlaylist = useCallback(() => {
    if (filteredClips.length === 0) return;
    const next = playlistIndex + 1;
    if (next >= filteredClips.length) {
      setIsPlaylistPlaying(false);
      setPlaylistIndex(0);
      return;
    }
    setPlaylistIndex(next);
    onSelectPossession(filteredClips[next].id);
  }, [filteredClips, playlistIndex, onSelectPossession]);

  const togglePlayPlaylist = () => {
    if (filteredClips.length === 0) return;
    if (!isPlaylistPlaying) {
      setPlaylistIndex(0);
      onSelectPossession(filteredClips[0].id);
      setIsPlaylistPlaying(true);
    } else {
      setIsPlaylistPlaying(false);
    }
  };

  const resetFilters = () => {
    setIsPlaylistPlaying(false);
    setSearchQuery('');
    setSelectedPlayers([]);
    setSelectedDirections([]);
    setSelectedSets([]);
    setSelectedCoverages([]);
    setSelectedOutcomes([]);
    setPlaylistIndex(0);
  };

  const applyPreset = (preset: 'opp7-right' | 'opp8-hedge' | 'opp-best') => {
    resetFilters();
    if (preset === 'opp7-right') {
      setSelectedPlayers(['opp-7']);
      setSelectedDirections(['Right']);
      setSelectedOutcomes(['Made']);
    } else if (preset === 'opp8-hedge') {
      setSelectedPlayers(['opp-8']);
      setSelectedCoverages(['Hard_Hedge']);
    } else {
      setSelectedSets([oppBestSet]);
      setSelectedPlayers(ROSTER_OPP.map((p) => p.id));
    }
  };

  // Action Explorer rankings across all sets
  const actionExplorerRows = useMemo<ActionExplorerRow[]>(
    () => computeActionExplorer(possessions, actionScope),
    [possessions, actionScope]
  );

  const activeActionRow = useMemo(() => {
    if (selectedActionType) {
      return actionExplorerRows.find((r) => r.actionType === selectedActionType) ?? actionExplorerRows[0] ?? null;
    }
    return actionExplorerRows[0] ?? null;
  }, [actionExplorerRows, selectedActionType]);

  const safeActionClipIdx =
    activeActionRow && activeActionRow.clips.length > 0
      ? Math.min(actionClipIdx, activeActionRow.clips.length - 1)
      : 0;
  const activeActionClip = activeActionRow?.clips[safeActionClipIdx] ?? null;

  const actionVideoClips = useMemo(() => {
    if (!activeActionRow) return [];
    const seen = new Set<string>();
    const list: Possession[] = [];
    for (const entry of activeActionRow.clips) {
      const p = entry.possession;
      if (hasVideoTimestamp(p) && !seen.has(p.id)) {
        seen.add(p.id);
        list.push(p);
      }
    }
    return list;
  }, [activeActionRow]);

  const advanceActionPlaylist = useCallback(() => {
    if (!activeActionRow || activeActionRow.clips.length === 0) return;
    const next = actionClipIdx + 1;
    if (next >= activeActionRow.clips.length) {
      setIsActionPlaylistPlaying(false);
      setActionClipIdx(0);
      return;
    }
    setActionClipIdx(next);
  }, [activeActionRow, actionClipIdx]);

  const handleLaunchActionPlaylist = (actionType: string) => {
    setSelectedActionType(actionType);
    setActionClipIdx(0);
    setIsActionPlaylistPlaying(true);
  };

  // Read & React profile data
  const readReactProfile = useMemo(
    () => computeReadReactProfile(possessions, scoutPlayerId),
    [possessions, scoutPlayerId]
  );
  const scoutPlayer = getPlayerById(scoutPlayerId);

  const chartData = useMemo(
    () =>
      oppSetBreakdown.map((row) => ({
        name: row.label,
        frequency: Number(row.frequencyPct.toFixed(1)),
        ppp: Number(row.ppp.toFixed(2)),
        count: row.count,
      })),
    [oppSetBreakdown]
  );

  const chipClass = (active: boolean) =>
    `px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
      active
        ? 'bg-[#C59B27] dark:bg-[#D4AF37] border-[#B48A1E] dark:border-[#F3D06B] text-[#0E0F12] font-semibold'
        : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:border-slate-400 dark:hover:border-white/25 hover:text-slate-900 dark:hover:text-white'
    }`;

  return (
    <div className="space-y-5">
      {/* Header + 3 Sub-View Segmented Switch */}
      <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-display font-bold text-slate-900 dark:text-white">
            {teamAccount.code} — Scouting &amp; Clips
          </h1>
          <p className="text-xs text-slate-600 dark:text-neutral-400 mt-1">
            Query {teamAccount.name} film Synergy-style with auto-playing playlists or study Read &amp; React opponent tendencies.
          </p>
        </div>

        <div className="inline-flex flex-wrap items-center p-1 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08]">
          <button
            type="button"
            onClick={() => {
              setIsActionPlaylistPlaying(false);
              setSubView('library');
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subView === 'library'
                ? 'bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12]'
                : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            Instant Clip Library
          </button>
          <button
            type="button"
            onClick={() => {
              setIsPlaylistPlaying(false);
              setSubView('actions');
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subView === 'actions'
                ? 'bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12]'
                : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Action Explorer
          </button>
          <button
            type="button"
            onClick={() => {
              setIsPlaylistPlaying(false);
              setIsActionPlaylistPlaying(false);
              setSubView('hub');
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subView === 'hub'
                ? 'bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12]'
                : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Radar className="w-3.5 h-3.5" />
            Read &amp; React Hub
          </button>
        </div>
      </section>

      {subView === 'library' ? (
        <div className="space-y-5">
          {/* Synergy-Style Query Engine Panel */}
          <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-5 space-y-4">
            {/* Quick-Query Search + 1-Click Presets */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setIsPlaylistPlaying(false);
                    setSearchQuery(e.target.value);
                  }}
                  placeholder="Quick search player, set, coverage, outcome..."
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg pl-9 pr-3 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => applyPreset('opp7-right')}
                  className="px-3 py-1.5 rounded-full text-[11px] font-medium bg-amber-50 dark:bg-[#0E0F12] border border-[#B48A1E]/40 dark:border-[#D4AF37]/40 text-[#9A7214] dark:text-[#F3D06B] hover:bg-amber-100 dark:hover:bg-[#D4AF37]/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  #7 Scoring Going Right
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('opp8-hedge')}
                  className="px-3 py-1.5 rounded-full text-[11px] font-medium bg-amber-50 dark:bg-[#0E0F12] border border-[#B48A1E]/40 dark:border-[#D4AF37]/40 text-[#9A7214] dark:text-[#F3D06B] hover:bg-amber-100 dark:hover:bg-[#D4AF37]/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  All Hard Hedges on #8
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('opp-best')}
                  className="px-3 py-1.5 rounded-full text-[11px] font-medium bg-amber-50 dark:bg-[#0E0F12] border border-[#B48A1E]/40 dark:border-[#D4AF37]/40 text-[#9A7214] dark:text-[#F3D06B] hover:bg-amber-100 dark:hover:bg-[#D4AF37]/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Opponent Best Scoring Set
                </button>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Clear
                </button>
              </div>
            </div>

            {/* Multi-Select Filter Chip Rows */}
            <div className="space-y-2.5 pt-3 border-t border-slate-200 dark:border-white/[0.06] text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500 dark:text-neutral-500 font-medium w-20 shrink-0">Player</span>
                {ALL_PLAYERS.filter((p) => p.team === 'OPP')
                  .concat(ALL_PLAYERS.filter((p) => p.team === 'OUR'))
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => toggleItem(selectedPlayers, p.id, setSelectedPlayers)}
                      className={chipClass(selectedPlayers.includes(p.id))}
                    >
                      {p.team === 'OPP' ? 'OPP' : teamAccount.code} #{p.number}
                    </button>
                  ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500 dark:text-neutral-500 font-medium w-20 shrink-0">Direction</span>
                {(['Left', 'Right', 'Middle'] as DriveDirection[]).map((dir) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => toggleItem(selectedDirections, dir, setSelectedDirections)}
                    className={chipClass(selectedDirections.includes(dir))}
                  >
                    {dir}
                  </button>
                ))}
                <span className="text-slate-500 dark:text-neutral-500 font-medium ml-4 mr-1 shrink-0">Outcome</span>
                {(['Made', 'Missed', 'Turnover'] as OutcomeGroup[]).map((out) => (
                  <button
                    key={out}
                    type="button"
                    onClick={() => toggleItem(selectedOutcomes, out, setSelectedOutcomes)}
                    className={chipClass(selectedOutcomes.includes(out))}
                  >
                    {out}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500 dark:text-neutral-500 font-medium w-20 shrink-0">Set</span>
                {['Horns_Right', 'Spain_PnR', 'Delay_Split', 'Empty_Corner', 'Transition'].map(
                  (set) => (
                    <button
                      key={set}
                      type="button"
                      onClick={() => toggleItem(selectedSets, set, setSelectedSets)}
                      className={chipClass(selectedSets.includes(set))}
                    >
                      {formatSetLabel(set)}
                    </button>
                  )
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-slate-500 dark:text-neutral-500 font-medium w-20 shrink-0">Coverage</span>
                {(['Hard_Hedge', 'Drop', 'Switch', 'ICE', 'Blitz'] as DefensiveCoverage[]).map(
                  (cov) => (
                    <button
                      key={cov}
                      type="button"
                      onClick={() => toggleItem(selectedCoverages, cov, setSelectedCoverages)}
                      className={chipClass(selectedCoverages.includes(cov))}
                    >
                      {formatCoverageLabel(cov)}
                    </button>
                  )
                )}
              </div>
            </div>
          </section>

          {/* Playlist Player & Table */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className="xl:col-span-7">
              <FibaCourtSimulator
                possession={activeClip}
                teamAccount={teamAccount}
                autoPlay={isPlaylistPlaying}
                loop={!isPlaylistPlaying}
                onClipComplete={isPlaylistPlaying ? advancePlaylist : undefined}
                possessionIndex={
                  isPlaylistPlaying
                    ? safePlaylistIdx
                    : Math.max(
                        0,
                        filteredClips.findIndex((p) => p.id === activeClip.id)
                      )
                }
                totalPossessions={filteredClips.length}
                onPrevPossession={() => {
                  if (filteredClips.length === 0) return;
                  const cur = filteredClips.findIndex((p) => p.id === activeClip.id);
                  const prev = cur <= 0 ? filteredClips.length - 1 : cur - 1;
                  setPlaylistIndex(prev);
                  onSelectPossession(filteredClips[prev].id);
                }}
                onNextPossession={() => {
                  if (filteredClips.length === 0) return;
                  const cur = filteredClips.findIndex((p) => p.id === activeClip.id);
                  const next = cur >= filteredClips.length - 1 ? 0 : cur + 1;
                  setPlaylistIndex(next);
                  onSelectPossession(filteredClips[next].id);
                }}
                onSaveToPlaybook={onSaveToPlaybook}
                canvasHeaderSlot={
                  isPlaylistPlaying ? (
                    <div className="bg-amber-50 dark:bg-[#D4AF37]/15 border-b border-[#B48A1E]/30 dark:border-[#D4AF37]/30 px-4 py-1.5 flex items-center justify-between text-xs font-mono text-[#9A7214] dark:text-[#F3D06B]">
                      <span>
                        AUTO-PLAYING PLAYLIST · CLIP {safePlaylistIdx + 1} OF {filteredClips.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsPlaylistPlaying(false)}
                        className="text-slate-900 dark:text-white hover:underline cursor-pointer"
                      >
                        Stop
                      </button>
                    </div>
                  ) : undefined
                }
              />
            </div>

            <section className="xl:col-span-5 bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Matching Clips ({filteredClips.length})
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {filteredVideoClips.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsPlaylistPlaying(false);
                        setFilmPlaylist({
                          title: `Film Playlist — ${filteredVideoClips.length} Clips`,
                          subtitle: `${teamAccount.name} · Real YouTube timestamp playback`,
                          clips: filteredVideoClips,
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 dark:bg-[#10B981]/15 border border-[#059669]/35 dark:border-[#10B981]/35 text-[#059669] dark:text-[#10B981] hover:bg-[#059669] dark:hover:bg-[#10B981] hover:text-white dark:hover:text-[#0E0F12] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5" />
                      Watch Film Playlist ({filteredVideoClips.length})
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={togglePlayPlaylist}
                    disabled={filteredClips.length === 0}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer ${
                      isPlaylistPlaying
                        ? 'bg-[#DC2626] dark:bg-[#EF4444] text-white hover:bg-[#b91c1c] dark:hover:bg-[#dc2626]'
                        : 'bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B]'
                    }`}
                  >
                    {isPlaylistPlaying ? (
                      <>
                        <Square className="w-3 h-3 fill-current" />
                        Stop Playlist
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3 fill-current" />
                        Play Playlist
                      </>
                    )}
                  </button>
                </div>
              </div>

              {filteredClips.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-600 dark:text-neutral-400 space-y-2">
                  <div>No possessions match these filter chips.</div>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="text-[#9A7214] dark:text-[#F3D06B] font-semibold hover:underline cursor-pointer"
                  >
                    Clear All Chips
                  </button>
                </div>
              ) : (
                <div className="max-h-[420px] overflow-y-auto overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-[#18191D] z-10">
                      <tr className="border-b border-slate-200 dark:border-white/[0.06] text-slate-600 dark:text-neutral-400 font-medium">
                        <th className="py-2 pl-4 pr-2">Clock</th>
                        <th className="py-2 px-2">Set</th>
                        <th className="py-2 px-2">Coverage</th>
                        <th className="py-2 px-2">Handler</th>
                        <th className="py-2 px-2">Dir</th>
                        <th className="py-2 px-2">Outcome</th>
                        <th className="py-2 px-2 text-right">Pts</th>
                        <th className="py-2 pl-2 pr-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/[0.04]">
                      {filteredClips.map((p, idx) => {
                        const bh = getPlayerById(p.ball_handler_id);
                        const isSelected = p.id === activeClip.id;
                        const isSaved = Boolean(clipNotes[p.id]?.bookmarked);
                        return (
                          <tr
                            key={p.id}
                            onClick={() => {
                              setIsPlaylistPlaying(false);
                              setPlaylistIndex(idx);
                              onSelectPossession(p.id);
                            }}
                            className={`cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-[#C59B27]/12 dark:bg-[#D4AF37]/14 text-slate-900 dark:text-white'
                                : 'hover:bg-slate-50 dark:hover:bg-white/[0.03] text-slate-700 dark:text-neutral-300'
                            }`}
                          >
                            <td className="py-2.5 pl-4 pr-2 font-mono tabular-nums whitespace-nowrap">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onToggleBookmark(p.id);
                                }}
                                aria-label="Toggle bookmark"
                                className="mr-1.5 inline-flex align-middle text-slate-400 dark:text-neutral-500 hover:text-[#B48A1E] dark:hover:text-[#F3D06B] cursor-pointer"
                              >
                                {isSaved ? (
                                  <BookmarkCheck className="w-3 h-3 text-[#B48A1E] dark:text-[#F3D06B]" />
                                ) : (
                                  <Bookmark className="w-3 h-3" />
                                )}
                              </button>
                              Q{p.period} {formatGameClock(p.game_clock_ms)}
                              {hasVideoTimestamp(p) && (
                                <span
                                  title="Real YouTube clip timestamp"
                                  className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-[#10B981]/15 border border-[#059669]/30 dark:border-[#10B981]/30 text-[9px] font-mono font-semibold text-[#059669] dark:text-[#10B981]"
                                >
                                  {formatVideoTimestamp(p.video_start_sec)}
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                              {formatSetLabel(p.detected_set)}
                            </td>
                            <td className="py-2.5 px-2 whitespace-nowrap">
                              {formatCoverageLabel(p.defensive_coverage)}
                            </td>
                            <td className="py-2.5 px-2 font-mono whitespace-nowrap">
                              #{bh?.number}
                            </td>
                            <td className="py-2.5 px-2 whitespace-nowrap">{p.drive_direction}</td>
                            <td className="py-2.5 px-2 whitespace-nowrap">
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
                            <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                              {p.points}
                            </td>
                            <td className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    void handleExportRowClip(p);
                                  }}
                                  disabled={Boolean(exportingClipId)}
                                  title="Download 2D Clip (.mp4)"
                                  aria-label={`Download 2D clip ${p.id}`}
                                  className="p-1 rounded bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] disabled:opacity-45 cursor-pointer"
                                >
                                  {exportingClipId === p.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Download className="w-3 h-3" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (hasVideoTimestamp(p)) {
                                      void requestClipDownload(p, teamAccount.code);
                                    } else {
                                      void handleExportRowClip(p);
                                    }
                                  }}
                                  disabled={
                                    hasVideoTimestamp(p)
                                      ? downloadingClipId === p.id
                                      : Boolean(exportingClipId)
                                  }
                                  title={
                                    hasVideoTimestamp(p)
                                      ? 'Download Video MP4 (Local Bridge / yt-dlp command)'
                                      : 'Download 2D Fallback MP4 (tag YouTube film in Live Game for raw video)'
                                  }
                                  aria-label={`Download Video MP4 ${p.id}`}
                                  className={`p-1 rounded border disabled:opacity-45 cursor-pointer ${
                                    hasVideoTimestamp(p)
                                      ? 'bg-emerald-50 dark:bg-[#10B981]/15 border-[#059669]/35 dark:border-[#10B981]/35 text-[#059669] dark:text-[#10B981] hover:bg-[#059669] dark:hover:bg-[#10B981] hover:text-white dark:hover:text-[#0E0F12]'
                                      : 'bg-slate-100 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white'
                                  }`}
                                >
                                  {downloadingClipId === p.id ? (
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Video className="w-3 h-3" />
                                  )}
                                </button>
                                {onOpenSaveToBin && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenSaveToBin(p.id);
                                    }}
                                    title="Save to Bin"
                                    aria-label={`Save ${p.id} to bin`}
                                    className="p-1 rounded bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-600 dark:text-neutral-300 hover:border-[#B48A1E]/50 dark:hover:border-[#D4AF37]/50 hover:text-[#9A7214] dark:hover:text-[#F3D06B] cursor-pointer"
                                  >
                                    <FolderPlus className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      ) : subView === 'actions' ? (
        /* Sub-View 2: Action Explorer (Action-Level Decomposition across ALL sets) */
        <div className="space-y-5">
          <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                  Action Explorer — Reading Actions Across Every Set
                </h2>
                <p className="text-xs text-slate-600 dark:text-neutral-400 mt-0.5">
                  Automatically detects recurring building-block actions (Zoom, Spain, DHO, Ghost Screen) across all plays. Click any action to jump straight into its timestamp window.
                </p>
              </div>
              <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08]">
                {(
                  [
                    { id: 'OPP', label: 'Opponent Plays' },
                    { id: 'OUR', label: `${teamAccount.code} Plays` },
                    { id: 'ALL', label: 'All Plays' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setIsActionPlaylistPlaying(false);
                      setActionScope(s.id);
                      setActionClipIdx(0);
                    }}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      actionScope === s.id
                        ? 'bg-white dark:bg-[#262932] text-[#9A7214] dark:text-[#F3D06B] shadow-2xs dark:shadow-none'
                        : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Ranked Action Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {actionExplorerRows.map((row) => {
                const isSelected = activeActionRow?.actionType === row.actionType;
                return (
                  <button
                    key={row.actionType}
                    type="button"
                    onClick={() => handleLaunchActionPlaylist(row.actionType)}
                    className={`text-left rounded-xl p-4 border transition-colors cursor-pointer space-y-2 ${
                      isSelected
                        ? 'bg-amber-50/80 dark:bg-[#D4AF37]/14 border-[#B48A1E] dark:border-[#F3D06B]'
                        : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.08] hover:border-[#B48A1E]/55 dark:hover:border-[#D4AF37]/45'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-display font-bold text-slate-900 dark:text-white">
                        {row.label} Action
                      </span>
                      <span
                        className={`text-xs font-mono font-bold tabular-nums ${
                          row.ppp >= 1.1
                            ? 'text-[#DC2626] dark:text-[#EF4444]'
                            : row.ppp <= 0.85
                            ? 'text-[#059669] dark:text-[#10B981]'
                            : 'text-[#9A7214] dark:text-[#F3D06B]'
                        }`}
                      >
                        {row.ppp.toFixed(2)} PPP
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-neutral-400 leading-snug">
                      Appears in <span className="text-slate-900 dark:text-white font-semibold">{row.possessionCount}</span> possessions across{' '}
                      <span className="text-slate-900 dark:text-white font-semibold">{row.distinctSetCount}</span> different sets
                    </p>
                    <div className="flex items-center justify-between pt-1.5 border-t border-slate-200 dark:border-white/[0.06] text-[11px]">
                      <span className="font-mono text-slate-500 dark:text-neutral-500">
                        eFG {row.efgPct.toFixed(0)}% · TOV {row.tovPct.toFixed(0)}%
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold text-[#9A7214] dark:text-[#F3D06B]">
                        <Play className="w-3 h-3 fill-current" />
                        Watch
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {activeActionRow && activeActionClip && (
            <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
              <div className="xl:col-span-7">
                <FibaCourtSimulator
                  possession={activeActionClip.possession}
                  teamAccount={teamAccount}
                  autoPlay={isActionPlaylistPlaying}
                  loop={!isActionPlaylistPlaying}
                  clipStartMs={activeActionClip.start_ms}
                  clipEndMs={activeActionClip.end_ms}
                  onClipComplete={isActionPlaylistPlaying ? advanceActionPlaylist : undefined}
                  possessionIndex={safeActionClipIdx}
                  totalPossessions={activeActionRow.clips.length}
                  onPrevPossession={() => {
                    setIsActionPlaylistPlaying(false);
                    setActionClipIdx(
                      safeActionClipIdx <= 0
                        ? activeActionRow.clips.length - 1
                        : safeActionClipIdx - 1
                    );
                  }}
                  onNextPossession={() => {
                    setIsActionPlaylistPlaying(false);
                    setActionClipIdx(
                      safeActionClipIdx >= activeActionRow.clips.length - 1
                        ? 0
                        : safeActionClipIdx + 1
                    );
                  }}
                  onSaveToPlaybook={onSaveToPlaybook}
                  canvasHeaderSlot={
                    <div className="bg-amber-50 dark:bg-[#D4AF37]/15 border-b border-[#B48A1E]/30 dark:border-[#D4AF37]/30 px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-[#9A7214] dark:text-[#F3D06B]">
                      <span>
                        {activeActionRow.label.toUpperCase()} WINDOW:{' '}
                        {(activeActionClip.start_ms / 1000).toFixed(1)}s –{' '}
                        {(activeActionClip.end_ms / 1000).toFixed(1)}s · CLIP{' '}
                        {safeActionClipIdx + 1}/{activeActionRow.clips.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsActionPlaylistPlaying((v) => !v)}
                        className="text-slate-900 dark:text-white hover:underline cursor-pointer"
                      >
                        {isActionPlaylistPlaying ? 'Pause Playlist' : `Watch All ${activeActionRow.label} Actions`}
                      </button>
                    </div>
                  }
                />
              </div>

              <section className="xl:col-span-5 bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">
                      {activeActionRow.label} Action Playlist ({activeActionRow.clips.length})
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-neutral-400">
                      Across {activeActionRow.sets.map((s) => formatSetLabel(s)).join(', ')}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {actionVideoClips.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsActionPlaylistPlaying(false);
                          setFilmPlaylist({
                            title: `${activeActionRow.label} Actions — Film Playlist`,
                            subtitle: `${actionVideoClips.length} YouTube-tagged clips across ${activeActionRow.distinctSetCount} sets`,
                            clips: actionVideoClips,
                            actionLabel: activeActionRow.label,
                          });
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-50 dark:bg-[#10B981]/15 border border-[#059669]/35 dark:border-[#10B981]/35 text-[#059669] dark:text-[#10B981] hover:bg-[#059669] dark:hover:bg-[#10B981] hover:text-white dark:hover:text-[#0E0F12] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Video className="w-3.5 h-3.5" />
                        Watch Film Playlist ({actionVideoClips.length})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (!isActionPlaylistPlaying) {
                          setActionClipIdx(0);
                          setIsActionPlaylistPlaying(true);
                        } else {
                          setIsActionPlaylistPlaying(false);
                        }
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                        isActionPlaylistPlaying
                          ? 'bg-[#DC2626] dark:bg-[#EF4444] text-white'
                          : 'bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B]'
                      }`}
                    >
                      {isActionPlaylistPlaying ? (
                        <>
                          <Square className="w-3 h-3 fill-current" />
                          Stop
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3 fill-current" />
                          Watch All {activeActionRow.label} Actions
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.04]">
                  {activeActionRow.clips.map((entry, idx) => {
                    const p = entry.possession;
                    const bh = getPlayerById(p.ball_handler_id);
                    const isActive = idx === safeActionClipIdx;
                    return (
                      <button
                        key={`${p.id}-${entry.start_ms}`}
                        type="button"
                        onClick={() => {
                          setIsActionPlaylistPlaying(false);
                          setActionClipIdx(idx);
                        }}
                        className={`w-full text-left px-4 py-3 flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#C59B27]/12 dark:bg-[#D4AF37]/14 text-slate-900 dark:text-white'
                            : 'hover:bg-slate-50 dark:hover:bg-white/[0.03] text-slate-700 dark:text-neutral-300'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-[#9A7214] dark:text-[#F3D06B]">{p.id}</span>
                            <span className="font-medium text-slate-900 dark:text-white truncate">
                              {formatSetLabel(p.detected_set)}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-neutral-400">
                              / {formatCoverageLabel(p.defensive_coverage)}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5 font-mono">
                            Window {(entry.start_ms / 1000).toFixed(1)}s–{(entry.end_ms / 1000).toFixed(1)}s · #{bh?.number} {bh?.name}
                          </div>
                        </div>
                        <span
                          className={`font-mono text-xs font-semibold shrink-0 ${
                            p.points > 0
                              ? p.offense_team === 'OUR'
                                ? 'text-[#059669] dark:text-[#10B981]'
                                : 'text-[#DC2626] dark:text-[#EF4444]'
                              : 'text-slate-500 dark:text-neutral-400'
                          }`}
                        >
                          {p.points > 0 ? `+${p.points} pts` : formatOutcomeLabel(p.outcome)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          )}
        </div>
      ) : (
        /* Sub-View 3: Read & React Scouting Hub */
        <div className="space-y-5">
          {/* Opponent Player Selector */}
          <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-display font-bold text-slate-900 dark:text-white">
                  Read &amp; React Opponent Profile
                </h2>
                <p className="text-xs text-slate-600 dark:text-neutral-400 mt-0.5">
                  Select an opponent ball-handler to inspect coverage reactions, drive direction splits, and turnover pressure.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {ROSTER_OPP.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => setScoutPlayerId(pl.id)}
                      className={chipClass(scoutPlayerId === pl.id)}
                    >
                      #{pl.number} {pl.name.split(' ')[1] ?? pl.name}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    exportReadReactScoutPdf({
                      teamAccount,
                      player: scoutPlayer,
                      profile: readReactProfile,
                      oppSetBreakdown,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 dark:bg-[#0E0F12] border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  Export PDF
                </button>
              </div>
            </div>

            {/* Selected Player Summary KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-200 dark:border-white/[0.06]">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-neutral-400">Selected Player</div>
                <div className="mt-0.5 text-sm font-display font-bold text-slate-900 dark:text-white">
                  #{scoutPlayer?.number} {scoutPlayer?.name}
                </div>
                <div className="text-[11px] text-[#9A7214] dark:text-[#F3D06B] font-medium">{scoutPlayer?.scoutingTag}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-neutral-400">Tracked Possessions</div>
                <div className="mt-0.5 text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                  {readReactProfile.totalPossessions}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-neutral-400">Overall Efficiency</div>
                <div
                  className={`mt-0.5 text-xl font-mono font-bold tabular-nums ${
                    readReactProfile.overallPPP <= 0.85
                      ? 'text-[#059669] dark:text-[#10B981]'
                      : readReactProfile.overallPPP >= 1.15
                      ? 'text-[#DC2626] dark:text-[#EF4444]'
                      : 'text-[#9A7214] dark:text-[#F3D06B]'
                  }`}
                >
                  {readReactProfile.overallPPP.toFixed(2)} PPP
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-neutral-400">Drive Direction Tendency</div>
                <div className="mt-1.5 flex h-2 rounded-full overflow-hidden bg-slate-200 dark:bg-[#0E0F12]">
                  <div
                    style={{ width: `${readReactProfile.driveLeftPct}%` }}
                    className="bg-[#059669] dark:bg-[#10B981]"
                    title={`Left ${readReactProfile.driveLeftPct.toFixed(0)}%`}
                  />
                  <div
                    style={{ width: `${readReactProfile.driveMiddlePct}%` }}
                    className="bg-[#C59B27] dark:bg-[#F3D06B]"
                    title={`Middle ${readReactProfile.driveMiddlePct.toFixed(0)}%`}
                  />
                  <div
                    style={{ width: `${readReactProfile.driveRightPct}%` }}
                    className="bg-[#DC2626] dark:bg-[#EF4444]"
                    title={`Right ${readReactProfile.driveRightPct.toFixed(0)}%`}
                  />
                </div>
                <div className="mt-1 flex justify-between text-[10px] font-mono tabular-nums text-slate-600 dark:text-neutral-400">
                  <span>L {readReactProfile.driveLeftPct.toFixed(0)}%</span>
                  <span>M {readReactProfile.driveMiddlePct.toFixed(0)}%</span>
                  <span>R {readReactProfile.driveRightPct.toFixed(0)}%</span>
                </div>
              </div>
            </div>
          </section>

          {/* Two-Column Breakdown: Coverage Reactions Table + Set Frequency vs PPP Bar Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
            {/* Reaction Breakdown vs Coverage */}
            <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl overflow-hidden flex flex-col">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-white/[0.06]">
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  Reaction vs. Defensive Coverage
                </h3>
                <p className="text-xs text-slate-600 dark:text-neutral-400 mt-0.5">
                  PPP, Drive Left vs. Right %, and Turnover % for #{scoutPlayer?.number} {scoutPlayer?.name}
                </p>
              </div>

              {readReactProfile.coverageRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-neutral-400">
                  No ball-handler possessions logged for this player yet. Select #7 or #8 for full PnR &amp; drive splits.
                </div>
              ) : (
                <div className="overflow-x-auto flex-1">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-white/[0.06] text-slate-600 dark:text-neutral-400 font-medium bg-slate-50/70 dark:bg-transparent">
                        <th className="py-2.5 pl-5 pr-2">Coverage</th>
                        <th className="py-2.5 px-2 text-right">Poss</th>
                        <th className="py-2.5 px-2 text-right">PPP</th>
                        <th className="py-2.5 px-2 text-right">Left %</th>
                        <th className="py-2.5 px-2 text-right">Right %</th>
                        <th className="py-2.5 pl-2 pr-5 text-right">TOV %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/[0.04] font-mono tabular-nums">
                      {readReactProfile.coverageRows.map((row) => (
                        <tr key={row.coverage} className="hover:bg-slate-50 dark:hover:bg-white/[0.03]">
                          <td className="py-3 pl-5 pr-2 font-sans font-semibold text-slate-900 dark:text-white">
                            {formatCoverageLabel(row.coverage)}
                          </td>
                          <td className="py-3 px-2 text-right text-slate-600 dark:text-neutral-400">{row.count}</td>
                          <td
                            className={`py-3 px-2 text-right font-bold ${
                              row.pppAllowed <= 0.8
                                ? 'text-[#059669] dark:text-[#10B981]'
                                : row.pppAllowed >= 1.2
                                ? 'text-[#DC2626] dark:text-[#EF4444]'
                                : 'text-[#9A7214] dark:text-[#F3D06B]'
                            }`}
                          >
                            {row.pppAllowed.toFixed(2)}
                          </td>
                          <td className="py-3 px-2 text-right text-[#059669] dark:text-[#10B981]">
                            {row.driveLeftPct.toFixed(0)}%
                          </td>
                          <td className="py-3 px-2 text-right text-[#DC2626] dark:text-[#EF4444]">
                            {row.driveRightPct.toFixed(0)}%
                          </td>
                          <td className="py-3 pl-2 pr-5 text-right text-[#9A7214] dark:text-[#F3D06B]">
                            {row.tovRate.toFixed(0)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Recharts Bar Chart: Opponent Set Frequency % vs PPP */}
            <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-5 flex flex-col">
              <div className="mb-4">
                <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                  Opponent Set Frequency vs. PPP
                </h3>
                <p className="text-xs text-slate-600 dark:text-neutral-400 mt-0.5">
                  Spot which sets opponent runs most often (Gold %) vs. which punish us hardest (Crimson PPP)
                </p>
              </div>

              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={isLight ? '#E2E8F0' : 'rgba(255,255,255,0.06)'}
                    />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: isLight ? '#475569' : '#9CA3AF', fontSize: 11 }}
                      axisLine={{ stroke: isLight ? '#CBD5E1' : 'rgba(255,255,255,0.1)' }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="left"
                      tick={{ fill: isLight ? '#9A7214' : '#D4AF37', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      unit="%"
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      domain={[0, 2]}
                      tick={{ fill: isLight ? '#DC2626' : '#EF4444', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: isLight ? '#FFFFFF' : '#0E0F12',
                        border: isLight
                          ? '1px solid #E2E8F0'
                          : '1px solid rgba(212,175,55,0.35)',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: isLight ? '#0F172A' : '#FFFFFF',
                        boxShadow: isLight ? '0 8px 24px rgba(15,23,42,0.08)' : 'none',
                      }}
                      labelStyle={{
                        color: isLight ? '#0F172A' : '#FFFFFF',
                        fontWeight: 600,
                      }}
                    />
                    <Legend
                      wrapperStyle={{
                        fontSize: '11px',
                        color: isLight ? '#475569' : '#D1D5DB',
                      }}
                    />
                    <Bar
                      yAxisId="left"
                      dataKey="frequency"
                      name="Set Frequency (%)"
                      fill={isLight ? '#C59B27' : '#D4AF37'}
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      yAxisId="right"
                      dataKey="ppp"
                      name="Efficiency (PPP)"
                      fill={isLight ? '#DC2626' : '#EF4444'}
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>
        </div>
      )}

      <FilmPlaylistModal
        isOpen={Boolean(filmPlaylist)}
        onClose={() => setFilmPlaylist(null)}
        title={filmPlaylist?.title ?? 'Film Playlist'}
        subtitle={filmPlaylist?.subtitle}
        clips={filmPlaylist?.clips ?? []}
        teamAccount={teamAccount}
        actionLabel={filmPlaylist?.actionLabel}
      />
    </div>
  );
};
