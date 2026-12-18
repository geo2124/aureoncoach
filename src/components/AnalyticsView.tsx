import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Crosshair,
  FileDown,
  FileJson,
  Flame,
  Play,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  BasePositionArchetype,
  OpponentTeamProfile,
  PositionDefinition,
  Possession,
  TeamAccount,
  TeamPlayerProfile,
} from '../types/aureon';
import {
  computeFibaShotZones,
  computeFourFactors,
  computePlayTypeAndActionMatrix,
  formatCoverageLabel,
  formatGameClock,
  formatOutcomeLabel,
  formatSetLabel,
  getContrastTextColor,
  getPlayerById,
  PlayTypeMatrixRow,
  ShotZoneId,
  ShotZoneSummary,
} from '../utils/analytics';
import {
  evaluatePlayerBenchmarks,
  formatPlayerPosition,
  getPrimaryPosition,
  resolvePositionDef,
} from '../utils/benchmarks';
import { exportAnalyticsReportPdf } from '../utils/pdfExport';
import { useTheme } from '../context/ThemeContext';

interface AnalyticsViewProps {
  teamAccount: TeamAccount;
  possessions: Possession[];
  players: TeamPlayerProfile[];
  opponents: OpponentTeamProfile[];
  positions: PositionDefinition[];
  onReplayOnCourt: (id: string) => void;
  onOpenFibaImport: () => void;
}

const SLOTS: BasePositionArchetype[] = ['PG', 'SG', 'SF', 'PF', 'C'];

type SortKey = 'label' | 'frequencyPct' | 'possessions' | 'points' | 'ppp' | 'efgPct' | 'tovPct';

interface MismatchAlert {
  id: string;
  severity: 'emerald' | 'gold' | 'red';
  category: 'Height' | 'Spacing' | 'Foul Target';
  title: string;
  detail: string;
}

function pickDefaultLineup(
  squad: TeamPlayerProfile[],
  positions: PositionDefinition[]
): Record<BasePositionArchetype, string> {
  const used = new Set<string>();
  const result: Record<BasePositionArchetype, string> = {
    PG: '',
    SG: '',
    SF: '',
    PF: '',
    C: '',
  };

  for (const slot of SLOTS) {
    const exact = squad.find((p) => {
      if (used.has(p.id)) return false;
      const prim = getPrimaryPosition(p);
      const def = resolvePositionDef(prim, positions);
      return prim === slot || def.baseArchetype === slot;
    });
    if (exact) {
      result[slot] = exact.id;
      used.add(exact.id);
    }
  }
  for (const slot of SLOTS) {
    if (!result[slot]) {
      const fallback = squad.find((p) => !used.has(p.id)) ?? squad[0];
      if (fallback) {
        result[slot] = fallback.id;
        used.add(fallback.id);
      }
    }
  }
  return result;
}

function zoneFillColor(
  grade: ShotZoneSummary['grade'],
  selected: boolean,
  isLight: boolean
): string {
  if (isLight) {
    if (grade === 'hot') {
      return selected ? 'rgba(5, 150, 105, 0.36)' : 'rgba(5, 150, 105, 0.17)';
    }
    if (grade === 'cold') {
      return selected ? 'rgba(220, 38, 38, 0.34)' : 'rgba(220, 38, 38, 0.15)';
    }
    return selected ? 'rgba(197, 155, 39, 0.34)' : 'rgba(197, 155, 39, 0.15)';
  }
  if (grade === 'hot') {
    return selected ? 'rgba(16, 185, 129, 0.42)' : 'rgba(16, 185, 129, 0.22)';
  }
  if (grade === 'cold') {
    return selected ? 'rgba(239, 68, 68, 0.42)' : 'rgba(239, 68, 68, 0.22)';
  }
  return selected ? 'rgba(212, 175, 55, 0.36)' : 'rgba(212, 175, 55, 0.16)';
}

