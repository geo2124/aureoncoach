import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  X,
  Play,
  Trash2,
  ChevronRight,
  SlidersHorizontal,
  FileDown,
  Send,
  Check,
} from 'lucide-react';
import { ALL_PLAYERS } from '../data/mockGame';
import {
  CustomFormula,
  CustomFormulaMetric,
  DefensiveCoverage,
  ExecutiveKpiResult,
  FormulaStatus,
  Possession,
  PracticeFocusItem,
  TeamAccount,
} from '../types/aureon';
import {
  computeExecutiveScorecard,
  evaluateCustomFormula,
  formatCoverageLabel,
  formatGameClock,
  formatOutcomeLabel,
  formatSetLabel,
  getPlayerById,
} from '../utils/analytics';
import { exportFormulaScorecardPdf } from '../utils/pdfExport';

interface FormulaScorecardViewProps {
  possessions: Possession[];
  teamAccount: TeamAccount;
  practiceFocusItems: PracticeFocusItem[];
  onSendToNextPractice: (item: Omit<PracticeFocusItem, 'id' | 'addedAt'>) => void;
  onReplayOnCourt: (id: string) => void;
  customFormulas?: CustomFormula[];
  onAddCustomFormula?: (formula: CustomFormula) => void;
  onDeleteCustomFormula?: (customId: string) => void;
}

const CUSTOM_FORMULAS_KEY = 'aureon_custom_formulas_v1';

const STATUS_STYLES: Record<
  FormulaStatus,
  { badge: string; value: string; borderHover: string }
> = {
  green: {
    badge:
      'bg-emerald-50 dark:bg-[#10B981]/15 text-[#059669] dark:text-[#10B981] border-[#059669]/35 dark:border-[#10B981]/40',
    value: 'text-[#059669] dark:text-[#10B981]',
    borderHover: 'hover:border-[#059669]/50 dark:hover:border-[#10B981]/50',
  },
  yellow: {
    badge:
      'bg-amber-50 dark:bg-[#F3D06B]/15 text-[#9A7214] dark:text-[#F3D06B] border-[#B48A1E]/40 dark:border-[#F3D06B]/40',
    value: 'text-[#B48A1E] dark:text-[#F3D06B]',
    borderHover: 'hover:border-[#B48A1E]/60 dark:hover:border-[#F3D06B]/50',
  },
  red: {
    badge:
      'bg-red-50 dark:bg-[#EF4444]/15 text-[#DC2626] dark:text-[#EF4444] border-[#DC2626]/35 dark:border-[#EF4444]/40',
    value: 'text-[#DC2626] dark:text-[#EF4444]',
    borderHover: 'hover:border-[#DC2626]/50 dark:hover:border-[#EF4444]/50',
  },
};

