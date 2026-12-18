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
} from '../types/aureon';
import {
  computeReadReactProfile,
  computeSetBreakdown,
  formatCoverageLabel,
  formatGameClock,
  formatOutcomeLabel,
  formatSetLabel,
  getPlayerById,
} from '../utils/analytics';
import { FibaCourtSimulator } from './FibaCourtSimulator';

interface ScoutingClipsViewProps {
  possessions: Possession[];
  teamAccount: TeamAccount;
  selectedPossessionId: string;
  onSelectPossession: (id: string) => void;
  initialPlayerFilter: string | 'ALL';
  onClearInitialPlayer: () => void;
  clipNotes: Record<string, ClipNote>;
  onToggleBookmark: (id: string) => void;
  onSaveNote: (id: string, note: string) => void;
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
  clipNotes,
  onToggleBookmark,
}) => {
  const [subView, setSubView] = useState<'library' | 'hub'>('library');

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

  // Read & React Hub state (default opponent #8 Marko Petrovic)
  const [scoutPlayerId, setScoutPlayerId] = useState<string>('opp-8');

  // Support external jump from Live Game
  useEffect(() => {
    if (initialPlayerFilter !== 'ALL') {
      setSelectedPlayers([initialPlayerFilter]);
      if (initialPlayerFilter.startsWith('opp-')) setScoutPlayerId(initialPlayerFilter);
      onClearInitialPlayer();
    }
  }, [initialPlayerFilter, onClearInitialPlayer]);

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
    setPlaylistIndex((prev) => {
      const next = prev + 1;
      if (next >= filteredClips.length) {
        setIsPlaylistPlaying(false);
        return 0;
      }
      onSelectPossession(filteredClips[next].id);
      return next;
    });
  }, [filteredClips, onSelectPossession]);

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
        ? 'bg-[#D4AF37] border-[#F3D06B] text-[#0E0F12] font-semibold'
        : 'bg-[#0E0F12] border-white/[0.08] text-neutral-300 hover:border-white/25 hover:text-white'
    }`;

  return (
    <div className="space-y-5">
      {/* Header + 2 Sub-View Segmented Switch */}
      <section className="bg-[#18191D] border border-white/[0.07] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-display font-bold text-white">
            {teamAccount.code} — Scouting &amp; Clips
          </h1>
          <p className="text-xs text-neutral-400 mt-1">
            Query {teamAccount.name} film Synergy-style with auto-playing playlists or study Read &amp; React opponent tendencies.
          </p>
        </div>

        <div className="inline-flex items-center p-1 rounded-lg bg-[#0E0F12] border border-white/[0.08]">
          <button
            type="button"
            onClick={() => setSubView('library')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subView === 'library'
                ? 'bg-[#D4AF37] text-[#0E0F12]'
                : 'text-neutral-400 hover:text-white'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            Instant Clip Library
          </button>
          <button
            type="button"
            onClick={() => {
              setIsPlaylistPlaying(false);
              setSubView('hub');
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subView === 'hub'
                ? 'bg-[#D4AF37] text-[#0E0F12]'
                : 'text-neutral-400 hover:text-white'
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
          <section className="bg-[#18191D] border border-white/[0.07] rounded-xl p-5 space-y-4">
            {/* Quick-Query Search + 1-Click Presets */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-3.5 h-3.5 text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setIsPlaylistPlaying(false);
                    setSearchQuery(e.target.value);
                  }}
                  placeholder="Quick search player, set, coverage, outcome..."
                  className="w-full bg-[#0E0F12] border border-white/[0.1] rounded-lg pl-9 pr-3 py-2 text-xs text-white placeholder:text-neutral-500 focus:outline-none focus:border-[#D4AF37]"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => applyPreset('opp7-right')}
                  className="px-3 py-1.5 rounded-full text-[11px] font-medium bg-[#0E0F12] border border-[#D4AF37]/40 text-[#F3D06B] hover:bg-[#D4AF37]/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  #7 Scoring Going Right
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('opp8-hedge')}
                  className="px-3 py-1.5 rounded-full text-[11px] font-medium bg-[#0E0F12] border border-[#D4AF37]/40 text-[#F3D06B] hover:bg-[#D4AF37]/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  All Hard Hedges on #8
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset('opp-best')}
                  className="px-3 py-1.5 rounded-full text-[11px] font-medium bg-[#0E0F12] border border-[#D4AF37]/40 text-[#F3D06B] hover:bg-[#D4AF37]/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Opponent Best Scoring Set
                </button>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-neutral-400 hover:text-white cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Clear
                </button>
              </div>
            </div>

            {/* Multi-Select Filter Chip Rows */}
            <div className="space-y-2.5 pt-3 border-t border-white/[0.06] text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-neutral-500 w-20 shrink-0">Player</span>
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
                <span className="text-neutral-500 w-20 shrink-0">Direction</span>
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
                <span className="text-neutral-500 ml-4 mr-1 shrink-0">Outcome</span>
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
                <span className="text-neutral-500 w-20 shrink-0">Set</span>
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
                <span className="text-neutral-500 w-20 shrink-0">Coverage</span>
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
                canvasHeaderSlot={
                  isPlaylistPlaying ? (
                    <div className="bg-[#D4AF37]/15 border-b border-[#D4AF37]/30 px-4 py-1.5 flex items-center justify-between text-xs font-mono text-[#F3D06B]">
                      <span>
                        AUTO-PLAYING PLAYLIST · CLIP {safePlaylistIdx + 1} OF {filteredClips.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsPlaylistPlaying(false)}
                        className="text-white hover:underline cursor-pointer"
                      >
                        Stop
                      </button>
                    </div>
                  ) : undefined
                }
              />
            </div>

            <section className="xl:col-span-5 bg-[#18191D] border border-white/[0.07] rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-white">
                  Matching Clips ({filteredClips.length})
                </div>
                <button
                  type="button"
                  onClick={togglePlayPlaylist}
                  disabled={filteredClips.length === 0}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer ${
                    isPlaylistPlaying
                      ? 'bg-[#EF4444] text-white hover:bg-[#dc2626]'
                      : 'bg-[#D4AF37] text-[#0E0F12] hover:bg-[#F3D06B]'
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

              {filteredClips.length === 0 ? (
                <div className="p-8 text-center text-xs text-neutral-400 space-y-2">
                  <div>No possessions match these filter chips.</div>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="text-[#F3D06B] font-semibold hover:underline cursor-pointer"
                  >
                    Clear All Chips
                  </button>
                </div>
              ) : (
                <div className="max-h-[420px] overflow-y-auto overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead className="sticky top-0 bg-[#18191D] z-10">
                      <tr className="border-b border-white/[0.06] text-neutral-400 font-medium">
                        <th className="py-2 pl-4 pr-2">Clock</th>
                        <th className="py-2 px-2">Set</th>
                        <th className="py-2 px-2">Coverage</th>
                        <th className="py-2 px-2">Handler</th>
                        <th className="py-2 px-2">Dir</th>
                        <th className="py-2 px-2">Outcome</th>
                        <th className="py-2 pl-2 pr-4 text-right">Pts</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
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
                                ? 'bg-[#D4AF37]/14 text-white'
                                : 'hover:bg-white/[0.03] text-neutral-300'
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
                                className="mr-1.5 inline-flex align-middle text-neutral-500 hover:text-[#F3D06B] cursor-pointer"
                              >
                                {isSaved ? (
                                  <BookmarkCheck className="w-3 h-3 text-[#F3D06B]" />
                                ) : (
                                  <Bookmark className="w-3 h-3" />
                                )}
                              </button>
                              Q{p.period} {formatGameClock(p.game_clock_ms)}
                            </td>
                            <td className="py-2.5 px-2 font-medium text-white whitespace-nowrap">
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
                                      ? 'text-[#10B981]'
                                      : 'text-[#EF4444]'
                                    : 'text-neutral-400'
                                }
                              >
                                {formatOutcomeLabel(p.outcome)}
                              </span>
                            </td>
                            <td className="py-2.5 pl-2 pr-4 text-right font-mono tabular-nums font-semibold text-white">
                              {p.points}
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
      ) : (
        /* Sub-View 2: Read & React Scouting Hub */
        <div className="space-y-5">
          {/* Opponent Player Selector */}
          <section className="bg-[#18191D] border border-white/[0.07] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-display font-bold text-white">
                  Read &amp; React Opponent Profile
                </h2>
                <p className="text-xs text-neutral-400 mt-0.5">
                  Select an opponent ball-handler to inspect coverage reactions, drive direction splits, and turnover pressure.
                </p>
              </div>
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
            </div>

            {/* Selected Player Summary KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-white/[0.06]">
              <div>
                <div className="text-[11px] text-neutral-400">Selected Player</div>
                <div className="mt-0.5 text-sm font-display font-bold text-white">
                  #{scoutPlayer?.number} {scoutPlayer?.name}
                </div>
                <div className="text-[11px] text-[#F3D06B]">{scoutPlayer?.scoutingTag}</div>
              </div>
              <div>
                <div className="text-[11px] text-neutral-400">Tracked Possessions</div>
                <div className="mt-0.5 text-xl font-mono font-bold tabular-nums text-white">
                  {readReactProfile.totalPossessions}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-neutral-400">Overall Efficiency</div>
                <div
                  className={`mt-0.5 text-xl font-mono font-bold tabular-nums ${
                    readReactProfile.overallPPP <= 0.85
                      ? 'text-[#10B981]'
                      : readReactProfile.overallPPP >= 1.15
                      ? 'text-[#EF4444]'
                      : 'text-[#F3D06B]'
                  }`}
                >
                  {readReactProfile.overallPPP.toFixed(2)} PPP
                </div>
              </div>
              <div>
                <div className="text-[11px] text-neutral-400">Drive Direction Tendency</div>
                <div className="mt-1.5 flex h-2 rounded-full overflow-hidden bg-[#0E0F12]">
                  <div
                    style={{ width: `${readReactProfile.driveLeftPct}%` }}
                    className="bg-[#10B981]"
                    title={`Left ${readReactProfile.driveLeftPct.toFixed(0)}%`}
                  />
                  <div
                    style={{ width: `${readReactProfile.driveMiddlePct}%` }}
                    className="bg-[#F3D06B]"
                    title={`Middle ${readReactProfile.driveMiddlePct.toFixed(0)}%`}
                  />
                  <div
                    style={{ width: `${readReactProfile.driveRightPct}%` }}
                    className="bg-[#EF4444]"
                    title={`Right ${readReactProfile.driveRightPct.toFixed(0)}%`}
                  />
                </div>
                <div className="mt-1 flex justify-between text-[10px] font-mono tabular-nums text-neutral-400">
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
            <section className="bg-[#18191D] border border-white/[0.07] rounded-xl overflow-hidden flex flex-col">
              <div className="px-5 py-3.5 border-b border-white/[0.06]">
                <h3 className="text-sm font-display font-bold text-white">
                  Reaction vs. Defensive Coverage
                </h3>
                <p className="text-xs text-neutral-400 mt-0.5">
                  PPP, Drive Left vs. Right %, and Turnover % for #{scoutPlayer?.number} {scoutPlayer?.name}
                </p>
              </div>

              {readReactProfile.coverageRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-neutral-400">
                  No ball-handler possessions logged for this player yet. Select #7 or #8 for full PnR &amp; drive splits.
                </div>
              ) : (
                <div className="overflow-x-auto flex-1">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-white/[0.06] text-neutral-400 font-medium">
                        <th className="py-2.5 pl-5 pr-2">Coverage</th>
                        <th className="py-2.5 px-2 text-right">Poss</th>
                        <th className="py-2.5 px-2 text-right">PPP</th>
                        <th className="py-2.5 px-2 text-right">Left %</th>
                        <th className="py-2.5 px-2 text-right">Right %</th>
                        <th className="py-2.5 pl-2 pr-5 text-right">TOV %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04] font-mono tabular-nums">
                      {readReactProfile.coverageRows.map((row) => (
                        <tr key={row.coverage} className="hover:bg-white/[0.03]">
                          <td className="py-3 pl-5 pr-2 font-sans font-semibold text-white">
                            {formatCoverageLabel(row.coverage)}
                          </td>
                          <td className="py-3 px-2 text-right text-neutral-400">{row.count}</td>
                          <td
                            className={`py-3 px-2 text-right font-bold ${
                              row.pppAllowed <= 0.8
                                ? 'text-[#10B981]'
                                : row.pppAllowed >= 1.2
                                ? 'text-[#EF4444]'
                                : 'text-[#F3D06B]'
                            }`}
                          >
                            {row.pppAllowed.toFixed(2)}
                          </td>
                          <td className="py-3 px-2 text-right text-[#10B981]">
                            {row.driveLeftPct.toFixed(0)}%
                          </td>
                          <td className="py-3 px-2 text-right text-[#EF4444]">
                            {row.driveRightPct.toFixed(0)}%
                          </td>
                          <td className="py-3 pl-2 pr-5 text-right text-[#F3D06B]">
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
            <section className="bg-[#18191D] border border-white/[0.07] rounded-xl p-5 flex flex-col">
              <div className="mb-4">
                <h3 className="text-sm font-display font-bold text-white">
                  Opponent Set Frequency vs. PPP
                </h3>
                <p className="text-xs text-neutral-400 mt-0.5">
                  Spot which sets opponent runs most often (Gold %) vs. which punish us hardest (Crimson PPP)
                </p>
              </div>

              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    margin={{ top: 8, right: 12, left: -12, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: '#9CA3AF', fontSize: 11 }}
                      axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="left"
                      tick={{ fill: '#D4AF37', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      unit="%"
                    />
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      domain={[0, 2]}
                      tick={{ fill: '#EF4444', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0E0F12',
                        border: '1px solid rgba(212,175,55,0.35)',
                        borderRadius: '8px',
                        fontSize: '12px',
                        color: '#FFFFFF',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', color: '#D1D5DB' }} />
                    <Bar
                      yAxisId="left"
                      dataKey="frequency"
                      name="Set Frequency (%)"
                      fill="#D4AF37"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      yAxisId="right"
                      dataKey="ppp"
                      name="Efficiency (PPP)"
                      fill="#EF4444"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
};