function zoneStrokeColor(
  grade: ShotZoneSummary['grade'],
  selected: boolean,
  isLight: boolean
): string {
  if (isLight) {
    if (selected) return '#B48A1E';
    if (grade === 'hot') return 'rgba(5, 150, 105, 0.72)';
    if (grade === 'cold') return 'rgba(220, 38, 38, 0.7)';
    return 'rgba(180, 138, 30, 0.6)';
  }
  if (selected) return '#F3D06B';
  if (grade === 'hot') return 'rgba(16, 185, 129, 0.65)';
  if (grade === 'cold') return 'rgba(239, 68, 68, 0.65)';
  return 'rgba(212, 175, 55, 0.5)';
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  teamAccount,
  possessions,
  players,
  opponents,
  positions,
  onReplayOnCourt,
  onOpenFibaImport,
}) => {
  const { isLight } = useTheme();
  const [selectedOpponentId, setSelectedOpponentId] = useState<string>(opponents[0]?.id ?? '');
  const [shotScope, setShotScope] = useState<'OUR' | 'OPP' | 'ALL'>('OUR');
  const [drawerZoneId, setDrawerZoneId] = useState<ShotZoneId | null>(null);

  const [matrixCategoryFilter, setMatrixCategoryFilter] = useState<'ALL' | 'Play Type' | 'Action'>(
    'ALL'
  );
  const [matrixTeamScope, setMatrixTeamScope] = useState<'ALL' | 'OUR' | 'OPP'>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('ppp');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  useEffect(() => {
    if (!opponents.some((o) => o.id === selectedOpponentId)) {
      setSelectedOpponentId(opponents[0]?.id ?? '');
    }
  }, [opponents, selectedOpponentId]);

  const activeOpponent = useMemo(
    () => opponents.find((o) => o.id === selectedOpponentId) ?? opponents[0] ?? null,
    [opponents, selectedOpponentId]
  );

  const oppCode = activeOpponent?.code ?? 'OPP';
  const oppName = activeOpponent?.name ?? 'Opponent';

  const clientRoster = useMemo(
    () => players.filter((p) => p.squadId === 'CLIENT').sort((a, b) => a.number - b.number),
    [players]
  );

  const opponentRoster = useMemo(
    () =>
      activeOpponent
        ? players.filter((p) => p.squadId === activeOpponent.id).sort((a, b) => a.number - b.number)
        : [],
    [players, activeOpponent]
  );

  const [ourLineup, setOurLineup] = useState<Record<BasePositionArchetype, string>>(() =>
    pickDefaultLineup(clientRoster, positions)
  );
  const [oppLineup, setOppLineup] = useState<Record<BasePositionArchetype, string>>(() =>
    pickDefaultLineup(opponentRoster, positions)
  );

  useEffect(() => {
    setOurLineup(pickDefaultLineup(clientRoster, positions));
  }, [clientRoster, positions]);

  useEffect(() => {
    setOppLineup(pickDefaultLineup(opponentRoster, positions));
  }, [opponentRoster, positions]);

  // 1. Four Factors Comparison
  const ourFactors = useMemo(() => computeFourFactors(possessions, 'OUR'), [possessions]);
  const oppFactors = useMemo(() => computeFourFactors(possessions, 'OPP'), [possessions]);

  const fourFactorCards = useMemo(
    () => [
      {
        id: 'efg',
        label: 'Effective FG% (eFG%)',
        ourVal: ourFactors.efgPct,
        oppVal: oppFactors.efgPct,
        lowerIsBetter: false,
        maxScale: 75,
        subtitle: 'Weights 3PT makes at 1.5×',
      },
      {
        id: 'tov',
        label: 'Turnover Rate (TOV%)',
        ourVal: ourFactors.tovPct,
        oppVal: oppFactors.tovPct,
        lowerIsBetter: true,
        maxScale: 35,
        subtitle: 'Lower turnover rate holds advantage',
      },
      {
        id: 'orb',
        label: 'Offensive Rebound % (ORB%)',
        ourVal: ourFactors.orbPct,
        oppVal: oppFactors.orbPct,
        lowerIsBetter: false,
        maxScale: 55,
        subtitle: 'Second-chance glass control',
      },
      {
        id: 'ftr',
        label: 'Free Throw Rate (FTr)',
        ourVal: ourFactors.ftr,
        oppVal: oppFactors.ftr,
        lowerIsBetter: false,
        maxScale: 55,
        subtitle: 'FTA generated per FGA',
      },
    ],
    [ourFactors, oppFactors]
  );

  // 2. Interactive FIBA Shot Chart & Efficiency Zones
  const { zones: shotZones, shots: shotPoints } = useMemo(
    () => computeFibaShotZones(possessions, shotScope),
    [possessions, shotScope]
  );

  const zoneById = useMemo(() => {
    const map = new Map<ShotZoneId, ShotZoneSummary>();
    for (const z of shotZones) map.set(z.id, z);
    return map;
  }, [shotZones]);

  const activeDrawerZone = drawerZoneId ? zoneById.get(drawerZoneId) ?? null : null;

  // 3. Play-Type & Recurring Action PPP Matrix
  const rawMatrixRows = useMemo(
    () => computePlayTypeAndActionMatrix(possessions, matrixTeamScope),
    [possessions, matrixTeamScope]
  );

  const sortedMatrixRows = useMemo(() => {
    const filtered =
      matrixCategoryFilter === 'ALL'
        ? rawMatrixRows
        : rawMatrixRows.filter((r) => r.category === matrixCategoryFilter);

    return [...filtered].sort((a, b) => {
      const mul = sortDir === 'asc' ? 1 : -1;
      if (sortKey === 'label') {
        return a.label.localeCompare(b.label) * mul;
      }
      return (a[sortKey] - b[sortKey]) * mul;
    });
  }, [rawMatrixRows, matrixCategoryFilter, sortKey, sortDir]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'label' ? 'asc' : 'desc');
    }
  };

  // 4. 5-Man Lineup & Matchup Simulator + Automated Tactical Mismatch Alerts
  const matchupSlots = useMemo(() => {
    return SLOTS.map((pos) => {
      const ourPlayer = clientRoster.find((p) => p.id === ourLineup[pos]) ?? null;
      const oppPlayer = opponentRoster.find((p) => p.id === oppLineup[pos]) ?? null;
      const heightDiff = ourPlayer && oppPlayer ? ourPlayer.heightCm - oppPlayer.heightCm : 0;
      const ourBadges = ourPlayer ? evaluatePlayerBenchmarks(ourPlayer, positions) : [];
      const oppBadges = oppPlayer ? evaluatePlayerBenchmarks(oppPlayer, positions) : [];
      return {
        pos,
        ourPlayer,
        oppPlayer,
        heightDiff,
        ourBadges,
        oppBadges,
      };
    });
  }, [clientRoster, opponentRoster, ourLineup, oppLineup, positions]);

  const mismatchAlerts = useMemo<MismatchAlert[]>(() => {
    const alerts: MismatchAlert[] = [];

    // Height mismatches >= 8 cm
    for (const slot of matchupSlots) {
      if (!slot.ourPlayer || !slot.oppPlayer) continue;
      if (slot.heightDiff >= 8) {
        alerts.push({
          id: `ht-our-${slot.pos}`,
          severity: 'emerald',
          category: 'Height',
          title: `${slot.pos} Height Edge (+${slot.heightDiff} cm for ${teamAccount.code})`,
          detail: `#${slot.ourPlayer.number} ${slot.ourPlayer.name} (${slot.ourPlayer.heightCm} cm) towers over #${slot.oppPlayer.number} ${slot.oppPlayer.name} (${slot.oppPlayer.heightCm} cm) -> Seal in post or run high-low entry.`,
        });
      } else if (slot.heightDiff <= -8) {
        alerts.push({
          id: `ht-opp-${slot.pos}`,
          severity: 'red',
          category: 'Height',
          title: `${slot.pos} Size Alert (${slot.heightDiff} cm vs ${oppCode})`,
          detail: `#${slot.oppPlayer.number} ${slot.oppPlayer.name} (${slot.oppPlayer.heightCm} cm) holds a ${Math.abs(slot.heightDiff)} cm advantage over #${slot.ourPlayer.number} ${slot.ourPlayer.name} -> Front post & send weak-side dig.`,
        });
      }
    }

    // Spacing alerts (Non-Shooters on floor)
    const oppNonShooters = matchupSlots
      .filter((s) => {
        if (!s.oppPlayer) return false;
        const threeBadge = s.oppBadges.find((b) => b.metric === '3P%');
        return s.oppPlayer.tags.includes('Non-Shooter') || threeBadge?.grade === 'red';
      })
      .map((s) => s.oppPlayer!);

    if (oppNonShooters.length >= 2) {
      const names = oppNonShooters.map((p) => `#${p.number} ${p.name}`).join(', ');
      alerts.push({
        id: 'spacing-opp-nonshooters',
        severity: 'emerald',
        category: 'Spacing',
        title: `${oppCode} has ${oppNonShooters.length} Non-Shooters on floor -> Pack the Paint / Help Off`,
        detail: `Stunt & sag off ${names} to clog nail driving lanes and protect the rim against PnR rolls.`,
      });
    }

    const ourNonShooters = matchupSlots
      .filter((s) => {
        if (!s.ourPlayer) return false;
        const threeBadge = s.ourBadges.find((b) => b.metric === '3P%');
        return s.ourPlayer.tags.includes('Non-Shooter') || threeBadge?.grade === 'red';
      })
      .map((s) => s.ourPlayer!);

    if (ourNonShooters.length >= 2) {
      const names = ourNonShooters.map((p) => `#${p.number} ${p.name}`).join(', ');
      alerts.push({
        id: 'spacing-our-nonshooters',
        severity: 'gold',
        category: 'Spacing',
        title: `${teamAccount.code} Floor Spacing Warning (${ourNonShooters.length} Non-Shooters)`,
        detail: `${names} invite paint-packing help. Use DHO / dunker-spot actions or sub in a perimeter spacer.`,
      });
    }

    // Late-game foul targets
    const foulTargets = matchupSlots
      .filter((s) => {
        if (!s.oppPlayer) return false;
        const ftBadge = s.oppBadges.find((b) => b.metric === 'FT%');
        return s.oppPlayer.tags.includes('Poor FT') || ftBadge?.grade === 'red';
      })
      .map((s) => s.oppPlayer!);

    if (foulTargets.length > 0) {
      const targetStr = foulTargets
        .map(
          (p) =>
            `#${p.number} ${p.name} (${p.stats.ftPct.toFixed(0)}% FT, ${formatPlayerPosition(p)})`
        )
        .join(' · ');
      alerts.push({
        id: 'foul-targets-opp',
        severity: 'gold',
        category: 'Foul Target',
        title: `Late-Game Foul Target${foulTargets.length > 1 ? 's' : ''} Identified (${foulTargets.length})`,
        detail: `Prioritize intentional fouls or trap-to-pass onto: ${targetStr}.`,
      });
    }

    return alerts;
  }, [matchupSlots, teamAccount.code, oppCode]);

  const handleExportPdf = () => {
    exportAnalyticsReportPdf({
      teamAccount,
      opponentName: oppName,
      ourFactors,
      oppFactors,
      shotZones,
      matrixRows: sortedMatrixRows,
      mismatchAlerts: mismatchAlerts.map((a) => ({
        severity: a.severity,
        title: a.title,
        detail: a.detail,
      })),
    });
  };

  const mapMeterToSvg = (x: number, y: number) => ({
    sx: Math.max(2, Math.min(148, y * 10)),
    sy: Math.max(2, Math.min(138, (28 - x) * 10)),
  });

  const zoneMetaSvg: Record<ShotZoneId, { labelX: number; labelY: number }> = {
    restricted_area: { labelX: 75, labelY: 20 },
    paint_non_ra: { labelX: 75, labelY: 46 },
    mid_range: { labelX: 34, labelY: 50 },
    left_corner_3: { labelX: 11, labelY: 16 },
    right_corner_3: { labelX: 139, labelY: 16 },
    above_break_3: { labelX: 75, labelY: 108 },
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) return <ArrowUpDown className="w-3 h-3 text-slate-400 dark:text-neutral-600" />;
    return sortDir === 'desc' ? (
      <ArrowDown className="w-3 h-3 text-[#9A7214] dark:text-[#F3D06B]" />
    ) : (
      <ArrowUp className="w-3 h-3 text-[#9A7214] dark:text-[#F3D06B]" />
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Analytics Suite
          </h1>
          <p className="text-xs text-slate-600 dark:text-neutral-400 mt-0.5">
            {teamAccount.name} ({teamAccount.code}) vs. {oppName} · {possessions.length} live
            tracked possessions
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {opponents.length > 0 && (
            <select
              aria-label="Select opponent for matchup comparison"
              value={activeOpponent?.id ?? ''}
              onChange={(e) => setSelectedOpponentId(e.target.value)}
              className="bg-white dark:bg-[#18191D] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
            >
              {opponents.map((opp) => (
                <option key={opp.id} value={opp.id}>
                  Matchup: {opp.name} ({opp.code})
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={onOpenFibaImport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-[#18191D] text-slate-800 dark:text-white border border-slate-300 dark:border-white/[0.12] hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/60 hover:text-[#9A7214] dark:hover:text-[#F3D06B] transition-colors whitespace-nowrap cursor-pointer shadow-xs dark:shadow-none"
          >
            <FileJson className="w-3.5 h-3.5 text-[#B48A1E] dark:text-[#F3D06B]" />
            Import FIBA JSON
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-amber-50 dark:bg-[#D4AF37]/15 text-[#9A7214] dark:text-[#F3D06B] border border-[#B48A1E]/40 dark:border-[#D4AF37]/40 hover:bg-amber-100 dark:hover:bg-[#D4AF37]/25 transition-colors whitespace-nowrap cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export Analytics PDF
          </button>
        </div>
      </div>

      {/* MODULE 1: FOUR FACTORS COMPARISON */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-[#B48A1E] dark:text-[#F3D06B]" />
            <h2 className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white">
              Four Factors Comparison
            </h2>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-neutral-400">
            {teamAccount.code}: {ourFactors.possessions} poss · {oppCode}: {oppFactors.possessions}{' '}
            poss
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {fourFactorCards.map((card) => {
            const rawDiff = card.ourVal - card.oppVal;
            const ourAdvantage = card.lowerIsBetter ? rawDiff <= 0 : rawDiff >= 0;
            const absDelta = Math.abs(rawDiff);
            const ourWidth = Math.min(100, Math.max(4, (card.ourVal / card.maxScale) * 100));
            const oppWidth = Math.min(100, Math.max(4, (card.oppVal / card.maxScale) * 100));

            return (
              <div
                key={card.id}
                className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.06] shadow-xs dark:shadow-none rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-white">{card.label}</div>
                    <div className="text-[11px] text-slate-500 dark:text-neutral-500 mt-0.5">{card.subtitle}</div>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold whitespace-nowrap ${
                      ourAdvantage
                        ? 'bg-emerald-50 dark:bg-[#10B981]/15 text-[#059669] dark:text-[#10B981] border border-[#059669]/30 dark:border-[#10B981]/30'
                        : 'bg-red-50 dark:bg-[#EF4444]/15 text-[#DC2626] dark:text-[#EF4444] border border-[#DC2626]/30 dark:border-[#EF4444]/30'
                    }`}
                  >
                    {ourAdvantage ? '+' : '-'}
                    {absDelta.toFixed(1)}% {ourAdvantage ? 'EDGE' : 'TRAIL'}
                  </span>
                </div>

                <div className="space-y-2.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span
                        className="font-bold"
                        style={{
                          color: isLight
                            ? '#9A7214'
                            : teamAccount.primaryColor || '#F3D06B',
                        }}
                      >
                        {teamAccount.code}
                      </span>
                      <span className="text-slate-900 dark:text-white font-bold">
                        {card.ourVal.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-[#0E0F12] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${ourWidth}%`,
                          backgroundColor: ourAdvantage
                            ? isLight
                              ? '#059669'
                              : '#10B981'
                            : isLight
                            ? '#C59B27'
                            : '#D4AF37',
                        }}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="text-slate-600 dark:text-neutral-400 font-semibold">{oppCode}</span>
                      <span className="text-slate-700 dark:text-neutral-300 font-semibold">
                        {card.oppVal.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-[#0E0F12] overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${oppWidth}%`,
                          backgroundColor: ourAdvantage
                            ? isLight
                              ? '#94A3B8'
                              : '#525866'
                            : isLight
                            ? '#DC2626'
                            : '#EF4444',
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* MODULE 2: INTERACTIVE FIBA SHOT CHART & EFFICIENCY ZONES */}
      <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.06] shadow-xs dark:shadow-none rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Crosshair className="w-4 h-4 text-[#B48A1E] dark:text-[#F3D06B]" />
              <h2 className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                Interactive FIBA Shot Chart &amp; Efficiency Zones
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-neutral-400 mt-0.5">
              Scaled 28m × 15m FIBA half-court. Click any zone to inspect its exact clips and replay
              on the 2D court.
            </p>
          </div>

          <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] rounded-lg p-1 self-start">
            {(
              [
                { id: 'OUR', label: teamAccount.code },
                { id: 'OPP', label: oppCode },
                { id: 'ALL', label: 'All Shots' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setShotScope(opt.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  shotScope === opt.id
                    ? 'bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12]'
                    : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Interactive FIBA Half-Court SVG */}
          <div className="lg:col-span-7 bg-slate-100/90 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.06] rounded-xl p-3 sm:p-4">
            <svg
              viewBox="0 0 150 140"
              className="w-full h-auto max-h-[430px] select-none"
              role="img"
              aria-label="Interactive FIBA half-court shot chart with clickable efficiency zones"
            >
              <rect
                x="0"
                y="0"
                width="150"
                height="140"
                fill={isLight ? '#F6F3EB' : '#13151B'}
                rx="2"
              />

              {(() => {
                const z = zoneById.get('above_break_3');
                const selected = drawerZoneId === 'above_break_3';
                return (
                  <path
                    d="M 0 29.9 L 9 29.9 A 67.5 67.5 0 0 0 141 29.9 L 150 29.9 L 150 140 L 0 140 Z"
                    fill={zoneFillColor(z?.grade ?? 'neutral', selected, isLight)}
                    stroke={zoneStrokeColor(z?.grade ?? 'neutral', selected, isLight)}
                    strokeWidth={selected ? 1.2 : 0.6}
                    className="cursor-pointer transition-opacity hover:opacity-90"
                    onClick={() => setDrawerZoneId('above_break_3')}
                  />
                );
              })()}

              {(() => {
                const z = zoneById.get('left_corner_3');
                const selected = drawerZoneId === 'left_corner_3';
                return (
                  <rect
                    x="0"
                    y="0"
                    width="9"
                    height="29.9"
                    fill={zoneFillColor(z?.grade ?? 'neutral', selected, isLight)}
                    stroke={zoneStrokeColor(z?.grade ?? 'neutral', selected, isLight)}
                    strokeWidth={selected ? 1.2 : 0.6}
                    className="cursor-pointer transition-opacity hover:opacity-90"
                    onClick={() => setDrawerZoneId('left_corner_3')}
                  />
                );
              })()}

              {(() => {
                const z = zoneById.get('right_corner_3');
                const selected = drawerZoneId === 'right_corner_3';
                return (
                  <rect
                    x="141"
                    y="0"
                    width="9"
                    height="29.9"
                    fill={zoneFillColor(z?.grade ?? 'neutral', selected, isLight)}
                    stroke={zoneStrokeColor(z?.grade ?? 'neutral', selected, isLight)}
                    strokeWidth={selected ? 1.2 : 0.6}
                    className="cursor-pointer transition-opacity hover:opacity-90"
                    onClick={() => setDrawerZoneId('right_corner_3')}
                  />
                );
              })()}

              {(() => {
                const z = zoneById.get('mid_range');
                const selected = drawerZoneId === 'mid_range';
                return (
                  <path
                    d="M 9 0 L 50.5 0 L 50.5 58 L 99.5 58 L 99.5 0 L 141 0 L 141 29.9 A 67.5 67.5 0 0 1 9 29.9 Z"
                    fill={zoneFillColor(z?.grade ?? 'neutral', selected, isLight)}
                    stroke={zoneStrokeColor(z?.grade ?? 'neutral', selected, isLight)}
                    strokeWidth={selected ? 1.2 : 0.6}
                    className="cursor-pointer transition-opacity hover:opacity-90"
                    onClick={() => setDrawerZoneId('mid_range')}
                  />
                );
              })()}

              {(() => {
                const z = zoneById.get('paint_non_ra');
                const selected = drawerZoneId === 'paint_non_ra';
                return (
                  <rect
                    x="50.5"
                    y="0"
                    width="49"
                    height="58"
                    fill={zoneFillColor(z?.grade ?? 'neutral', selected, isLight)}
                    stroke={zoneStrokeColor(z?.grade ?? 'neutral', selected, isLight)}
                    strokeWidth={selected ? 1.2 : 0.6}
                    className="cursor-pointer transition-opacity hover:opacity-90"
                    onClick={() => setDrawerZoneId('paint_non_ra')}
                  />
                );
              })()}

              {(() => {
                const z = zoneById.get('restricted_area');
                const selected = drawerZoneId === 'restricted_area';
                return (
                  <path
                    d="M 57.5 0 L 92.5 0 L 92.5 15.75 A 17.5 17.5 0 0 1 57.5 15.75 Z"
                    fill={zoneFillColor(z?.grade ?? 'neutral', selected, isLight)}
                    stroke={zoneStrokeColor(z?.grade ?? 'neutral', selected, isLight)}
                    strokeWidth={selected ? 1.2 : 0.7}
                    className="cursor-pointer transition-opacity hover:opacity-90"
                    onClick={() => setDrawerZoneId('restricted_area')}
                  />
                );
              })()}

              <g
                pointerEvents="none"
                stroke={isLight ? 'rgba(51,65,85,0.72)' : 'rgba(255,255,255,0.42)'}
                fill="none"
                strokeWidth="0.68"
              >
                <rect x="0.35" y="0.35" width="149.3" height="139.3" />
                <rect x="50.5" y="0" width="49" height="58" />
                <path d="M 57 58 A 18 18 0 0 0 93 58" />
                <path d="M 57 58 A 18 18 0 0 1 93 58" strokeDasharray="2 2" opacity="0.55" />
                <path d="M 62.5 15.75 A 12.5 12.5 0 0 0 87.5 15.75" strokeWidth="0.6" />
                <line x1="9" y1="0" x2="9" y2="29.9" />
                <line x1="141" y1="0" x2="141" y2="29.9" />
                <path d="M 9 29.9 A 67.5 67.5 0 0 0 141 29.9" />
                <path d="M 57 140 A 18 18 0 0 1 93 140" />
                <line
                  x1="66"
                  y1="12"
                  x2="84"
                  y2="12"
                  stroke={isLight ? '#0F172A' : '#FFFFFF'}
                  strokeWidth="1.15"
                />
                <circle
                  cx="75"
                  cy="15.75"
                  r="2.25"
                  stroke={isLight ? '#B48A1E' : '#D4AF37'}
                  strokeWidth="0.95"
                />
              </g>

              <g pointerEvents="none">
                {shotPoints.map((pt) => {
                  const { sx, sy } = mapMeterToSvg(pt.x, pt.y);
                  return pt.made ? (
                    <circle
                      key={`shot-${pt.possession.id}`}
                      cx={sx}
                      cy={sy}
                      r="2.1"
                      fill={isLight ? '#059669' : '#10B981'}
                      stroke={isLight ? '#FFFFFF' : '#0E0F12'}
                      strokeWidth="0.65"
                    />
                  ) : (
                    <circle
                      key={`shot-${pt.possession.id}`}
                      cx={sx}
                      cy={sy}
                      r="2.1"
                      fill={isLight ? '#FFFFFF' : '#0E0F12'}
                      stroke={isLight ? '#DC2626' : '#EF4444'}
                      strokeWidth="0.85"
                    />
                  );
                })}
              </g>

              <g pointerEvents="none" fontFamily="monospace" textAnchor="middle">
                {shotZones.map((z) => {
                  const meta = zoneMetaSvg[z.id];
                  const fgText = z.attempts > 0 ? `${z.fgPct.toFixed(0)}%` : '—';
                  const ratioText = `${z.makes}/${z.attempts}`;
                  return (
                    <g key={`lbl-${z.id}`} transform={`translate(${meta.labelX}, ${meta.labelY})`}>
                      <rect
                        x="-11.5"
                        y="-5.5"
                        width="23"
                        height="11.5"
                        rx="2"
                        fill={isLight ? 'rgba(255, 255, 255, 0.94)' : 'rgba(14, 15, 18, 0.84)'}
                        stroke={
                          z.grade === 'hot'
                            ? isLight
                              ? '#059669'
                              : '#10B981'
                            : z.grade === 'cold'
                            ? isLight
                              ? '#DC2626'
                              : '#EF4444'
                            : isLight
                            ? '#B48A1E'
                            : '#D4AF37'
                        }
                        strokeWidth={isLight ? '0.6' : '0.45'}
                      />
                      <text
                        y="-0.6"
                        fontSize="3.4"
                        fontWeight="700"
                        fill={isLight ? '#0F172A' : '#FFFFFF'}
                      >
                        {fgText}
                      </text>
                      <text
                        y="3.8"
                        fontSize="2.7"
                        fill={isLight ? '#475569' : '#9CA3AF'}
                      >
                        {ratioText}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>

            <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-neutral-400">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#059669]/40 dark:bg-[#10B981]/60 border border-[#059669] dark:border-[#10B981]" />
                  Hot Zone
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#C59B27]/40 dark:bg-[#D4AF37]/45 border border-[#B48A1E] dark:border-[#D4AF37]" />
                  Neutral
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#DC2626]/40 dark:bg-[#EF4444]/60 border border-[#DC2626] dark:border-[#EF4444]" />
                  Cold Zone
                </span>
              </div>
              <div className="flex items-center gap-3 font-mono">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-[#059669] dark:bg-[#10B981]" />
                  Make
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full border border-[#DC2626] dark:border-[#EF4444] bg-white dark:bg-[#0E0F12]" />
                  Miss
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2.5">
            {shotZones.map((zone) => {
              const isSelected = drawerZoneId === zone.id;
              const badgeClass =
                zone.grade === 'hot'
                  ? 'bg-emerald-50 dark:bg-[#10B981]/15 text-[#059669] dark:text-[#10B981] border-[#059669]/35 dark:border-[#10B981]/35'
                  : zone.grade === 'cold'
                  ? 'bg-red-50 dark:bg-[#EF4444]/15 text-[#DC2626] dark:text-[#EF4444] border-[#DC2626]/35 dark:border-[#EF4444]/35'
                  : 'bg-amber-50 dark:bg-[#D4AF37]/15 text-[#9A7214] dark:text-[#F3D06B] border-[#B48A1E]/35 dark:border-[#D4AF37]/35';

              return (
                <button
                  key={zone.id}
                  type="button"
                  onClick={() => setDrawerZoneId(zone.id)}
                  className={`w-full text-left px-3.5 py-3 rounded-xl border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-amber-50/80 dark:bg-[#D4AF37]/12 border-[#B48A1E] dark:border-[#D4AF37]/60'
                      : 'bg-slate-50 dark:bg-[#0E0F12] border-slate-200 dark:border-white/[0.06] hover:border-slate-300 dark:hover:border-white/[0.16]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                        {zone.label}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold uppercase ${badgeClass}`}
                      >
                        {zone.grade}
                      </span>
                    </div>
                    <span className="text-sm font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                      {zone.attempts > 0 ? `${zone.fgPct.toFixed(1)}%` : '—'}
                    </span>
                  </div>

                  <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-600 dark:text-neutral-400">
                    <span>
                      {zone.makes}/{zone.attempts} FGM/FGA
                    </span>
                    <span>{zone.sharePct.toFixed(1)}% of shots</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* MODULE 3: PLAY-TYPE & RECURRING ACTION PPP MATRIX */}
      <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.06] shadow-xs dark:shadow-none rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white">
              Play-Type &amp; Recurring Action PPP Matrix
            </h2>
            <p className="text-xs text-slate-600 dark:text-neutral-400 mt-0.5">
              Sortable efficiency breakdown across macro play types and decomposed tactical actions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] rounded-lg p-1">
              {(['ALL', 'Play Type', 'Action'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setMatrixCategoryFilter(cat)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    matrixCategoryFilter === cat
                      ? 'bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12]'
                      : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {cat === 'ALL' ? 'All' : cat === 'Play Type' ? 'Play Types' : 'Actions'}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] rounded-lg p-1">
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'OUR', label: teamAccount.code },
                  { id: 'OPP', label: oppCode },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMatrixTeamScope(t.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    matrixTeamScope === t.id
                      ? 'bg-white dark:bg-white/15 text-slate-900 dark:text-white shadow-2xs dark:shadow-none'
                      : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-white/[0.08] text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-neutral-500">
                <th className="py-2.5 pr-3">
                  <button
                    type="button"
                    onClick={() => handleSort('label')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Play Type / Action {renderSortIcon('label')}
                  </button>
                </th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('frequencyPct')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Freq % {renderSortIcon('frequencyPct')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('possessions')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Poss {renderSortIcon('possessions')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('points')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Pts {renderSortIcon('points')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('ppp')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    PPP {renderSortIcon('ppp')}
                  </button>
                </th>
                <th className="py-2.5 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('efgPct')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    eFG% {renderSortIcon('efgPct')}
                  </button>
                </th>
                <th className="py-2.5 pl-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('tovPct')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    TOV% {renderSortIcon('tovPct')}
                  </button>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.04] text-xs font-mono tabular-nums">
              {sortedMatrixRows.map((row: PlayTypeMatrixRow) => {
                const pppColor =
                  row.ppp >= 1.1
                    ? 'text-[#059669] dark:text-[#10B981]'
                    : row.ppp <= 0.85
                    ? 'text-[#DC2626] dark:text-[#EF4444]'
                    : 'text-[#9A7214] dark:text-[#F3D06B]';

                return (
                  <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors">
                    <td className="py-2.5 pr-3 font-sans font-medium text-slate-900 dark:text-white whitespace-nowrap">
                      {row.label}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono ${
                          row.category === 'Action'
                            ? 'bg-amber-50 dark:bg-[#D4AF37]/15 text-[#9A7214] dark:text-[#F3D06B]'
                            : 'bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-neutral-300'
                        }`}
                      >
                        {row.category}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-700 dark:text-neutral-300">
                      {row.frequencyPct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-700 dark:text-neutral-300">{row.possessions}</td>
                    <td className="py-2.5 px-3 text-right text-slate-700 dark:text-neutral-300">{row.points}</td>
                    <td className={`py-2.5 px-3 text-right font-bold ${pppColor}`}>
                      {row.ppp.toFixed(2)}
                    </td>
                    <td className="py-2.5 px-3 text-right text-slate-800 dark:text-neutral-200">
                      {row.efgPct.toFixed(1)}%
                    </td>
                    <td className="py-2.5 pl-3 text-right text-slate-600 dark:text-neutral-400">
                      {row.tovPct.toFixed(1)}%
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* MODULE 4: 5-MAN LINEUP & MATCHUP SIMULATOR */}
      <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.06] shadow-xs dark:shadow-none rounded-xl p-4 sm:p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#B48A1E] dark:text-[#F3D06B]" />
              <h2 className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white">
                5-Man Lineup &amp; Matchup Simulator
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-neutral-400 mt-0.5">
              Pair any 5-man {teamAccount.code} rotation against {oppName} to trigger real-time
              height, floor spacing, and late-game foul-target alerts.
            </p>
          </div>
          <span className="text-[11px] font-mono text-slate-500 dark:text-neutral-400">
            Position-Weighted Engine Active
          </span>
        </div>

        <div className="space-y-2.5">
          {matchupSlots.map(({ pos, ourPlayer, oppPlayer, heightDiff, ourBadges, oppBadges }) => {
            const hasHeightMismatch = Math.abs(heightDiff) >= 8;
            return (
              <div
                key={pos}
                className="bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.06] rounded-xl p-3 grid grid-cols-1 lg:grid-cols-11 gap-3 items-center"
              >
                {/* Client Team Slot */}
                <div className="lg:col-span-5 flex items-center gap-3 min-w-0">
                  {ourPlayer?.photoDataUrl ? (
                    <img
                      src={ourPlayer.photoDataUrl}
                      alt={ourPlayer.name}
                      className="w-10 h-10 rounded-full object-cover border border-slate-300 dark:border-white/15 shrink-0"
                    />
                  ) : (
                    <div
                      className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-mono font-bold border border-slate-300/60 dark:border-white/15 shrink-0"
                      style={{
                        backgroundColor: teamAccount.primaryColor || '#D4AF37',
                        color: getContrastTextColor(teamAccount.primaryColor || '#D4AF37'),
                      }}
                    >
                      #{ourPlayer?.number ?? '—'}
                    </div>
                  )}

                  <div className="flex-1 min-w-0 space-y-1">
                    <select
                      aria-label={`${teamAccount.code} ${pos} selection`}
                      value={ourLineup[pos]}
                      onChange={(e) =>
                        setOurLineup((prev) => ({ ...prev, [pos]: e.target.value }))
                      }
                      className="w-full bg-white dark:bg-[#18191D] border border-slate-300 dark:border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                    >
                      {clientRoster.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          #{pl.number} {pl.name} ({formatPlayerPosition(pl)} · {pl.heightCm}cm)
                        </option>
                      ))}
                    </select>
                    {ourPlayer && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-600 dark:text-neutral-400">
                        <span className="text-slate-900 dark:text-neutral-200 font-semibold">
                          {formatPlayerPosition(ourPlayer)}
                        </span>
                        <span>·</span>
                        <span>{ourPlayer.heightCm} cm</span>
                        <span>·</span>
                        <span>{ourPlayer.dominantHand}</span>
                        {ourBadges.slice(0, 2).map((b) => (
                          <span
                            key={b.id}
                            className={`px-1.5 py-0.5 rounded ${
                              b.grade === 'emerald'
                                ? 'bg-emerald-50 dark:bg-[#10B981]/15 text-[#059669] dark:text-[#10B981]'
                                : b.grade === 'red'
                                ? 'bg-red-50 dark:bg-[#EF4444]/15 text-[#DC2626] dark:text-[#EF4444]'
                                : 'bg-amber-50 dark:bg-[#D4AF37]/15 text-[#9A7214] dark:text-[#F3D06B]'
                            }`}
                          >
                            {b.metric} {b.valueDisplay}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Position & Height Delta Center Badge */}
                <div className="lg:col-span-1 flex lg:flex-col items-center justify-center gap-1.5">
                  <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-white/[0.06] border border-[#B48A1E]/25 dark:border-transparent text-[11px] font-mono font-bold text-[#9A7214] dark:text-[#F3D06B]">
                    {pos}
                  </span>
                  {ourPlayer && oppPlayer && (
                    <span
                      className={`text-[10px] font-mono font-bold tabular-nums ${
                        hasHeightMismatch
                          ? heightDiff > 0
                            ? 'text-[#059669] dark:text-[#10B981]'
                            : 'text-[#DC2626] dark:text-[#EF4444]'
                          : 'text-slate-500 dark:text-neutral-500'
                      }`}
                    >
                      {heightDiff > 0 ? `+${heightDiff}` : heightDiff}cm
                    </span>
                  )}
                </div>

                {/* Opponent Slot */}
                <div className="lg:col-span-5 flex items-center gap-3 min-w-0">
                  {oppPlayer?.photoDataUrl ? (
                    <img
                      src={oppPlayer.photoDataUrl}
                      alt={oppPlayer.name}
                      className="w-10 h-10 rounded-full object-cover border border-slate-300 dark:border-white/15 shrink-0"
                    />
                  ) : (
                    <div
                      className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-mono font-bold border border-slate-300/60 dark:border-white/15 shrink-0"
                      style={{
                        backgroundColor: activeOpponent?.primaryColor || '#334155',
                        color: getContrastTextColor(activeOpponent?.primaryColor || '#334155'),
                      }}
                    >
                      #{oppPlayer?.number ?? '—'}
                    </div>
                  )}

                  <div className="flex-1 min-w-0 space-y-1">
                    <select
                      aria-label={`${oppCode} ${pos} selection`}
                      value={oppLineup[pos]}
                      onChange={(e) =>
                        setOppLineup((prev) => ({ ...prev, [pos]: e.target.value }))
                      }
                      className="w-full bg-white dark:bg-[#18191D] border border-slate-300 dark:border-white/[0.1] rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                    >
                      {opponentRoster.map((pl) => (
                        <option key={pl.id} value={pl.id}>
                          #{pl.number} {pl.name} ({formatPlayerPosition(pl)} · {pl.heightCm}cm)
                        </option>
                      ))}
                    </select>
                    {oppPlayer && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono text-slate-600 dark:text-neutral-400">
                        <span className="text-slate-900 dark:text-neutral-200 font-semibold">
                          {formatPlayerPosition(oppPlayer)}
                        </span>
                        <span>·</span>
                        <span>{oppPlayer.heightCm} cm</span>
                        <span>·</span>
                        <span>{oppPlayer.dominantHand}</span>
                        {oppBadges.slice(0, 2).map((b) => (
                          <span
                            key={b.id}
                            className={`px-1.5 py-0.5 rounded ${
                              b.grade === 'emerald'
                                ? 'bg-emerald-50 dark:bg-[#10B981]/15 text-[#059669] dark:text-[#10B981]'
                                : b.grade === 'red'
                                ? 'bg-red-50 dark:bg-[#EF4444]/15 text-[#DC2626] dark:text-[#EF4444]'
                                : 'bg-amber-50 dark:bg-[#D4AF37]/15 text-[#9A7214] dark:text-[#F3D06B]'
                            }`}
                          >
                            {b.metric} {b.valueDisplay}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Tactical Mismatch Alerts Panel */}
        <div className="pt-2 border-t border-slate-200 dark:border-white/[0.06] space-y-2.5">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[#B48A1E] dark:text-[#F3D06B]" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-neutral-300">
              Tactical Mismatch Alerts ({mismatchAlerts.length})
            </h3>
          </div>

          {mismatchAlerts.length === 0 ? (
            <div className="bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.06] rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-slate-600 dark:text-neutral-400">
              <CheckCircle2 className="w-4 h-4 text-[#059669] dark:text-[#10B981] shrink-0" />
              Balanced 5-man matchup — no height (&ge; 8 cm), floor spacing, or poor-FT alerts
              triggered.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {mismatchAlerts.map((alert) => {
                const style =
                  alert.severity === 'emerald'
                    ? 'bg-emerald-50/80 dark:bg-[#10B981]/10 border-[#059669]/30 dark:border-[#10B981]/30 text-[#059669] dark:text-[#10B981]'
                    : alert.severity === 'red'
                    ? 'bg-red-50/80 dark:bg-[#EF4444]/10 border-[#DC2626]/30 dark:border-[#EF4444]/30 text-[#DC2626] dark:text-[#EF4444]'
                    : 'bg-amber-50/80 dark:bg-[#D4AF37]/10 border-[#B48A1E]/35 dark:border-[#D4AF37]/30 text-[#9A7214] dark:text-[#F3D06B]';

                return (
                  <div
                    key={alert.id}
                    className={`rounded-xl border px-3.5 py-3 space-y-1 ${style}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                        {alert.severity === 'red' ? (
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        )}
                        {alert.title}
                      </span>
                      <span className="text-[10px] font-mono uppercase opacity-80 shrink-0">
                        {alert.category}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-700 dark:text-neutral-200 leading-relaxed">
                      {alert.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* SLIDE-OVER DRAWER: SHOT ZONE POSSESSIONS */}
      {activeDrawerZone && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 dark:bg-black/60 backdrop-blur-xs">
          <div className="w-full max-w-lg bg-white dark:bg-[#141519] border-l border-slate-200 dark:border-white/[0.1] h-full flex flex-col shadow-2xl">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#9A7214] dark:text-[#F3D06B]">
                  Shot Zone Film Audit
                </div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  {activeDrawerZone.label}
                </h3>
                <p className="text-xs text-slate-600 dark:text-neutral-400 font-mono tabular-nums mt-0.5">
                  {activeDrawerZone.makes}/{activeDrawerZone.attempts} FG (
                  {activeDrawerZone.attempts > 0 ? activeDrawerZone.fgPct.toFixed(1) : '0.0'}%) ·{' '}
                  {activeDrawerZone.sharePct.toFixed(1)}% shot share
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerZoneId(null)}
                className="p-2 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                aria-label="Close shot zone drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {activeDrawerZone.possessions.length === 0 ? (
                <div className="text-center py-12 text-xs text-slate-500 dark:text-neutral-500">
                  No field goal attempts logged from this zone under the current team filter.
                </div>
              ) : (
                activeDrawerZone.possessions.map((p) => {
                  const handler = getPlayerById(p.ball_handler_id);
                  const made = p.outcome === 'Made_2PT' || p.outcome === 'Made_3PT';
                  return (
                    <div
                      key={p.id}
                      className="bg-slate-50 dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.06] rounded-xl p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-slate-900 dark:text-white">{p.id}</span>
                          <span className="font-mono text-slate-500 dark:text-neutral-400">
                            Q{p.period} {formatGameClock(p.game_clock_ms)}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold ${
                              made
                                ? 'bg-emerald-50 dark:bg-[#10B981]/15 text-[#059669] dark:text-[#10B981]'
                                : 'bg-red-50 dark:bg-[#EF4444]/15 text-[#DC2626] dark:text-[#EF4444]'
                            }`}
                          >
                            {formatOutcomeLabel(p.outcome)}
                          </span>
                        </div>
                        <div className="text-xs text-slate-700 dark:text-neutral-300 truncate">
                          #{handler?.number ?? '-'} {handler?.name ?? p.ball_handler_id} ·{' '}
                          {formatSetLabel(p.detected_set)} vs{' '}
                          {formatCoverageLabel(p.defensive_coverage)}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setDrawerZoneId(null);
                          onReplayOnCourt(p.id);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        Replay on Court
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
