import React, { useMemo, useState } from 'react';
import {
  Users,
  UserCog,
  Plus,
  Pencil,
  Trash2,
  Film,
  SlidersHorizontal,
  X,
  Check,
  Shield,
  FileDown,
  Smartphone,
  Link2,
} from 'lucide-react';
import {
  BasePositionArchetype,
  DefensiveCoverage,
  HeadCoachProfile,
  OpponentTeamProfile,
  PositionBenchmarkThresholds,
  PositionDefinition,
  Possession,
  TeamAccount,
  TeamPlayerProfile,
} from '../types/aureon';
import {
  BASE_ARCHETYPES,
  DEFAULT_POSITION_BENCHMARKS,
  DEFAULT_POSITIONS,
  evaluatePlayerBenchmarks,
  formatPlayerPosition,
  getPrimaryPosition,
} from '../utils/benchmarks';
import { computeActionExplorer } from '../utils/analytics';
import { exportGamePlanPacketPdf } from '../utils/pdfExport';
import { buildPlayerPortalUrl } from '../utils/portal';
import { PlayerProfileModal } from './PlayerProfileModal';
import { HeadCoachProfiler } from './HeadCoachProfiler';

interface TeamsCoachingViewProps {
  teamAccount: TeamAccount;
  possessions: Possession[];
  players: TeamPlayerProfile[];
  opponents: OpponentTeamProfile[];
  positions: PositionDefinition[];
  onUpdatePositions: (next: PositionDefinition[]) => void;
  onSavePlayer: (player: TeamPlayerProfile) => void;
  onDeletePlayer: (playerId: string) => void;
  onCreateOpponent: (opp: {
    name: string;
    code: string;
    city: string;
    primaryColor: string;
    coachName: string;
  }) => OpponentTeamProfile;
  onDeleteOpponent: (opponentId: string) => void;
  onUpdateOpponentCoach: (opponentId: string, coach: HeadCoachProfile) => void;
  onViewPlayerClips: (player: TeamPlayerProfile) => void;
  onJumpToSetClips: (setFilter: string, coverageFilter?: DefensiveCoverage) => void;
  onPreviewPlayerPortal?: (player: TeamPlayerProfile) => void;
}

const OPP_COLORS = ['#6366F1', '#0EA5E9', '#EC4899', '#F59E0B', '#10B981', '#8B5CF6'];

const BADGE_STYLE = {
  emerald:
    'bg-emerald-50 dark:bg-[#10B981]/15 text-[#059669] dark:text-[#10B981] border-[#059669]/35 dark:border-[#10B981]/35',
  gold: 'bg-amber-50 dark:bg-[#D4AF37]/15 text-[#9A7214] dark:text-[#F3D06B] border-[#B48A1E]/40 dark:border-[#D4AF37]/40',
  red: 'bg-red-50 dark:bg-[#EF4444]/15 text-[#DC2626] dark:text-[#EF4444] border-[#DC2626]/35 dark:border-[#EF4444]/40',
};

