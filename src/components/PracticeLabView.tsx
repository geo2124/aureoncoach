import React, { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  AlertOctagon,
  Play,
  RotateCcw,
  FileDown,
  FolderPlus,
  Send,
  Check,
  ClipboardList,
  Trash2,
} from 'lucide-react';
import {
  Possession,
  PracticeFocusItem,
  TeamAccount,
  TelestrationAnnotation,
} from '../types/aureon';
import {
  evaluateRuleCompliance,
  formatCoverageLabel,
  formatGameClock,
  formatSetLabel,
  getPlayerById,
  RuleCheckResult,
} from '../utils/analytics';
import { exportPracticeLabPdf, exportPracticePlanPdf } from '../utils/pdfExport';
import { FibaCourtSimulator } from './FibaCourtSimulator';

interface PracticeLabViewProps {
  possessions: Possession[];
  teamAccount: TeamAccount;
  practiceFocusItems: PracticeFocusItem[];
  onSendToNextPractice: (item: Omit<PracticeFocusItem, 'id' | 'addedAt'>) => void;
  onUpdateFocusDrillNote: (id: string, drillNote: string) => void;
  onRemoveFocusItem: (id: string) => void;
  onOpenSaveToBin?: (possessionId: string) => void;
  onSaveToPlaybook?: (payload: {
    possession: Possession;
    annotations: TelestrationAnnotation[];
    freezeTimeMs: number;
  }) => void;
}