export const FormulaScorecardView: React.FC<FormulaScorecardViewProps> = ({
  possessions,
  teamAccount,
  practiceFocusItems,
  onSendToNextPractice,
  onReplayOnCourt,
  customFormulas: controlledFormulas,
  onAddCustomFormula,
  onDeleteCustomFormula,
}) => {
  const [localFormulas, setLocalFormulas] = useState<CustomFormula[]>(() => {
    try {
      const saved = localStorage.getItem(CUSTOM_FORMULAS_KEY);
      if (saved) return JSON.parse(saved) as CustomFormula[];
    } catch {
      // Ignore storage read errors
    }
    return [];
  });

  useEffect(() => {
    if (controlledFormulas !== undefined) return;
    try {
      localStorage.setItem(CUSTOM_FORMULAS_KEY, JSON.stringify(localFormulas));
    } catch {
      // Ignore storage write errors
    }
  }, [localFormulas, controlledFormulas]);

  const customFormulas = controlledFormulas ?? localFormulas;

  const [builderOpen, setBuilderOpen] = useState<boolean>(false);
  const [drawerKpi, setDrawerKpi] = useState<ExecutiveKpiResult | null>(null);

  // Builder form fields
  const [title, setTitle] = useState<string>('');
  const [team, setTeam] = useState<'OUR' | 'OPP'>('OPP');
  const [playerId, setPlayerId] = useState<string>('ALL');
  const [setFilter, setSetFilter] = useState<string>('ALL');
  const [coverageFilter, setCoverageFilter] = useState<DefensiveCoverage | 'ALL'>('ALL');
  const [metric, setMetric] = useState<CustomFormulaMetric>('PPP');
  const [redThreshold, setRedThreshold] = useState<string>('1.00');
  const [alertDirection, setAlertDirection] = useState<'above' | 'below'>('above');

  const coreKpis = useMemo(
    () => computeExecutiveScorecard(possessions, teamAccount.code),
    [possessions, teamAccount.code]
  );

  const scopedCustomFormulas = useMemo(
    () => customFormulas.filter((f) => f.team_account_id === teamAccount.id || !f.team_account_id),
    [customFormulas, teamAccount.id]
  );

  const customKpis = useMemo(
    () => scopedCustomFormulas.map((f) => evaluateCustomFormula(f, possessions, teamAccount.code)),
    [scopedCustomFormulas, possessions, teamAccount.code]
  );

  const allKpis = useMemo(() => [...coreKpis, ...customKpis], [coreKpis, customKpis]);

  // Keep open drawer synchronized if live possessions update while open
  const activeDrawerKpi = useMemo(() => {
    if (!drawerKpi) return null;
    return allKpis.find((k) => k.id === drawerKpi.id) ?? null;
  }, [drawerKpi, allKpis]);

  const drawerPossessions = useMemo(() => {
    if (!activeDrawerKpi) return [];
    const ids = new Set(activeDrawerKpi.matchingIds);
    return possessions.filter((p) => ids.has(p.id));
  }, [activeDrawerKpi, possessions]);

  const handleAddFormula = (e: React.FormEvent) => {
    e.preventDefault();
    const numericThreshold = Number(redThreshold);
    if (!Number.isFinite(numericThreshold)) return;

    const selectedPlayer = playerId !== 'ALL' ? getPlayerById(playerId) : null;
    const displayTeam = team === 'OUR' ? teamAccount.code : 'OPP';
    const autoTitle =
      title.trim() ||
      `${displayTeam} ${selectedPlayer ? `#${selectedPlayer.number} ` : ''}${
        setFilter !== 'ALL' ? `${formatSetLabel(setFilter)} ` : ''
      }${coverageFilter !== 'ALL' ? `vs ${formatCoverageLabel(coverageFilter)} ` : ''}${metric}`;

    const newFormula: CustomFormula = {
      id: `cf-${Date.now()}`,
      team_account_id: teamAccount.id,
      title: autoTitle,
      team,
      playerId,
      setFilter,
      coverageFilter,
      metric,
      redThreshold: numericThreshold,
      alertDirection,
      createdAt: new Date().toISOString(),
    };

    if (onAddCustomFormula) {
      onAddCustomFormula(newFormula);
    } else {
      setLocalFormulas((prev) => [newFormula, ...prev]);
    }
    setTitle('');
    setBuilderOpen(false);
  };

  const handleDeleteFormula = (customId: string) => {
    if (onDeleteCustomFormula) {
      onDeleteCustomFormula(customId);
    } else {
      setLocalFormulas((prev) => prev.filter((f) => f.id !== customId));
    }
    if (drawerKpi?.customId === customId) setDrawerKpi(null);
  };

  const greenCount = allKpis.filter((k) => k.status === 'green').length;
  const yellowCount = allKpis.filter((k) => k.status === 'yellow').length;
  const redCount = allKpis.filter((k) => k.status === 'red').length;

  const sentKeys = useMemo(
    () => new Set(practiceFocusItems.map((i) => i.sourceKey)),
    [practiceFocusItems]
  );

  const handleSendKpiToPractice = (kpi: ExecutiveKpiResult) => {
    onSendToNextPractice({
      team_account_id: teamAccount.id,
      sourceType: 'formula_red',
      sourceKey: `kpi-${kpi.id}`,
      title: kpi.title,
      summary: `${kpi.subtitle} (${kpi.thresholdSummary})`,
      metricValue: kpi.valueDisplay,
      clipIds: kpi.matchingIds.slice(0, 3),
      drillNote: '',
    });
  };

  const teamRoster = ALL_PLAYERS.filter((p) => p.team === team);

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4 shadow-xs dark:shadow-none">
        <div>
          <h1 className="text-xl font-display font-bold text-slate-900 dark:text-white">
            {teamAccount.name} — Formula Scorecard
          </h1>
          <p className="text-xs text-slate-600 dark:text-neutral-400 mt-1">
            Reactive game-plan thresholds across {possessions.length} tracked {teamAccount.code} possessions. Click any card to inspect film.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-3 text-xs font-mono tabular-nums">
            <span className="text-[#059669] dark:text-[#10B981] font-semibold">
              {greenCount} GREEN
            </span>
            <span className="text-slate-300 dark:text-white/20">·</span>
            <span className="text-[#B48A1E] dark:text-[#F3D06B] font-semibold">
              {yellowCount} YELLOW
            </span>
            <span className="text-slate-300 dark:text-white/20">·</span>
            <span className="text-[#DC2626] dark:text-[#EF4444] font-semibold">
              {redCount} RED
            </span>
          </div>

          <button
            type="button"
            onClick={() =>
              exportFormulaScorecardPdf({
                teamAccount,
                coreKpis,
                customKpis,
                possessionCount: possessions.length,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-[#0E0F12] border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export PDF
          </button>

          <button
            type="button"
            onClick={() => setBuilderOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            New Custom Rule / Formula
          </button>
        </div>
      </section>

      {/* Custom Formula Builder Panel */}
      {builderOpen && (
        <section className="bg-white dark:bg-[#18191D] border border-[#B48A1E]/45 dark:border-[#D4AF37]/40 rounded-xl p-5 shadow-xs dark:shadow-none">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-white/[0.06]">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#B48A1E] dark:text-[#F3D06B]" />
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                Custom Rule &amp; Formula Builder
              </h2>
            </div>
            <button
              type="button"
              onClick={() => setBuilderOpen(false)}
              className="p-1 text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              aria-label="Close builder"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleAddFormula} className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1 sm:col-span-2">
              <span className="text-slate-600 dark:text-neutral-400">Card Label (optional)</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. OPP #8 Spain PnR Containment"
                className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
              />
            </label>

            <label className="space-y-1">
              <span className="text-slate-600 dark:text-neutral-400">Target Team</span>
              <select
                value={team}
                onChange={(e) => {
                  setTeam(e.target.value as 'OUR' | 'OPP');
                  setPlayerId('ALL');
                }}
                className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
              >
                <option value="OPP">OPP (Opponent)</option>
                <option value="OUR">{teamAccount.code} ({teamAccount.name})</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-600 dark:text-neutral-400">Optional Player #</span>
              <select
                value={playerId}
                onChange={(e) => setPlayerId(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
              >
                <option value="ALL">All Players</option>
                {teamRoster.map((p) => (
                  <option key={p.id} value={p.id}>
                    #{p.number} {p.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-600 dark:text-neutral-400">Offensive Set Filter</span>
              <select
                value={setFilter}
                onChange={(e) => setSetFilter(e.target.value)}
                className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
              >
                <option value="ALL">All Sets</option>
                {['Horns_Right', 'Spain_PnR', 'Delay_Split', 'Empty_Corner', 'Transition'].map(
                  (s) => (
                    <option key={s} value={s}>
                      {formatSetLabel(s)}
                    </option>
                  )
                )}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-600 dark:text-neutral-400">Defensive Coverage Filter</span>
              <select
                value={coverageFilter}
                onChange={(e) => setCoverageFilter(e.target.value as DefensiveCoverage | 'ALL')}
                className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
              >
                <option value="ALL">All Coverages</option>
                {(['Hard_Hedge', 'Drop', 'Switch', 'ICE', 'Blitz'] as DefensiveCoverage[]).map(
                  (c) => (
                    <option key={c} value={c}>
                      {formatCoverageLabel(c)}
                    </option>
                  )
                )}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-slate-600 dark:text-neutral-400">Metric</span>
              <select
                value={metric}
                onChange={(e) => {
                  const next = e.target.value as CustomFormulaMetric;
                  setMetric(next);
                  if (next === 'PPP') setRedThreshold('1.00');
                  else if (next === 'FG%') setRedThreshold('50');
                  else if (next === 'Turnover %') setRedThreshold('15');
                  else setRedThreshold('5');
                }}
                className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
              >
                <option value="PPP">PPP (Points / Possession)</option>
                <option value="FG%">FG%</option>
                <option value="Count">Count (Possessions)</option>
                <option value="Turnover %">Turnover %</option>
              </select>
            </label>

            <div className="space-y-1">
              <span className="text-slate-600 dark:text-neutral-400 block">Red Alert Threshold</span>
              <div className="flex items-center gap-1.5">
                <select
                  value={alertDirection}
                  onChange={(e) => setAlertDirection(e.target.value as 'above' | 'below')}
                  aria-label="Alert direction"
                  className="bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-2 py-2 text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                >
                  <option value="above">&gt;</option>
                  <option value="below">&lt;</option>
                </select>
                <input
                  type="number"
                  step="any"
                  required
                  value={redThreshold}
                  onChange={(e) => setRedThreshold(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-2 font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                />
              </div>
            </div>

            <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-white/[0.06]">
              <button
                type="button"
                onClick={() => setBuilderOpen(false)}
                className="px-3 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] transition-colors cursor-pointer"
              >
                Save Live Formula Card
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Executive KPI Card Grid */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {coreKpis.map((kpi) => {
          const style = STATUS_STYLES[kpi.status];
          const isSent = sentKeys.has(`kpi-${kpi.id}`);
          return (
            <div
              key={kpi.id}
              role="button"
              tabIndex={0}
              onClick={() => setDrawerKpi(kpi)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setDrawerKpi(kpi);
              }}
              className={`text-left bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.08] ${style.borderHover} rounded-xl p-5 transition-colors cursor-pointer flex flex-col justify-between gap-4 shadow-xs dark:shadow-none`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                    {kpi.title}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-neutral-400 mt-1">
                    {kpi.subtitle}
                  </p>
                </div>
                <span
                  className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold whitespace-nowrap shrink-0 ${style.badge}`}
                >
                  {kpi.statusLabel}
                </span>
              </div>

              <div className="flex items-end justify-between gap-3">
                <div>
                  <div className={`text-3xl font-mono font-bold tabular-nums ${style.value}`}>
                    {kpi.valueDisplay}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-neutral-500 mt-1">
                    {kpi.thresholdSummary}
                  </div>
                </div>
                <div className="flex flex-col items-end gap-2 shrink-0">
                  {kpi.status === 'red' && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSendKpiToPractice(kpi);
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                        isSent
                          ? 'bg-emerald-50 dark:bg-[#10B981]/15 border-[#059669]/40 dark:border-[#10B981]/40 text-[#059669] dark:text-[#10B981]'
                          : 'bg-red-50 dark:bg-[#EF4444]/15 border-[#DC2626]/40 dark:border-[#EF4444]/40 text-[#DC2626] dark:text-[#EF4444] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:border-[#B48A1E] dark:hover:border-[#D4AF37] hover:text-[#0E0F12]'
                      }`}
                    >
                      {isSent ? (
                        <>
                          <Check className="w-3 h-3" />
                          In Next Practice
                        </>
                      ) : (
                        <>
                          <Send className="w-3 h-3" />
                          Send to Next Practice
                        </>
                      )}
                    </button>
                  )}
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#9A7214] dark:text-[#F3D06B]">
                    {kpi.sampleSize} clips
                    <ChevronRight className="w-4 h-4" />
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </section>

      {/* Saved Custom Formula Cards */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-display font-semibold text-slate-900 dark:text-white">
            Custom Coach Rules ({customKpis.length})
          </h2>
          <span className="text-[11px] text-slate-500 dark:text-neutral-500">
            Persisted locally in your browser
          </span>
        </div>

        {customKpis.length === 0 ? (
          <div className="bg-white dark:bg-[#18191D] border border-dashed border-slate-300 dark:border-white/[0.1] rounded-xl p-6 text-center space-y-2">
            <p className="text-xs text-slate-600 dark:text-neutral-400">
              No custom alert rules yet. Build one to track any player, set, coverage, or turnover threshold live.
            </p>
            <button
              type="button"
              onClick={() => setBuilderOpen(true)}
              className="text-xs font-semibold text-[#9A7214] dark:text-[#F3D06B] hover:underline cursor-pointer"
            >
              + Create First Custom Rule
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {customKpis.map((kpi) => {
              const style = STATUS_STYLES[kpi.status];
              const isSent = sentKeys.has(`kpi-${kpi.id}`);
              return (
                <div
                  key={kpi.id}
                  onClick={() => setDrawerKpi(kpi)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') setDrawerKpi(kpi);
                  }}
                  className={`bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.08] ${style.borderHover} rounded-xl p-4 transition-colors cursor-pointer space-y-3 shadow-xs dark:shadow-none`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-display font-semibold text-slate-900 dark:text-white truncate">
                        {kpi.title}
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5 truncate">
                        {kpi.subtitle}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (kpi.customId) handleDeleteFormula(kpi.customId);
                      }}
                      className="p-1 text-slate-400 dark:text-neutral-500 hover:text-[#DC2626] dark:hover:text-[#EF4444] transition-colors shrink-0 cursor-pointer"
                      aria-label={`Delete ${kpi.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-end justify-between gap-2">
                    <div className={`text-2xl font-mono font-bold tabular-nums ${style.value}`}>
                      {kpi.valueDisplay}
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold ${style.badge}`}
                    >
                      {kpi.statusLabel}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-neutral-500 pt-2 border-t border-slate-100 dark:border-white/[0.05]">
                    <span className="font-mono truncate">{kpi.thresholdSummary}</span>
                    {kpi.status === 'red' ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSendKpiToPractice(kpi);
                        }}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border whitespace-nowrap shrink-0 cursor-pointer ${
                          isSent
                            ? 'bg-emerald-50 dark:bg-[#10B981]/15 border-[#059669]/40 dark:border-[#10B981]/40 text-[#059669] dark:text-[#10B981]'
                            : 'bg-red-50 dark:bg-[#EF4444]/15 border-[#DC2626]/40 dark:border-[#EF4444]/40 text-[#DC2626] dark:text-[#EF4444] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:border-[#B48A1E] dark:hover:border-[#D4AF37] hover:text-[#0E0F12]'
                        }`}
                      >
                        {isSent ? <Check className="w-2.5 h-2.5" /> : <Send className="w-2.5 h-2.5" />}
                        {isSent ? 'Queued' : 'Send to Practice'}
                      </button>
                    ) : (
                      <span className="text-[#9A7214] dark:text-[#F3D06B] shrink-0">
                        {kpi.sampleSize} poss
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Slide-Over Evidence Drawer */}
      {activeDrawerKpi && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 dark:bg-black/65 backdrop-blur-[2px]">
          <div className="w-full max-w-lg bg-white dark:bg-[#18191D] border-l border-slate-200 dark:border-white/[0.1] h-full flex flex-col shadow-2xl">
            <div className="p-5 border-b border-slate-200 dark:border-white/[0.08] flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold ${
                      STATUS_STYLES[activeDrawerKpi.status].badge
                    }`}
                  >
                    {activeDrawerKpi.statusLabel}
                  </span>
                  <span className="text-xs font-mono text-slate-500 dark:text-neutral-400">
                    {activeDrawerKpi.sampleSize} Possessions
                  </span>
                </div>
                <h2 className="mt-2 text-lg font-display font-bold text-slate-900 dark:text-white">
                  {activeDrawerKpi.title}
                </h2>
                <p className="text-xs font-mono text-[#9A7214] dark:text-[#F3D06B] mt-0.5">
                  {activeDrawerKpi.formulaExpression}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDrawerKpi(null)}
                className="p-1.5 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                aria-label="Close drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-3 bg-slate-50 dark:bg-[#121318] border-b border-slate-200 dark:border-white/[0.06] flex items-center justify-between">
              <div>
                <span className="text-[11px] text-slate-500 dark:text-neutral-400 block">
                  Current Live Value
                </span>
                <span
                  className={`text-2xl font-mono font-bold tabular-nums ${
                    STATUS_STYLES[activeDrawerKpi.status].value
                  }`}
                >
                  {activeDrawerKpi.valueDisplay}
                </span>
              </div>
              <span className="text-[11px] font-mono text-slate-500 dark:text-neutral-400 text-right">
                {activeDrawerKpi.thresholdSummary}
              </span>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.05]">
              {drawerPossessions.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-neutral-400">
                  No possessions currently match this rule scope.
                </div>
              ) : (
                drawerPossessions.map((p) => {
                  const bh = getPlayerById(p.ball_handler_id);
                  return (
                    <div
                      key={p.id}
                      className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-white/[0.03] transition-colors"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-[#9A7214] dark:text-[#F3D06B]">
                            {p.id}
                          </span>
                          <span className="text-slate-500 dark:text-neutral-500 font-mono tabular-nums">
                            Q{p.period} {formatGameClock(p.game_clock_ms)}
                          </span>
                          <span className="text-slate-900 dark:text-white font-medium truncate">
                            {formatSetLabel(p.detected_set)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-neutral-400">
                          {formatCoverageLabel(p.defensive_coverage)} · #{bh?.number} {bh?.name} ·{' '}
                          {p.drive_direction} ·{' '}
                          <span
                            className={
                              p.points > 0
                                ? p.offense_team === 'OUR'
                                  ? 'text-[#059669] dark:text-[#10B981] font-medium'
                                  : 'text-[#DC2626] dark:text-[#EF4444] font-medium'
                                : 'text-slate-700 dark:text-neutral-300'
                            }
                          >
                            {formatOutcomeLabel(p.outcome)} ({p.points} pts)
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setDrawerKpi(null);
                          onReplayOnCourt(p.id);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#C59B27]/12 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Play className="w-3 h-3" />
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