export const TeamsCoachingView: React.FC<TeamsCoachingViewProps> = ({
  teamAccount,
  possessions,
  players,
  opponents,
  positions,
  onUpdatePositions,
  onSavePlayer,
  onDeletePlayer,
  onCreateOpponent,
  onDeleteOpponent,
  onUpdateOpponentCoach,
  onViewPlayerClips,
  onJumpToSetClips,
  onPreviewPlayerPortal,
}) => {
  const [subView, setSubView] = useState<'roster' | 'coach'>('roster');
  const [selectedSquadId, setSelectedSquadId] = useState<string>(opponents[0]?.id ?? 'CLIENT');
  const [selectedCoachOppId, setSelectedCoachOppId] = useState<string>(opponents[0]?.id ?? '');
  const [posFilter, setPosFilter] = useState<string>('ALL');
  const [showPositionManager, setShowPositionManager] = useState<boolean>(false);
  const [copiedPortalPlayerId, setCopiedPortalPlayerId] = useState<string | null>(null);

  // New / Edit Custom Position form state
  const [newPosName, setNewPosName] = useState<string>('');
  const [newPosCode, setNewPosCode] = useState<string>('');
  const [newPosBase, setNewPosBase] = useState<BasePositionArchetype>('SG');
  const [editingPosId, setEditingPosId] = useState<string | null>(null);

  // Player modal state
  const [playerModalOpen, setPlayerModalOpen] = useState<boolean>(false);
  const [editingPlayer, setEditingPlayer] = useState<TeamPlayerProfile | null>(null);

  // Add opponent modal state
  const [oppModalOpen, setOppModalOpen] = useState<boolean>(false);
  const [oppName, setOppName] = useState<string>('');
  const [oppCode, setOppCode] = useState<string>('');
  const [oppCity, setOppCity] = useState<string>('');
  const [oppCoachName, setOppCoachName] = useState<string>('');
  const [oppColor, setOppColor] = useState<string>(OPP_COLORS[0]);

  const effectiveSquadId = useMemo(() => {
    if (selectedSquadId === 'CLIENT') return 'CLIENT';
    if (opponents.some((o) => o.id === selectedSquadId)) return selectedSquadId;
    return 'CLIENT';
  }, [selectedSquadId, opponents]);

  const activeOpponentForRoster = useMemo(
    () => opponents.find((o) => o.id === effectiveSquadId) ?? null,
    [opponents, effectiveSquadId]
  );

  const activeCoachOpponent = useMemo(
    () => opponents.find((o) => o.id === selectedCoachOppId) ?? opponents[0] ?? null,
    [opponents, selectedCoachOppId]
  );

  // Opponent used for the 1-click Game Plan Packet PDF
  const packetOpponent = activeOpponentForRoster ?? activeCoachOpponent ?? opponents[0] ?? null;

  const squadColor =
    effectiveSquadId === 'CLIENT'
      ? teamAccount.primaryColor
      : activeOpponentForRoster?.primaryColor ?? '#6366F1';
  const squadName =
    effectiveSquadId === 'CLIENT'
      ? teamAccount.name
      : activeOpponentForRoster?.name ?? 'Opponent';

  const squadPlayers = useMemo(() => {
    return players
      .filter((p) => p.squadId === effectiveSquadId)
      .filter((p) => {
        if (posFilter === 'ALL') return true;
        return getPrimaryPosition(p) === posFilter || p.secondaryPosition === posFilter;
      })
      .sort((a, b) => a.number - b.number);
  }, [players, effectiveSquadId, posFilter]);

  const totalSquadCount = useMemo(
    () => players.filter((p) => p.squadId === effectiveSquadId).length,
    [players, effectiveSquadId]
  );

  const topOpponentActions = useMemo(
    () => computeActionExplorer(possessions, 'OPP').slice(0, 3),
    [possessions]
  );

  const handleGenerateGamePlanPdf = () => {
    if (!packetOpponent) return;
    const oppPlayers = players.filter((p) => p.squadId === packetOpponent.id);
    exportGamePlanPacketPdf({
      teamAccount,
      opponent: packetOpponent,
      opponentPlayers: oppPlayers,
      positions,
      topOpponentActions,
    });
  };

  const handleCopyPlayerPortalLink = async (player: TeamPlayerProfile) => {
    const url = buildPlayerPortalUrl({ teamId: teamAccount.id, playerId: player.id });
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const el = document.createElement('textarea');
        el.value = url;
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
    } catch {
      // Fallback still gives confirmation if iframe restricts clipboard
    }
    setCopiedPortalPlayerId(player.id);
    window.setTimeout(() => {
      setCopiedPortalPlayerId((cur) => (cur === player.id ? null : cur));
    }, 2200);
  };

  const handleCreateOpponentSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = oppName.trim();
    if (!trimmed) return;
    const code =
      oppCode.trim().toUpperCase().slice(0, 3) ||
      trimmed
        .replace(/[^a-zA-Z]/g, '')
        .slice(0, 3)
        .toUpperCase() ||
      'OPP';
    const created = onCreateOpponent({
      name: trimmed,
      code,
      city: oppCity.trim(),
      primaryColor: oppColor,
      coachName: oppCoachName.trim() || `Coach ${trimmed.split(' ')[0]}`,
    });
    setSelectedSquadId(created.id);
    setSelectedCoachOppId(created.id);
    setOppName('');
    setOppCode('');
    setOppCity('');
    setOppCoachName('');
    setOppModalOpen(false);
  };

  const handleThresholdField = (
    posId: string,
    field: keyof PositionBenchmarkThresholds,
    val: string
  ) => {
    const num = Number(val);
    if (!Number.isFinite(num)) return;
    onUpdatePositions(
      positions.map((pos) =>
        pos.id === posId
          ? {
              ...pos,
              thresholds: {
                ...pos.thresholds,
                [field]: num,
              },
            }
          : pos
      )
    );
  };

  const handleSaveCustomPosition = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newPosName.trim();
    const cleanCode = newPosCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 5);
    if (!cleanName || !cleanCode) return;

    if (editingPosId) {
      onUpdatePositions(
        positions.map((p) =>
          p.id === editingPosId
            ? {
                ...p,
                name: cleanName,
                code: p.isSystem ? p.code : cleanCode,
                baseArchetype: newPosBase,
              }
            : p
        )
      );
      setEditingPosId(null);
    } else {
      // Prevent duplicate code
      if (positions.some((p) => p.code.toUpperCase() === cleanCode)) return;
      const inherited = DEFAULT_POSITION_BENCHMARKS[newPosBase];
      const created: PositionDefinition = {
        id: `pos-custom-${Date.now()}`,
        code: cleanCode,
        name: cleanName,
        baseArchetype: newPosBase,
        isSystem: false,
        thresholds: { ...inherited },
      };
      onUpdatePositions([...positions, created]);
    }

    setNewPosName('');
    setNewPosCode('');
    setNewPosBase('SG');
  };

  const handleDeleteCustomPosition = (pos: PositionDefinition) => {
    if (pos.isSystem) return;
    onUpdatePositions(positions.filter((p) => p.id !== pos.id));
    if (posFilter === pos.code) setPosFilter('ALL');
    if (editingPosId === pos.id) {
      setEditingPosId(null);
      setNewPosName('');
      setNewPosCode('');
    }
  };

  return (
    <div className="space-y-5">
      {/* Header + Game Plan Packet CTA + Sub-View Toggle */}
      <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-display font-bold text-slate-900 dark:text-white">
            {teamAccount.name} — Teams &amp; Coaching
          </h1>
          <p className="text-xs text-slate-600 dark:text-neutral-400 mt-1">
            Dynamic custom positions, position-relative scouting benchmarks, and linked Head Coach
            tendencies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {packetOpponent && (
            <button
              type="button"
              onClick={handleGenerateGamePlanPdf}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
            >
              <FileDown className="w-3.5 h-3.5" />
              Generate Game Plan Packet (PDF)
            </button>
          )}

          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08]">
            <button
              type="button"
              onClick={() => setSubView('roster')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subView === 'roster'
                  ? 'bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12]'
                  : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Dynamic Roster Hub
            </button>
            <button
              type="button"
              onClick={() => setSubView('coach')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subView === 'coach'
                  ? 'bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12]'
                  : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <UserCog className="w-3.5 h-3.5" />
              Head Coach Profiler
            </button>
          </div>
        </div>
      </section>

      {subView === 'roster' ? (
        <div className="space-y-5">
          {/* Squad Selector Bar + Actions */}
          <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] shadow-xs dark:shadow-none rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Team Pills: Client Team + Opponents */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedSquadId('CLIENT')}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                    effectiveSquadId === 'CLIENT'
                      ? 'bg-amber-50 dark:bg-[#D4AF37]/16 border-[#B48A1E] dark:border-[#F3D06B] text-slate-900 dark:text-white'
                      : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:border-slate-400 dark:hover:border-white/25'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full"
                    style={{ backgroundColor: teamAccount.primaryColor }}
                  />
                  {teamAccount.name}
                  <span className="text-[10px] font-mono text-slate-500 dark:text-neutral-400">
                    ({players.filter((p) => p.squadId === 'CLIENT').length})
                  </span>
                </button>

                {opponents.map((opp) => {
                  const active = effectiveSquadId === opp.id;
                  const count = players.filter((p) => p.squadId === opp.id).length;
                  return (
                    <div key={opp.id} className="inline-flex items-center">
                      <button
                        type="button"
                        onClick={() => setSelectedSquadId(opp.id)}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-amber-50 dark:bg-[#D4AF37]/16 border-[#B48A1E] dark:border-[#F3D06B] text-slate-900 dark:text-white'
                            : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:border-slate-400 dark:hover:border-white/25'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full"
                          style={{ backgroundColor: opp.primaryColor }}
                        />
                        {opp.name}
                        <span className="text-[10px] font-mono text-slate-500 dark:text-neutral-400">({count})</span>
                      </button>
                      {active && opponents.length > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteOpponent(opp.id);
                            setSelectedSquadId('CLIENT');
                          }}
                          title={`Delete ${opp.name}`}
                          className="ml-1 p-1.5 rounded-lg bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-neutral-500 hover:text-[#DC2626] dark:hover:text-[#EF4444] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setOppModalOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-50/70 dark:bg-[#0E0F12] border border-dashed border-[#B48A1E]/50 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-amber-100/70 dark:hover:bg-[#D4AF37]/12 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Opponent Team
                </button>
              </div>

              {/* Right Controls */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowPositionManager((v) => !v)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                    showPositionManager
                      ? 'bg-amber-50 dark:bg-[#D4AF37]/15 border-[#B48A1E]/55 dark:border-[#D4AF37]/50 text-[#9A7214] dark:text-[#F3D06B]'
                      : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  Position Manager ({positions.length})
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditingPlayer(null);
                    setPlayerModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Player
                </button>
              </div>
            </div>

            {/* Dynamic Position Filter Chips */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-white/[0.06]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-500 dark:text-neutral-500 font-medium mr-1">Position</span>
                <button
                  type="button"
                  onClick={() => setPosFilter('ALL')}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                    posFilter === 'ALL'
                      ? 'bg-[#C59B27] dark:bg-[#D4AF37] border-[#B48A1E] dark:border-[#F3D06B] text-[#0E0F12] font-semibold'
                      : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:border-slate-400 dark:hover:border-white/25'
                  }`}
                >
                  ALL
                </button>
                {positions.map((pos) => {
                  const active = posFilter === pos.code;
                  return (
                    <button
                      key={pos.id}
                      type="button"
                      title={pos.name}
                      onClick={() => setPosFilter(pos.code)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#C59B27] dark:bg-[#D4AF37] border-[#B48A1E] dark:border-[#F3D06B] text-[#0E0F12] font-semibold'
                          : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:border-slate-400 dark:hover:border-white/25'
                      }`}
                    >
                      {pos.code}
                    </button>
                  );
                })}
              </div>

              <span className="text-[11px] font-mono text-slate-600 dark:text-neutral-400">
                Showing {squadPlayers.length} of {totalSquadCount} players in {squadName}
              </span>
            </div>

            {/* Dynamic Position Manager & Benchmark Engine Drawer */}
            {showPositionManager && (
              <div className="pt-3 border-t border-slate-200 dark:border-white/[0.06] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-display font-bold text-slate-900 dark:text-white">
                      Dynamic Position Manager &amp; Benchmark Weights
                    </h3>
                    <p className="text-[11px] text-slate-600 dark:text-neutral-400">
                      Create custom modern roles (e.g. Combo Guard, Point Forward, Stretch 5) and
                      tune position-relative FT% / 3P% / FG% grading floors.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onUpdatePositions(DEFAULT_POSITIONS);
                      setEditingPosId(null);
                      setPosFilter('ALL');
                    }}
                    className="text-[11px] font-medium text-[#9A7214] dark:text-[#F3D06B] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Reset to Standard 5
                  </button>
                </div>

                {/* Add / Edit Custom Position Form */}
                <form
                  onSubmit={handleSaveCustomPosition}
                  className="bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] rounded-xl p-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end text-xs"
                >
                  <label className="sm:col-span-4 space-y-1">
                    <span className="text-[11px] text-slate-600 dark:text-neutral-400">Custom Position Name</span>
                    <input
                      type="text"
                      required
                      value={newPosName}
                      onChange={(e) => setNewPosName(e.target.value)}
                      placeholder="e.g. Combo Guard, Stretch 5"
                      className="w-full bg-white dark:bg-[#18191D] border border-slate-300 dark:border-white/[0.1] rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                    />
                  </label>

                  <label className="sm:col-span-2 space-y-1">
                    <span className="text-[11px] text-slate-600 dark:text-neutral-400">Short Code</span>
                    <input
                      type="text"
                      required
                      maxLength={5}
                      value={newPosCode}
                      onChange={(e) => setNewPosCode(e.target.value.toUpperCase())}
                      placeholder="CG"
                      className="w-full bg-white dark:bg-[#18191D] border border-slate-300 dark:border-white/[0.1] rounded-lg px-2.5 py-1.5 font-mono uppercase text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                    />
                  </label>

                  <label className="sm:col-span-3 space-y-1">
                    <span className="text-[11px] text-slate-600 dark:text-neutral-400">Inherit Archetype Weights</span>
                    <select
                      value={newPosBase}
                      onChange={(e) => setNewPosBase(e.target.value as BasePositionArchetype)}
                      className="w-full bg-white dark:bg-[#18191D] border border-slate-300 dark:border-white/[0.1] rounded-lg px-2.5 py-1.5 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                    >
                      {BASE_ARCHETYPES.map((arch) => (
                        <option key={arch} value={arch}>
                          Base: {arch}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="sm:col-span-3 flex items-center gap-1.5">
                    <button
                      type="submit"
                      className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {editingPosId ? 'Update Role' : 'Add Position'}
                    </button>
                    {editingPosId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingPosId(null);
                          setNewPosName('');
                          setNewPosCode('');
                        }}
                        className="p-1.5 rounded-lg bg-white dark:bg-[#18191D] border border-slate-300 dark:border-white/[0.1] text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                        aria-label="Cancel position edit"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </form>

                {/* Benchmark Table across All Positions (System + Custom) */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-white/[0.06] text-slate-600 dark:text-neutral-400 font-medium">
                        <th className="py-2 pr-3">Code &amp; Role</th>
                        <th className="py-2 px-2 text-right">FT% Red &lt;</th>
                        <th className="py-2 px-2 text-right">FT% Elite ≥</th>
                        <th className="py-2 px-2 text-right">3P% Red &lt;</th>
                        <th className="py-2 px-2 text-right">3P% Stretch ≥</th>
                        <th className="py-2 px-2 text-right">FG% Red &lt;</th>
                        <th className="py-2 px-2 text-right">FG% Elite ≥</th>
                        <th className="py-2 pl-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/[0.04] font-mono tabular-nums">
                      {positions.map((pos) => {
                        const cfg = pos.thresholds;
                        const inputCls =
                          'w-14 bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded px-1.5 py-1 text-right text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]';
                        return (
                          <tr key={pos.id}>
                            <td className="py-2 pr-3 font-sans whitespace-nowrap">
                              <span className="font-mono font-bold text-[#9A7214] dark:text-[#F3D06B] mr-1.5">
                                {pos.code}
                              </span>
                              <span className="font-semibold text-slate-900 dark:text-white">{pos.name}</span>
                              {!pos.isSystem && (
                                <span className="ml-1.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/[0.06] text-[9px] font-mono text-slate-600 dark:text-neutral-400">
                                  Custom
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-2 text-right">
                              <input
                                type="number"
                                value={cfg.ftRedMax}
                                onChange={(e) =>
                                  handleThresholdField(pos.id, 'ftRedMax', e.target.value)
                                }
                                className={inputCls}
                              />
                            </td>
                            <td className="py-2 px-2 text-right">
                              <input
                                type="number"
                                value={cfg.ftEmeraldMin}
                                onChange={(e) =>
                                  handleThresholdField(pos.id, 'ftEmeraldMin', e.target.value)
                                }
                                className={inputCls}
                              />
                            </td>
                            <td className="py-2 px-2 text-right">
                              <input
                                type="number"
                                value={cfg.threeRedMax}
                                onChange={(e) =>
                                  handleThresholdField(pos.id, 'threeRedMax', e.target.value)
                                }
                                className={inputCls}
                              />
                            </td>
                            <td className="py-2 px-2 text-right">
                              <input
                                type="number"
                                value={cfg.threeEmeraldMin}
                                onChange={(e) =>
                                  handleThresholdField(pos.id, 'threeEmeraldMin', e.target.value)
                                }
                                className={inputCls}
                              />
                            </td>
                            <td className="py-2 px-2 text-right">
                              <input
                                type="number"
                                value={cfg.fgRedMax}
                                onChange={(e) =>
                                  handleThresholdField(pos.id, 'fgRedMax', e.target.value)
                                }
                                className={inputCls}
                              />
                            </td>
                            <td className="py-2 px-2 text-right">
                              <input
                                type="number"
                                value={cfg.fgEmeraldMin}
                                onChange={(e) =>
                                  handleThresholdField(pos.id, 'fgEmeraldMin', e.target.value)
                                }
                                className={inputCls}
                              />
                            </td>
                            <td className="py-2 pl-2 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPosId(pos.id);
                                    setNewPosName(pos.name);
                                    setNewPosCode(pos.code);
                                    setNewPosBase(pos.baseArchetype);
                                  }}
                                  title={`Edit ${pos.name}`}
                                  className="p-1 rounded text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                {!pos.isSystem && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteCustomPosition(pos)}
                                    title={`Delete ${pos.name}`}
                                    className="p-1 rounded text-slate-500 dark:text-neutral-400 hover:text-[#DC2626] dark:hover:text-[#EF4444] cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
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
              </div>
            )}
          </section>

          {/* Clean Scouting Card Grid */}
          {squadPlayers.length === 0 ? (
            <div className="bg-white dark:bg-[#18191D] border border-dashed border-slate-300 dark:border-white/[0.12] rounded-xl p-10 text-center space-y-2">
              <Shield className="w-7 h-7 text-slate-400 dark:text-neutral-500 mx-auto" />
              <div className="text-sm font-display font-semibold text-slate-900 dark:text-white">No players found</div>
              <p className="text-xs text-slate-600 dark:text-neutral-400">
                Add a player to {squadName} or clear the position filter.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {squadPlayers.map((player) => {
                const badges = evaluatePlayerBenchmarks(player, positions);
                const ftBadge = badges.find((b) => b.metric === 'FT%');
                const tpBadge = badges.find((b) => b.metric === '3P%');
                const fgBadge = badges.find((b) => b.metric === 'FG%');

                return (
                  <article
                    key={player.id}
                    className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.08] hover:border-[#B48A1E]/55 dark:hover:border-[#D4AF37]/40 shadow-xs dark:shadow-none rounded-xl p-4 flex flex-col justify-between gap-4 transition-colors"
                  >
                    <div className="space-y-3.5">
                      {/* Player Header: Portrait Avatar + Identity */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-13 h-13 rounded-full overflow-hidden flex items-center justify-center shrink-0 border-2 bg-slate-100 dark:bg-[#0E0F12]"
                            style={{ borderColor: squadColor }}
                          >
                            {player.photoDataUrl ? (
                              <img
                                src={player.photoDataUrl}
                                alt={player.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="font-mono font-bold text-base text-slate-800 dark:text-white">
                                #{player.number}
                              </span>
                            )}
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono text-xs font-bold text-[#9A7214] dark:text-[#F3D06B]">
                                #{player.number}
                              </span>
                              <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white truncate">
                                {player.name}
                              </h3>
                            </div>
                            <div className="text-[11px] font-mono text-slate-600 dark:text-neutral-400 mt-0.5">
                              <span className="text-slate-900 dark:text-neutral-200 font-semibold">
                                {formatPlayerPosition(player)}
                              </span>{' '}
                              · {player.heightCm}cm · {player.dominantHand}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPlayer(player);
                              setPlayerModalOpen(true);
                            }}
                            title="Edit player"
                            className="p-1.5 rounded-md text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.05] cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeletePlayer(player.id)}
                            title="Delete player"
                            className="p-1.5 rounded-md text-slate-500 dark:text-neutral-400 hover:text-[#DC2626] dark:hover:text-[#EF4444] hover:bg-slate-100 dark:hover:bg-white/[0.05] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Core Stat Strip */}
                      <div className="grid grid-cols-6 gap-1.5 bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.06] rounded-lg px-2 py-2 text-center font-mono tabular-nums">
                        <div>
                          <div className="text-[9px] text-slate-500 dark:text-neutral-500">PPG</div>
                          <div className="text-xs font-bold text-slate-900 dark:text-white">
                            {player.stats.ppg.toFixed(1)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-slate-500 dark:text-neutral-500">FG%</div>
                          <div
                            className={`text-xs font-bold ${
                              fgBadge?.grade === 'emerald'
                                ? 'text-[#059669] dark:text-[#10B981]'
                                : fgBadge?.grade === 'red'
                                ? 'text-[#DC2626] dark:text-[#EF4444]'
                                : 'text-[#9A7214] dark:text-[#F3D06B]'
                            }`}
                          >
                            {player.stats.fgPct.toFixed(0)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-slate-500 dark:text-neutral-500">3P%</div>
                          <div
                            className={`text-xs font-bold ${
                              tpBadge?.grade === 'emerald'
                                ? 'text-[#059669] dark:text-[#10B981]'
                                : tpBadge?.grade === 'red'
                                ? 'text-[#DC2626] dark:text-[#EF4444]'
                                : 'text-[#9A7214] dark:text-[#F3D06B]'
                            }`}
                          >
                            {player.stats.threePct.toFixed(0)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-slate-500 dark:text-neutral-500">FT%</div>
                          <div
                            className={`text-xs font-bold ${
                              ftBadge?.grade === 'emerald'
                                ? 'text-[#059669] dark:text-[#10B981]'
                                : ftBadge?.grade === 'red'
                                ? 'text-[#DC2626] dark:text-[#EF4444]'
                                : 'text-[#9A7214] dark:text-[#F3D06B]'
                            }`}
                          >
                            {player.stats.ftPct.toFixed(0)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-slate-500 dark:text-neutral-500">AST</div>
                          <div className="text-xs font-bold text-slate-900 dark:text-white">
                            {player.stats.ast.toFixed(1)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[9px] text-slate-500 dark:text-neutral-500">TOV</div>
                          <div className="text-xs font-bold text-slate-700 dark:text-neutral-300">
                            {player.stats.tov.toFixed(1)}
                          </div>
                        </div>
                      </div>

                      {/* Position-Adjusted Alert Badges */}
                      <div className="flex flex-wrap gap-1.5">
                        {badges.map((b) => (
                          <span
                            key={b.id}
                            title={b.detail}
                            className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${BADGE_STYLE[b.grade]}`}
                          >
                            {b.metric} {b.valueDisplay} · {b.label}
                          </span>
                        ))}
                      </div>

                      {/* Tactical Tags */}
                      {player.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {player.tags.map((tag) => (
                            <span
                              key={tag}
                              className="px-2 py-0.5 rounded bg-slate-100 dark:bg-white/[0.05] text-[10px] font-medium text-slate-700 dark:text-neutral-300"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {player.scoutingNote && (
                        <p className="text-[11px] text-slate-600 dark:text-neutral-400 leading-snug line-clamp-2">
                          {player.scoutingNote}
                        </p>
                      )}
                    </div>

                    <div className="pt-2.5 border-t border-slate-200 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2">
                      {player.squadId !== 'CLIENT' ? (
                        <div className="flex items-center gap-1.5">
                          {onPreviewPlayerPortal && (
                            <button
                              type="button"
                              onClick={() => onPreviewPlayerPortal(player)}
                              title="Preview Mobile Player Portal"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/50 hover:text-[#9A7214] dark:hover:text-[#F3D06B] transition-colors whitespace-nowrap cursor-pointer"
                            >
                              <Smartphone className="w-3.5 h-3.5" />
                              Preview Portal
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void handleCopyPlayerPortalLink(player)}
                            title="Copy shareable read-only player portal URL"
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                              copiedPortalPlayerId === player.id
                                ? 'bg-emerald-50 dark:bg-[#10B981]/15 border-emerald-300 dark:border-[#10B981]/40 text-[#059669] dark:text-[#10B981]'
                                : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/50 hover:text-[#9A7214] dark:hover:text-[#F3D06B]'
                            }`}
                          >
                            {copiedPortalPlayerId === player.id ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                Copied!
                              </>
                            ) : (
                              <>
                                <Link2 className="w-3.5 h-3.5" />
                                Copy Link
                              </>
                            )}
                          </button>
                        </div>
                      ) : (
                        <span />
                      )}

                      <button
                        type="button"
                        onClick={() => onViewPlayerClips(player)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <Film className="w-3.5 h-3.5" />
                        View Clips
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* Sub-View 2: Head Coach Tendencies Profiler */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {opponents.map((opp) => {
                const active = activeCoachOpponent?.id === opp.id;
                return (
                  <button
                    key={opp.id}
                    type="button"
                    onClick={() => setSelectedCoachOppId(opp.id)}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-amber-50 dark:bg-[#D4AF37]/16 border-[#B48A1E] dark:border-[#F3D06B] text-slate-900 dark:text-white'
                        : 'bg-white dark:bg-[#18191D] border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:border-slate-400 dark:hover:border-white/25'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: opp.primaryColor }}
                    />
                    {opp.name} ({opp.headCoach.name})
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => setOppModalOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-amber-50/70 dark:bg-[#18191D] border border-dashed border-[#B48A1E]/50 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-amber-100/70 dark:hover:bg-[#D4AF37]/12 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Opponent Team
            </button>
          </div>

          {activeCoachOpponent ? (
            <HeadCoachProfiler
              key={activeCoachOpponent.id}
              opponent={activeCoachOpponent}
              onUpdateCoach={onUpdateOpponentCoach}
              onJumpToSetClips={onJumpToSetClips}
            />
          ) : (
            <div className="bg-white dark:bg-[#18191D] border border-dashed border-slate-300 dark:border-white/[0.12] rounded-xl p-10 text-center text-xs text-slate-600 dark:text-neutral-400">
              Add an opponent team to configure its Head Coach tendencies profile.
            </div>
          )}
        </div>
      )}

      {/* Player Add/Edit Modal */}
      <PlayerProfileModal
        isOpen={playerModalOpen}
        onClose={() => {
          setPlayerModalOpen(false);
          setEditingPlayer(null);
        }}
        teamAccountId={teamAccount.id}
        squadId={effectiveSquadId}
        squadName={squadName}
        squadColor={squadColor}
        editingPlayer={editingPlayer}
        positions={positions}
        onSave={onSavePlayer}
      />

      {/* Add Opponent Team Modal */}
      {oppModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 dark:bg-black/75 backdrop-blur-[2px] p-4"
          onClick={() => setOppModalOpen(false)}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.12] rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between">
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">Add Opponent Team</h2>
              <button
                type="button"
                onClick={() => setOppModalOpen(false)}
                className="text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateOpponentSubmit} className="p-5 space-y-3.5 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-600 dark:text-neutral-400">Team Name *</span>
                <input
                  type="text"
                  required
                  value={oppName}
                  onChange={(e) => setOppName(e.target.value)}
                  placeholder="e.g. Virtus Bologna"
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-neutral-400">3-Letter Code</span>
                  <input
                    type="text"
                    maxLength={3}
                    value={oppCode}
                    onChange={(e) => setOppCode(e.target.value.toUpperCase())}
                    placeholder="VRT"
                    className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white uppercase placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-slate-600 dark:text-neutral-400">City</span>
                  <input
                    type="text"
                    value={oppCity}
                    onChange={(e) => setOppCity(e.target.value)}
                    placeholder="Bologna, ITA"
                    className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-slate-600 dark:text-neutral-400">Head Coach Name</span>
                <input
                  type="text"
                  value={oppCoachName}
                  onChange={(e) => setOppCoachName(e.target.value)}
                  placeholder="e.g. Luca Banchi"
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </label>

              <div className="space-y-1.5">
                <span className="text-slate-600 dark:text-neutral-400 block">Team Accent Color</span>
                <div className="flex items-center gap-2">
                  {OPP_COLORS.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setOppColor(hex)}
                      className={`w-7 h-7 rounded-full border-2 cursor-pointer ${
                        oppColor === hex ? 'border-slate-900 dark:border-white scale-110' : 'border-transparent'
                      }`}
                      style={{ backgroundColor: hex }}
                      aria-label={`Select color ${hex}`}
                    />
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setOppModalOpen(false)}
                  className="px-3 py-1.5 text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Create Opponent
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
