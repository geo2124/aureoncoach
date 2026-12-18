import React, { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  AlertOctagon,
  Play,
  RotateCcw,
} from 'lucide-react';
import { Possession, TeamAccount } from '../types/aureon';
import {
  evaluateRuleCompliance,
  formatCoverageLabel,
  formatGameClock,
  formatSetLabel,
  getPlayerById,
  RuleCheckResult,
} from '../utils/analytics';
import { FibaCourtSimulator } from './FibaCourtSimulator';

interface PracticeLabViewProps {
  possessions: Possession[];
  teamAccount: TeamAccount;
}

export const PracticeLabView: React.FC<PracticeLabViewProps> = ({
  possessions,
  teamAccount,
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

  const replayCheck = (check: RuleCheckResult) => {
    setSelectedPossessionId(check.possessionId);
    setActiveRuleNote(check);
    setSeekState((prev) => ({ ms: check.violationTimeMs, token: prev.token + 1 }));
  };

  const resetMonitor = () => {
    setRuleFilter('ALL');
    setStatusFilter('BROKEN');
    setActiveRuleNote(null);
  };

  const goProHeaderSlot = (
    <div className="bg-[#111317] border-b border-white/[0.06] px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex items-center gap-2.5">
        <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#F3D06B]">
          <Camera className="w-3.5 h-3.5" />
          GOPRO FIXED · {teamAccount.code} COURT 1
        </span>
        <span className="text-white/20" aria-hidden="true">|</span>
        <span className="text-neutral-400">
          {cameraMode === 'full' ? 'Baseline Wide 28m Scrimmage' : 'Elevated Half-Court Tactical'}
        </span>
      </div>
      <div className="inline-flex items-center p-0.5 rounded-md bg-[#0E0F12] border border-white/[0.08]">
        <button
          type="button"
          onClick={() => setCameraMode('full')}
          className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
            cameraMode === 'full' ? 'bg-[#262932] text-[#F3D06B]' : 'text-neutral-400 hover:text-white'
          }`}
        >
          Wide 28m
        </button>
        <button
          type="button"
          onClick={() => setCameraMode('half')}
          className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors cursor-pointer ${
            cameraMode === 'half' ? 'bg-[#262932] text-[#F3D06B]' : 'text-neutral-400 hover:text-white'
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
      <section className="bg-[#18191D] border border-white/[0.07] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-display font-bold text-white">
              Practice Lab — {teamAccount.code} Scrimmage Compliance
            </h1>
            <p className="text-xs text-neutral-400 mt-1">
              {teamAccount.name} GoPro scrimmage replay with automated spatial verification across all 32 tracking frames per rep.
            </p>
          </div>
          <button
            type="button"
            onClick={resetMonitor}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#0E0F12] border border-white/[0.08] text-neutral-300 hover:text-white transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Filters
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-white/[0.06]">
          <div className="bg-[#0E0F12] border border-white/[0.06] rounded-lg px-4 py-3">
            <div className="text-[11px] text-neutral-400">Overall Scrimmage Compliance</div>
            <div className="mt-1 flex items-baseline gap-2.5 font-mono tabular-nums">
              <span
                className={`text-2xl font-bold ${
                  passRatePct >= 65
                    ? 'text-[#10B981]'
                    : passRatePct >= 45
                    ? 'text-[#F3D06B]'
                    : 'text-[#EF4444]'
                }`}
              >
                {passRatePct.toFixed(0)}%
              </span>
              <span className="text-xs text-neutral-400">
                {totalPass} Pass · <span className="text-[#EF4444]">{totalBroken} Broken</span>
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setRuleFilter('hedge-distance');
              setStatusFilter('BROKEN');
            }}
            className="text-left bg-[#0E0F12] border border-white/[0.06] hover:border-[#D4AF37]/40 rounded-lg px-4 py-3 transition-colors cursor-pointer"
          >
            <div className="text-[11px] text-neutral-400">
              Rule 1 · Hard Hedge Distance &lt; 1.2m on PnR
            </div>
            <div className="mt-1 flex items-baseline justify-between font-mono tabular-nums">
              <span className="text-lg font-bold text-[#10B981]">
                {rule1Pass}/{rule1Checks.length} Pass
              </span>
              <span className="text-xs font-semibold text-[#EF4444]">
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
            className="text-left bg-[#0E0F12] border border-white/[0.06] hover:border-[#D4AF37]/40 rounded-lg px-4 py-3 transition-colors cursor-pointer"
          >
            <div className="text-[11px] text-neutral-400">
              Rule 2 · Weak-side Tag Rotation
            </div>
            <div className="mt-1 flex items-baseline justify-between font-mono tabular-nums">
              <span className="text-lg font-bold text-[#10B981]">
                {rule2Pass}/{rule2Checks.length} Pass
              </span>
              <span className="text-xs font-semibold text-[#EF4444]">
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
                  ? 'bg-[#10B981]/10 border-[#10B981]/30 text-[#10B981]'
                  : 'bg-[#EF4444]/10 border-[#EF4444]/35 text-[#EF4444]'
              }`}
            >
              <div>
                <span className="font-mono font-bold mr-2">
                  {activeRuleNote.passed ? 'PASS' : 'BROKEN RULE'}
                </span>
                <span className="text-white font-semibold">{activeRuleNote.ruleTitle}</span>
                <span className="text-neutral-300 ml-2">{activeRuleNote.detail}</span>
              </div>
              <span className="font-mono tabular-nums text-white font-semibold">
                {activeRuleNote.measuredValue} ({activeRuleNote.thresholdLabel})
              </span>
            </div>
          )}

          <FibaCourtSimulator
            possession={activePossession}
            teamAccount={teamAccount}
            forceCamera={cameraMode}
            seekToMs={seekState.ms}
            seekToken={seekState.token}
            canvasHeaderSlot={goProHeaderSlot}
          />
        </div>

        {/* Rule Compliance Monitor List */}
        <aside className="xl:col-span-5 bg-[#18191D] border border-white/[0.07] rounded-xl overflow-hidden">
          <div className="p-4 border-b border-white/[0.06] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-display font-bold text-white">
                Rule Compliance Monitor
              </h2>
              <span className="text-xs font-mono tabular-nums text-neutral-400">
                {visibleChecks.length} entries
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center p-0.5 rounded-lg bg-[#0E0F12] border border-white/[0.08]">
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
                        ? 'bg-[#262932] text-[#F3D06B]'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center p-0.5 rounded-lg bg-[#0E0F12] border border-white/[0.08]">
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
                        ? 'bg-[#262932] text-[#F3D06B]'
                        : 'text-neutral-400 hover:text-white'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="max-h-[460px] overflow-y-auto divide-y divide-white/[0.05]">
            {visibleChecks.length === 0 ? (
              <div className="p-8 text-center text-xs text-neutral-400">
                No compliance checks match the selected filter.
              </div>
            ) : (
              visibleChecks.map((check) => {
                const bh = getPlayerById(check.possession.ball_handler_id);
                const isSelected =
                  activeRuleNote?.possessionId === check.possessionId &&
                  activeRuleNote?.ruleId === check.ruleId;

                return (
                  <button
                    key={`${check.ruleId}-${check.possessionId}`}
                    type="button"
                    onClick={() => replayCheck(check)}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#D4AF37]/12' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold">
                        {check.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981] shrink-0" />
                        ) : (
                          <AlertOctagon className="w-3.5 h-3.5 text-[#EF4444] shrink-0" />
                        )}
                        <span className={check.passed ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                          {check.passed ? 'PASS' : 'BROKEN'}
                        </span>
                        <span className="text-white/25">·</span>
                        <span className="text-white truncate">{check.ruleTitle}</span>
                      </div>
                      <span className="font-mono text-xs tabular-nums font-bold text-[#F3D06B] shrink-0">
                        {check.measuredValue}
                      </span>
                    </div>

                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-neutral-400">
                      <span>
                        <span className="font-mono text-neutral-300">{check.possessionId}</span>
                        <span className="mx-1.5 text-white/20">·</span>
                        Q{check.possession.period} {formatGameClock(check.possession.game_clock_ms)}
                        <span className="mx-1.5 text-white/20">·</span>
                        {formatSetLabel(check.possession.detected_set)} /{' '}
                        {formatCoverageLabel(check.possession.defensive_coverage)}
                        <span className="mx-1.5 text-white/20">·</span>
                        #{bh?.number}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[#F3D06B] shrink-0 font-medium">
                        <Play className="w-3 h-3" />
                        Replay
                      </span>
                    </div>

                    <p className="mt-1 text-[11px] text-neutral-500 leading-snug">{check.detail}</p>
                  </button>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