export const PracticeLabView: React.FC<PracticeLabViewProps> = ({
  possessions,
  teamAccount,
  practiceFocusItems,
  onSendToNextPractice,
  onUpdateFocusDrillNote,
  onRemoveFocusItem,
  onOpenSaveToBin,
  onSaveToPlaybook,
}) => {
  const [cameraMode, setCameraMode] = useState<'full' | 'half'>('full');
  const [ruleFilter, setRuleFilter] = useState<'ALL' | 'hedge-distance' | 'weakside-tag'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'BROKEN' | 'ALL' | 'PASS'>('BROKEN');
  const [selectedPossessionId, setSelectedPossessionId] = useState<string>(possessions[0]?.id ?? '');
  const [seekState, setSeekState] = useState<{ ms: number | null; token: number }>({
    ms: null,
    token: 0,
  });
  const [activeRuleNote, setActiveRuleNote] = useState<RuleCheckResult | null>(null);

  const possessionsMap = useMemo(() => {
    const map = new Map<string, Possession>();
    for (const p of possessions) map.set(p.id, p);
    return map;
  }, [possessions]);

  // Run automated spatial rule compliance checks straight from frame coordinates
  const allChecks = useMemo(() => evaluateRuleCompliance(possessions), [possessions]);

  const rule1Checks = useMemo(
    () => allChecks.filter((c) => c.ruleId === 'hedge-distance'),
    [allChecks]
  );
  const rule2Checks = useMemo(
    () => allChecks.filter((c) => c.ruleId === 'weakside-tag'),
    [allChecks]
  );

  const rule1Pass = rule1Checks.filter((c) => c.passed).length;
  const rule2Pass = rule2Checks.filter((c) => c.passed).length;
  const totalPass = allChecks.filter((c) => c.passed).length;
  const totalBroken = allChecks.length - totalPass;
  const passRatePct = allChecks.length > 0 ? (totalPass / allChecks.length) * 100 : 0;

  const visibleChecks = useMemo(() => {
    return allChecks.filter((c) => {
      if (ruleFilter !== 'ALL' && c.ruleId !== ruleFilter) return false;
      if (statusFilter === 'BROKEN' && c.passed) return false;
      if (statusFilter === 'PASS' && !c.passed) return false;
      return true;
    });
  }, [allChecks, ruleFilter, statusFilter]);

  const activePossession = useMemo(() => {
    return possessions.find((p) => p.id === selectedPossessionId) ?? possessions[0];
  }, [possessions, selectedPossessionId]);

  const sentKeys = useMemo(
    () => new Set(practiceFocusItems.map((i) => i.sourceKey)),
    [practiceFocusItems]
  );

  const replayCheck = (check: RuleCheckResult) => {
    setSelectedPossessionId(check.possessionId);
    setActiveRuleNote(check);
    setSeekState((prev) => ({ ms: check.violationTimeMs, token: prev.token + 1 }));
  };

  const replayClipId = (clipId: string) => {
    setSelectedPossessionId(clipId);
    setActiveRuleNote(null);
    setSeekState((prev) => ({ ms: 0, token: prev.token + 1 }));
  };

  const handleSendBrokenRuleToPractice = (check: RuleCheckResult) => {
    // Collect top 3 broken clips for this same rule (starting with the clicked clip)
    const relatedBrokenIds = allChecks
      .filter((c) => !c.passed && c.ruleId === check.ruleId && c.possessionId !== check.possessionId)
      .map((c) => c.possessionId);
    const clipIds = [check.possessionId, ...relatedBrokenIds].slice(0, 3);

    onSendToNextPractice({
      team_account_id: teamAccount.id,
      sourceType: 'broken_rule',
      sourceKey: `rule-${check.ruleId}-${check.possessionId}`,
      title: `Fix: ${check.ruleTitle}`,
      summary: check.detail,
      metricValue: `${check.measuredValue} (${check.thresholdLabel})`,
      clipIds,
      drillNote: '',
    });
  };

  const resetMonitor = () => {
    setRuleFilter('ALL');
    setStatusFilter('BROKEN');
    setActiveRuleNote(null);
  };

  const goProHeaderSlot = (
    <div className="bg-slate-50 dark:bg-[#111317] border-b border-slate-200 dark:border-white/[0.06] px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#9A7214] dark:text-[#F3D06B]">
          <Camera className="w-3.5 h-3.5" />
          GOPRO FIXED · {teamAccount.code} COURT 1
        </span>
        <span className="text-slate-300 dark:text-white/20" aria-hidden="true">|</span>
        <span className="text-slate-600 dark:text-neutral-400">
          {cameraMode === 'full' ? 'Baseline Wide 28m Scrimmage' : 'Elevated Half-Court Tactical'}
        </span>
      </div>
      <div className="inline-flex items-center p-0.5 rounded-md bg-slate-200/70 dark:bg-[#0E0F12] border border-slate-300/70 dark:border-white/[0.08]">
        <button
          type="button"
          onClick={() => setCameraMode('full')}
          className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
            cameraMode === 'full'
              ? 'bg-white dark:bg-[#262932] text-[#9A7214] dark:text-[#F3D06B] shadow-2xs dark:shadow-none'
              : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Wide 28m
        </button>
        <button
          type="button"
          onClick={() => setCameraMode('half')}
          className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
            cameraMode === 'half'
              ? 'bg-white dark:bg-[#262932] text-[#9A7214] dark:text-[#F3D06B] shadow-2xs dark:shadow-none'
              : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          Half Court
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* Header & Scrimmage Pass/Fail Summary */}
      <section className="bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] rounded-xl p-5 space-y-4 shadow-xs dark:shadow-none">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-display font-bold text-slate-900 dark:text-white">
              Practice Lab — {teamAccount.code} Scrimmage Compliance
            </h1>
            <p className="text-xs text-slate-600 dark:text-neutral-400 mt-1">
              {teamAccount.name} GoPro scrimmage replay with automated spatial verification and
              Game-to-Practice teaching plans.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => exportPracticeLabPdf({ teamAccount, allChecks })}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-50 dark:bg-[#0E0F12] border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileDown className="w-3.5 h-3.5" />
              Export Compliance PDF
            </button>
            <button
              type="button"
              onClick={resetMonitor}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Filters
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-200 dark:border-white/[0.06]">
          <div className="bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.06] rounded-lg px-4 py-3">
            <div className="text-[11px] text-slate-600 dark:text-neutral-400">
              Overall Scrimmage Compliance
            </div>
            <div className="mt-1 flex items-baseline gap-2.5 font-mono tabular-nums">
              <span
                className={`text-2xl font-bold ${
                  passRatePct >= 65
                    ? 'text-[#059669] dark:text-[#10B981]'
                    : passRatePct >= 45
                    ? 'text-[#B48A1E] dark:text-[#F3D06B]'
                    : 'text-[#DC2626] dark:text-[#EF4444]'
                }`}
              >
                {passRatePct.toFixed(0)}%
              </span>
              <span className="text-xs text-slate-600 dark:text-neutral-400">
                {totalPass} Pass ·{' '}
                <span className="text-[#DC2626] dark:text-[#EF4444] font-medium">
                  {totalBroken} Broken
                </span>
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setRuleFilter('hedge-distance');
              setStatusFilter('BROKEN');
            }}
            className="text-left bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.06] hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/40 rounded-lg px-4 py-3 transition-colors cursor-pointer"
          >
            <div className="text-[11px] text-slate-600 dark:text-neutral-400">
              Rule 1 · Hard Hedge Distance &lt; 1.2m on PnR
            </div>
            <div className="mt-1 flex items-baseline justify-between font-mono tabular-nums">
              <span className="text-lg font-bold text-[#059669] dark:text-[#10B981]">
                {rule1Pass}/{rule1Checks.length} Pass
              </span>
              <span className="text-xs font-semibold text-[#DC2626] dark:text-[#EF4444]">
                {rule1Checks.length - rule1Pass} Broken
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setRuleFilter('weakside-tag');
              setStatusFilter('BROKEN');
            }}
            className="text-left bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.06] hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/40 rounded-lg px-4 py-3 transition-colors cursor-pointer"
          >
            <div className="text-[11px] text-slate-600 dark:text-neutral-400">
              Rule 2 · Weak-side Tag Rotation
            </div>
            <div className="mt-1 flex items-baseline justify-between font-mono tabular-nums">
              <span className="text-lg font-bold text-[#059669] dark:text-[#10B981]">
                {rule2Pass}/{rule2Checks.length} Pass
              </span>
              <span className="text-xs font-semibold text-[#DC2626] dark:text-[#EF4444]">
                {rule2Checks.length - rule2Pass} Broken
              </span>
            </div>
          </button>
        </div>
      </section>

      {/* Main Split: Fixed GoPro Court View (left) | Rule Compliance Monitor (right) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className="xl:col-span-7 space-y-3">
          {activeRuleNote && (
            <div
              className={`px-4 py-2.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                activeRuleNote.passed
                  ? 'bg-emerald-50 dark:bg-[#10B981]/10 border-[#059669]/35 dark:border-[#10B981]/30 text-[#059669] dark:text-[#10B981]'
                  : 'bg-red-50 dark:bg-[#EF4444]/10 border-[#DC2626]/35 dark:border-[#EF4444]/35 text-[#DC2626] dark:text-[#EF4444]'
              }`}
            >
              <div>
                <span className="font-mono font-bold mr-2">
                  {activeRuleNote.passed ? 'PASS' : 'BROKEN RULE'}
                </span>
                <span className="text-slate-900 dark:text-white font-semibold">
                  {activeRuleNote.ruleTitle}
                </span>
                <span className="text-slate-700 dark:text-neutral-300 ml-2">
                  {activeRuleNote.detail}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono tabular-nums text-slate-900 dark:text-white font-semibold">
                  {activeRuleNote.measuredValue} ({activeRuleNote.thresholdLabel})
                </span>
                {!activeRuleNote.passed && (
                  <button
                    type="button"
                    onClick={() => handleSendBrokenRuleToPractice(activeRuleNote)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap cursor-pointer ${
                      sentKeys.has(`rule-${activeRuleNote.ruleId}-${activeRuleNote.possessionId}`)
                        ? 'bg-emerald-100 dark:bg-[#10B981]/15 border-[#059669]/40 dark:border-[#10B981]/40 text-[#059669] dark:text-[#10B981]'
                        : 'bg-[#C59B27] dark:bg-[#D4AF37] border-[#B48A1E] dark:border-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B]'
                    }`}
                  >
                    {sentKeys.has(`rule-${activeRuleNote.ruleId}-${activeRuleNote.possessionId}`) ? (
                      <>
                        <Check className="w-3 h-3" />
                        Queued
                      </>
                    ) : (
                      <>
                        <Send className="w-3 h-3" />
                        Send to Next Practice
                      </>
                    )}
                  </button>
                )}
                {onOpenSaveToBin && (
                  <button
                    type="button"
                    onClick={() => onOpenSaveToBin(activeRuleNote.possessionId)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold bg-white dark:bg-[#0E0F12] border border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:text-[#0E0F12] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <FolderPlus className="w-3 h-3" />
                    Save to Bin
                  </button>
                )}
              </div>
            </div>
          )}

          <FibaCourtSimulator
            possession={activePossession}
            teamAccount={teamAccount}
            forceCamera={cameraMode}
            seekToMs={seekState.ms}
            seekToken={seekState.token}
            onSaveToPlaybook={onSaveToPlaybook}
            canvasHeaderSlot={goProHeaderSlot}
          />
        </div>

        {/* Rule Compliance Monitor List */}
        <aside className="xl:col-span-5 bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.07] rounded-xl overflow-hidden shadow-xs dark:shadow-none">
          <div className="p-4 border-b border-slate-200 dark:border-white/[0.06] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                Rule Compliance Monitor
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-neutral-400">
                {visibleChecks.length} entries
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08]">
                {(
                  [
                    { id: 'BROKEN', label: `Broken (${totalBroken})` },
                    { id: 'PASS', label: `Pass (${totalPass})` },
                    { id: 'ALL', label: 'All Checks' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setStatusFilter(s.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      statusFilter === s.id
                        ? 'bg-white dark:bg-[#262932] text-[#9A7214] dark:text-[#F3D06B] shadow-2xs dark:shadow-none'
                        : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08]">
                {(
                  [
                    { id: 'ALL', label: 'Both Rules' },
                    { id: 'hedge-distance', label: 'Rule 1' },
                    { id: 'weakside-tag', label: 'Rule 2' },
                  ] as const
                ).map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRuleFilter(r.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      ruleFilter === r.id
                        ? 'bg-white dark:bg-[#262932] text-[#9A7214] dark:text-[#F3D06B] shadow-2xs dark:shadow-none'
                        : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="max-h-[460px] overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.05]">
            {visibleChecks.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-neutral-400">
                No compliance checks match the selected filter.
              </div>
            ) : (
              visibleChecks.map((check) => {
                const bh = getPlayerById(check.possession.ball_handler_id);
                const isSelected =
                  activeRuleNote?.possessionId === check.possessionId &&
                  activeRuleNote?.ruleId === check.ruleId;
                const isQueued = sentKeys.has(`rule-${check.ruleId}-${check.possessionId}`);

                return (
                  <div
                    key={`${check.ruleId}-${check.possessionId}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => replayCheck(check)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') replayCheck(check);
                    }}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#C59B27]/12 dark:bg-[#D4AF37]/12'
                        : 'hover:bg-slate-50 dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold min-w-0">
                        {check.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#059669] dark:text-[#10B981] shrink-0" />
                        ) : (
                          <AlertOctagon className="w-3.5 h-3.5 text-[#DC2626] dark:text-[#EF4444] shrink-0" />
                        )}
                        <span
                          className={
                            check.passed
                              ? 'text-[#059669] dark:text-[#10B981]'
                              : 'text-[#DC2626] dark:text-[#EF4444]'
                          }
                        >
                          {check.passed ? 'PASS' : 'BROKEN'}
                        </span>
                        <span className="text-slate-300 dark:text-white/25">·</span>
                        <span className="text-slate-900 dark:text-white truncate">
                          {check.ruleTitle}
                        </span>
                      </div>
                      <span className="font-mono text-xs tabular-nums font-bold text-[#9A7214] dark:text-[#F3D06B] shrink-0">
                        {check.measuredValue}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-neutral-400">
                      <span>
                        <span className="font-mono text-slate-700 dark:text-neutral-300">
                          {check.possessionId}
                        </span>
                        <span className="mx-1.5 text-slate-300 dark:text-white/20">·</span>
                        Q{check.possession.period} {formatGameClock(check.possession.game_clock_ms)}
                        <span className="mx-1.5 text-slate-300 dark:text-white/20">·</span>
                        {formatSetLabel(check.possession.detected_set)} /{' '}
                        {formatCoverageLabel(check.possession.defensive_coverage)}
                        <span className="mx-1.5 text-slate-300 dark:text-white/20">·</span>
                        #{bh?.number}
                      </span>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!check.passed && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleSendBrokenRuleToPractice(check);
                            }}
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border whitespace-nowrap cursor-pointer ${
                              isQueued
                                ? 'bg-emerald-50 dark:bg-[#10B981]/15 border-[#059669]/40 dark:border-[#10B981]/40 text-[#059669] dark:text-[#10B981]'
                                : 'bg-red-50 dark:bg-[#EF4444]/15 border-[#DC2626]/40 dark:border-[#EF4444]/40 text-[#DC2626] dark:text-[#EF4444] hover:bg-[#C59B27] dark:hover:bg-[#D4AF37] hover:border-[#B48A1E] dark:hover:border-[#D4AF37] hover:text-[#0E0F12]'
                            }`}
                          >
                            {isQueued ? (
                              <>
                                <Check className="w-2.5 h-2.5" />
                                In Plan
                              </>
                            ) : (
                              <>
                                <Send className="w-2.5 h-2.5" />
                                Send to Next Practice
                              </>
                            )}
                          </button>
                        )}
                        {onOpenSaveToBin && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenSaveToBin(check.possessionId);
                            }}
                            title="Save to Bin"
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-300 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/50 hover:text-[#9A7214] dark:hover:text-[#F3D06B] cursor-pointer"
                          >
                            <FolderPlus className="w-3 h-3" />
                            Bin
                          </button>
                        )}
                        <span className="inline-flex items-center gap-1 text-[#9A7214] dark:text-[#F3D06B] font-medium">
                          <Play className="w-3 h-3" />
                          Replay
                        </span>
                      </div>
                    </div>

                    <p className="mt-1 text-[11px] text-slate-500 dark:text-neutral-500 leading-snug">
                      {check.detail}
                    </p>
                  </div>
                );
              })
            )}
          </div>
        </aside>
      </div>

      {/* NEXT PRACTICE FOCUS PLAN (Game-to-Practice Bridge) */}
      <section className="bg-white dark:bg-[#18191D] border border-[#B48A1E]/40 dark:border-[#D4AF37]/30 rounded-xl p-5 space-y-4 shadow-xs dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#C59B27]/12 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/40 dark:border-[#D4AF37]/35 flex items-center justify-center text-[#9A7214] dark:text-[#F3D06B]">
              <ClipboardList className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-display font-bold text-slate-900 dark:text-white">
                Next Practice Focus Plan ({practiceFocusItems.length})
              </h2>
              <p className="text-xs text-slate-600 dark:text-neutral-400">
                Collects Red KPI alerts from Formula Scorecard &amp; Broken Rules with their top 3
                teaching clips and custom drill notes.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              exportPracticePlanPdf({
                teamAccount,
                focusItems: practiceFocusItems,
                possessionsMap,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export Practice Plan PDF
          </button>
        </div>

        {practiceFocusItems.length === 0 ? (
          <div className="bg-slate-50 dark:bg-[#0E0F12] border border-dashed border-slate-300 dark:border-white/[0.1] rounded-xl p-6 text-center space-y-1.5">
            <div className="text-xs font-semibold text-slate-700 dark:text-neutral-300">
              No practice themes queued yet
            </div>
            <p className="text-[11px] text-slate-500 dark:text-neutral-500 max-w-md mx-auto">
              Click{' '}
              <span className="text-[#9A7214] dark:text-[#F3D06B] font-semibold">
                Send to Next Practice
              </span>{' '}
              on any Red-alert KPI card in Formula Scorecard or any Broken Rule above to build your
              next court session automatically.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {practiceFocusItems.map((item) => (
              <div
                key={item.id}
                className="bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] rounded-xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${
                            item.sourceType === 'formula_red'
                              ? 'bg-red-50 dark:bg-[#EF4444]/15 text-[#DC2626] dark:text-[#EF4444] border border-[#DC2626]/35 dark:border-[#EF4444]/35'
                              : 'bg-[#C59B27]/12 dark:bg-[#D4AF37]/15 text-[#9A7214] dark:text-[#F3D06B] border border-[#B48A1E]/40 dark:border-[#D4AF37]/35'
                          }`}
                        >
                          {item.sourceType === 'formula_red' ? 'Red KPI Alert' : 'Broken Rule'}
                        </span>
                        <span className="font-mono text-[11px] font-bold text-[#DC2626] dark:text-[#EF4444]">
                          {item.metricValue}
                        </span>
                      </div>
                      <h3 className="text-sm font-display font-bold text-slate-900 dark:text-white mt-1.5">
                        {item.title}
                      </h3>
                      <p className="text-[11px] text-slate-600 dark:text-neutral-400 mt-0.5 leading-snug">
                        {item.summary}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveFocusItem(item.id)}
                      title="Remove from practice plan"
                      className="p-1.5 rounded-lg text-slate-400 dark:text-neutral-500 hover:text-[#DC2626] dark:hover:text-[#EF4444] hover:bg-slate-200/60 dark:hover:bg-white/[0.05] cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Top 3 Teaching Clips */}
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-neutral-500">
                      Top {Math.min(3, item.clipIds.length)} Teaching Clips
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {item.clipIds.slice(0, 3).map((cid) => {
                        const clip = possessionsMap.get(cid);
                        return (
                          <button
                            key={cid}
                            type="button"
                            onClick={() => replayClipId(cid)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.08] hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/50 text-[11px] font-mono text-slate-800 dark:text-neutral-200 hover:text-[#9A7214] dark:hover:text-[#F3D06B] transition-colors cursor-pointer"
                          >
                            <Play className="w-2.5 h-2.5 text-[#B48A1E] dark:text-[#F3D06B]" />
                            <span>{cid}</span>
                            {clip && (
                              <span className="text-slate-500 dark:text-neutral-500">
                                Q{clip.period} {formatGameClock(clip.game_clock_ms)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Coach Drill Note Input */}
                <label className="block space-y-1 pt-2 border-t border-slate-200 dark:border-white/[0.06]">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-neutral-500">
                    Practice Drill Note
                  </span>
                  <input
                    type="text"
                    value={item.drillNote}
                    onChange={(e) => onUpdateFocusDrillNote(item.id, e.target.value)}
                    placeholder="e.g. 12 min 4v4 PnR shell — hard hedge high hands + early low-man tag..."
                    className="w-full bg-white dark:bg-[#18191D] border border-slate-300 dark:border-white/[0.1] rounded-lg px-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-600 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                  />
                </label>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
