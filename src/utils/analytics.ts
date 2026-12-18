import { ALL_PLAYERS, COURT_LENGTH_M } from '../data/mockGame';
import {
  CustomFormula,
  DefensiveCoverage,
  DriveDirection,
  ExecutiveKpiResult,
  FormulaStatus,
  Possession,
  PossessionOutcome,
} from '../types/aureon';

export function formatGameClock(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatShotClock(ms: number): string {
  const sec = Math.max(0, ms / 1000);
  return sec < 10 ? sec.toFixed(1) : String(Math.floor(sec));
}

export function formatSetLabel(raw: string): string {
  return raw.replace(/_/g, ' ');
}

export function formatCoverageLabel(cov: DefensiveCoverage): string {
  return cov.replace(/_/g, ' ');
}

export function formatOutcomeLabel(outcome: PossessionOutcome): string {
  switch (outcome) {
    case 'Made_2PT':
      return 'Made 2PT';
    case 'Missed_2PT':
      return 'Missed 2PT';
    case 'Made_3PT':
      return 'Made 3PT';
    case 'Missed_3PT':
      return 'Missed 3PT';
    case 'Turnover':
      return 'Turnover';
    case 'Foul':
      return 'Shooting Foul';
  }
}

export function getPlayerById(id: string) {
  return ALL_PLAYERS.find((p) => p.id === id);
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return `rgba(212, 175, 55, ${alpha})`;
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getContrastTextColor(hex: string): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return '#0E0F12';
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.58 ? '#0E0F12' : '#FFFFFF';
}

// Deterministic AI detection confidence % (84%–97%) per possession ID
export function getAiConfidencePct(pos: Possession): number {
  let hash = 0;
  const seed = `${pos.id}-${pos.detected_set}-${pos.defensive_coverage}`;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) % 1000;
  }
  return 84 + (hash % 14);
}

export interface ScoreSummary {
  ourPoints: number;
  oppPoints: number;
  ourPossessions: number;
  oppPossessions: number;
  ourPPP: number;
  oppPPP: number;
  quarterScores: { period: number; our: number; opp: number }[];
}

export function computeScoreSummary(possessions: Possession[]): ScoreSummary {
  const quarterScores = [1, 2, 3, 4].map((period) => ({ period, our: 0, opp: 0 }));
  let ourPoints = 0;
  let oppPoints = 0;
  let ourPossessions = 0;
  let oppPossessions = 0;

  for (const p of possessions) {
    const q = quarterScores[Math.min(3, Math.max(0, p.period - 1))];
    if (p.offense_team === 'OUR') {
      ourPoints += p.points;
      ourPossessions += 1;
      if (q) q.our += p.points;
    } else {
      oppPoints += p.points;
      oppPossessions += 1;
      if (q) q.opp += p.points;
    }
  }

  return {
    ourPoints,
    oppPoints,
    ourPossessions,
    oppPossessions,
    ourPPP: ourPossessions > 0 ? ourPoints / ourPossessions : 0,
    oppPPP: oppPossessions > 0 ? oppPoints / oppPossessions : 0,
    quarterScores,
  };
}

export interface SetBreakdownRow {
  setName: string;
  label: string;
  count: number;
  frequencyPct: number;
  points: number;
  ppp: number;
  fgMade: number;
  fgAtt: number;
  turnovers: number;
  avgHedgeM: number | null;
}

export function computeSetBreakdown(
  possessions: Possession[],
  team: 'OUR' | 'OPP'
): SetBreakdownRow[] {
  const filtered = possessions.filter((p) => p.offense_team === team);
  const total = filtered.length || 1;
  const groups = new Map<string, Possession[]>();

  for (const p of filtered) {
    const list = groups.get(p.detected_set) ?? [];
    list.push(p);
    groups.set(p.detected_set, list);
  }

  return Array.from(groups.entries())
    .map(([setName, list]) => {
      const points = list.reduce((sum, p) => sum + p.points, 0);
      const fgMade = list.filter((p) => p.outcome === 'Made_2PT' || p.outcome === 'Made_3PT').length;
      const fgAtt = list.filter(
        (p) =>
          p.outcome === 'Made_2PT' ||
          p.outcome === 'Missed_2PT' ||
          p.outcome === 'Made_3PT' ||
          p.outcome === 'Missed_3PT'
      ).length;
      const turnovers = list.filter((p) => p.outcome === 'Turnover').length;
      const hedges = list
        .map((p) => p.hedge_distance_m)
        .filter((v): v is number => typeof v === 'number');
      const avgHedgeM = hedges.length > 0 ? hedges.reduce((a, b) => a + b, 0) / hedges.length : null;

      return {
        setName,
        label: formatSetLabel(setName),
        count: list.length,
        frequencyPct: (list.length / total) * 100,
        points,
        ppp: list.length > 0 ? points / list.length : 0,
        fgMade,
        fgAtt,
        turnovers,
        avgHedgeM,
      };
    })
    .sort((a, b) => b.count - a.count);
}

export interface CoverageBreakdownRow {
  coverage: DefensiveCoverage;
  count: number;
  pointsAllowed: number;
  pppAllowed: number;
  stops: number;
  stopRate: number;
  turnoversForced: number;
  tovRate: number;
  driveLeftPct: number;
  driveRightPct: number;
  driveMiddlePct: number;
  avgHedgeM: number | null;
  tightHedgeCount: number;
}

export function computeCoverageBreakdown(
  possessions: Possession[],
  offenseTeam: 'OUR' | 'OPP' = 'OPP'
): CoverageBreakdownRow[] {
  const coverages: DefensiveCoverage[] = ['Hard_Hedge', 'Blitz', 'ICE', 'Switch', 'Drop'];
  const scoped = possessions.filter((p) => p.offense_team === offenseTeam);

  return coverages
    .map((coverage) => {
      const list = scoped.filter((p) => p.defensive_coverage === coverage);
      const count = list.length;
      const pointsAllowed = list.reduce((sum, p) => sum + p.points, 0);
      const stops = list.filter((p) => p.points === 0).length;
      const turnoversForced = list.filter((p) => p.outcome === 'Turnover').length;
      const leftCount = list.filter((p) => p.drive_direction === 'Left').length;
      const rightCount = list.filter((p) => p.drive_direction === 'Right').length;
      const midCount = list.filter((p) => p.drive_direction === 'Middle').length;
      const driveTotal = leftCount + rightCount + midCount || 1;
      const hedges = list
        .map((p) => p.hedge_distance_m)
        .filter((v): v is number => typeof v === 'number');
      const avgHedgeM = hedges.length > 0 ? hedges.reduce((a, b) => a + b, 0) / hedges.length : null;
      const tightHedgeCount = hedges.filter((h) => h <= 1.2).length;

      return {
        coverage,
        count,
        pointsAllowed,
        pppAllowed: count > 0 ? pointsAllowed / count : 0,
        stops,
        stopRate: count > 0 ? (stops / count) * 100 : 0,
        turnoversForced,
        tovRate: count > 0 ? (turnoversForced / count) * 100 : 0,
        driveLeftPct: (leftCount / driveTotal) * 100,
        driveRightPct: (rightCount / driveTotal) * 100,
        driveMiddlePct: (midCount / driveTotal) * 100,
        avgHedgeM,
        tightHedgeCount,
      };
    })
    .filter((row) => row.count > 0);
}

// ---- Spatial Rule Compliance Engine (Practice Lab) ----
export interface RuleCheckResult {
  ruleId: 'hedge-distance' | 'weakside-tag';
  ruleTitle: string;
  possessionId: string;
  possession: Possession;
  passed: boolean;
  measuredValue: string;
  thresholdLabel: string;
  detail: string;
  violationTimeMs: number;
}

export function evaluateRuleCompliance(possessions: Possession[]): RuleCheckResult[] {
  const results: RuleCheckResult[] = [];
  // Evaluate defensive scrimmage possessions where OUR team is defending PnR/half-court sets
  const scrimmageReps = possessions.filter((p) => p.detected_set !== 'Transition');

  for (const pos of scrimmageReps) {
    if (pos.frames.length < 10) continue;

    // Rule 1: Hard Hedge Distance < 1.2m on PnR
    const isPnR =
      pos.detected_set === 'Spain_PnR' ||
      pos.detected_set === 'Horns_Right' ||
      pos.detected_set === 'Empty_Corner' ||
      pos.defensive_coverage === 'Hard_Hedge' ||
      pos.defensive_coverage === 'Blitz';

    if (isPnR && (pos.defensive_coverage === 'Hard_Hedge' || pos.defensive_coverage === 'Blitz' || pos.offense_team === 'OPP')) {
      let minDist = Infinity;
      let minTimeMs = 2400;
      const startF = Math.floor(pos.frames.length * 0.2);
      const endF = Math.floor(pos.frames.length * 0.72);

      for (let f = startF; f <= endF; f++) {
        const frame = pos.frames[f];
        const bh = frame.players.find((pl) => pl.id === pos.ball_handler_id);
        if (!bh) continue;
        // Sort defenders by distance to ball handler; check the 2nd-closest (the hedging big)
        const defDists = frame.players
          .filter((pl) => pl.team !== bh.team)
          .map((def) => Math.hypot(def.x - bh.x, def.y - bh.y))
          .sort((a, b) => a - b);
        const hedgeDist = defDists[1] ?? defDists[0] ?? 99;
        if (hedgeDist < minDist) {
          minDist = hedgeDist;
          minTimeMs = frame.t_ms;
        }
      }

      const passed = minDist < 1.2;
      results.push({
        ruleId: 'hedge-distance',
        ruleTitle: 'Hard Hedge Distance < 1.2m on PnR',
        possessionId: pos.id,
        possession: pos,
        passed,
        measuredValue: `${minDist.toFixed(2)}m`,
        thresholdLabel: '< 1.20m',
        detail: passed
          ? `Hedging big closed within ${minDist.toFixed(2)}m at ${(minTimeMs / 1000).toFixed(1)}s.`
          : `Gap stayed at ${minDist.toFixed(2)}m (${formatCoverageLabel(pos.defensive_coverage)}) allowing handler room to turn the corner.`,
        violationTimeMs: minTimeMs,
      });
    }

    // Rule 2: Weak-side Tag Rotation (closest off-ball help defender to rim-help nail zone during roll window)
    const helpZoneX = pos.offense_team === 'OUR' ? 23.6 : COURT_LENGTH_M - 23.6;
    const helpZoneY = 7.5;
    let bestTagDist = Infinity;
    let bestTagTimeMs = 3600;
    const tagStart = Math.floor(pos.frames.length * 0.44);
    const tagEnd = Math.floor(pos.frames.length * 0.78);

    for (let f = tagStart; f <= tagEnd; f++) {
      const frame = pos.frames[f];
      const defTeam = pos.offense_team === 'OUR' ? 'OPP' : 'OUR';
      const defenders = frame.players.filter((pl) => pl.team === defTeam);
      // Exclude primary on-ball defender by looking at distance to the ball handler
      const bh = frame.players.find((pl) => pl.id === pos.ball_handler_id);
      const helpDefenders = bh
        ? defenders.filter((d) => Math.hypot(d.x - bh.x, d.y - bh.y) > 2.2)
        : defenders;

      for (const hd of helpDefenders) {
        const dZone = Math.hypot(hd.x - helpZoneX, hd.y - helpZoneY);
        if (dZone < bestTagDist) {
          bestTagDist = dZone;
          bestTagTimeMs = frame.t_ms;
        }
      }
    }

    const tagPassed = bestTagDist <= 2.35;
    results.push({
      ruleId: 'weakside-tag',
      ruleTitle: 'Weak-side Tag Rotation',
      possessionId: pos.id,
      possession: pos,
      passed: tagPassed,
      measuredValue: `${bestTagDist.toFixed(2)}m`,
      thresholdLabel: '≤ 2.35m from paint tag',
      detail: tagPassed
        ? `Help defender sealed the paint tag zone (${bestTagDist.toFixed(2)}m) during roller dive.`
        : `Late weak-side rotation left paint tag open by ${bestTagDist.toFixed(2)}m at ${(bestTagTimeMs / 1000).toFixed(1)}s.`,
      violationTimeMs: bestTagTimeMs,
    });
  }

  return results;
}

// ---- Executive Live Game-Plan Scorecard (Formula Scorecard Tab) ----
export function computeExecutiveScorecard(
  possessions: Possession[],
  teamCode = 'OUR'
): ExecutiveKpiResult[] {
  // 1. Hard Hedge Success Rate = (Turnovers + Missed Shots on Hard_Hedge) / Total Hard_Hedges
  const hedgePoss = possessions.filter(
    (p) => p.defensive_coverage === 'Hard_Hedge' && p.offense_team === 'OPP'
  );
  const allHedgeFallback =
    hedgePoss.length > 0 ? hedgePoss : possessions.filter((p) => p.defensive_coverage === 'Hard_Hedge');
  const hedgeSuccesses = allHedgeFallback.filter(
    (p) =>
      p.outcome === 'Turnover' || p.outcome === 'Missed_2PT' || p.outcome === 'Missed_3PT'
  );
  const hedgeRate =
    allHedgeFallback.length > 0 ? (hedgeSuccesses.length / allHedgeFallback.length) * 100 : 0;
  const hedgeStatus: FormulaStatus =
    hedgeRate >= 60 ? 'green' : hedgeRate >= 45 ? 'yellow' : 'red';

  // 2. Opponent Horns_Right PPP (Green <= 0.85, Yellow 0.86-1.05, Red > 1.05)
  const oppHorns = possessions.filter(
    (p) => p.offense_team === 'OPP' && p.detected_set === 'Horns_Right'
  );
  const oppHornsPts = oppHorns.reduce((s, p) => s + p.points, 0);
  const oppHornsPPP = oppHorns.length > 0 ? oppHornsPts / oppHorns.length : 0;
  const oppHornsStatus: FormulaStatus =
    oppHornsPPP <= 0.85 ? 'green' : oppHornsPPP <= 1.05 ? 'yellow' : 'red';

  // 3. Opponent #7 Going Right FG% (Green <= 40%, Yellow 41-55%, Red > 55%)
  const opp7RightAll = possessions.filter(
    (p) =>
      p.offense_team === 'OPP' &&
      p.ball_handler_id === 'opp-7' &&
      p.drive_direction === 'Right'
  );
  const opp7RightAtt = opp7RightAll.filter(
    (p) =>
      p.outcome === 'Made_2PT' ||
      p.outcome === 'Missed_2PT' ||
      p.outcome === 'Made_3PT' ||
      p.outcome === 'Missed_3PT'
  );
  const opp7RightMade = opp7RightAtt.filter(
    (p) => p.outcome === 'Made_2PT' || p.outcome === 'Made_3PT'
  );
  const opp7RightFg =
    opp7RightAtt.length > 0 ? (opp7RightMade.length / opp7RightAtt.length) * 100 : 0;
  const opp7RightStatus: FormulaStatus =
    opp7RightFg <= 40 ? 'green' : opp7RightFg <= 55 ? 'yellow' : 'red';

  // 4. Our Transition Efficiency (PPP) (Green >= 1.15, Yellow 0.95-1.14, Red < 0.95)
  const ourTrans = possessions.filter(
    (p) => p.offense_team === 'OUR' && p.detected_set === 'Transition'
  );
  const ourTransPts = ourTrans.reduce((s, p) => s + p.points, 0);
  const ourTransPPP = ourTrans.length > 0 ? ourTransPts / ourTrans.length : 0;
  const ourTransStatus: FormulaStatus =
    ourTransPPP >= 1.15 ? 'green' : ourTransPPP >= 0.95 ? 'yellow' : 'red';

  return [
    {
      id: 'kpi-hard-hedge-success',
      title: 'Hard Hedge Success Rate',
      subtitle: 'Turnovers + Missed Shots on OPP Hard Hedge',
      valueDisplay: `${hedgeRate.toFixed(1)}%`,
      rawValue: hedgeRate,
      status: hedgeStatus,
      statusLabel:
        hedgeStatus === 'green' ? 'GREEN' : hedgeStatus === 'yellow' ? 'YELLOW' : 'RED ALERT',
      thresholdSummary: 'Green ≥ 60% · Yellow 45–59% · Red < 45%',
      sampleSize: allHedgeFallback.length,
      matchingIds: allHedgeFallback.map((p) => p.id),
      formulaExpression: '(TOV + Missed Shots) / Total Hard_Hedge',
    },
    {
      id: 'kpi-opp-horns-right-ppp',
      title: 'Opponent Horns_Right PPP',
      subtitle: `${oppHornsPts} pts across ${oppHorns.length} OPP Horns Right trips`,
      valueDisplay: `${oppHornsPPP.toFixed(2)}`,
      rawValue: oppHornsPPP,
      status: oppHornsStatus,
      statusLabel:
        oppHornsStatus === 'green' ? 'GREEN' : oppHornsStatus === 'yellow' ? 'YELLOW' : 'RED ALERT',
      thresholdSummary: 'Green ≤ 0.85 · Yellow 0.86–1.05 · Red > 1.05',
      sampleSize: oppHorns.length,
      matchingIds: oppHorns.map((p) => p.id),
      formulaExpression: 'Total Points / Total OPP Horns_Right',
    },
    {
      id: 'kpi-opp7-right-fg',
      title: 'Opponent #7 Going Right FG%',
      subtitle: `${opp7RightMade.length}/${opp7RightAtt.length} FG when Devon Brooks drives right`,
      valueDisplay: `${opp7RightFg.toFixed(1)}%`,
      rawValue: opp7RightFg,
      status: opp7RightStatus,
      statusLabel:
        opp7RightStatus === 'green'
          ? 'GREEN'
          : opp7RightStatus === 'yellow'
          ? 'YELLOW'
          : 'RED ALERT',
      thresholdSummary: 'Green ≤ 40% · Yellow 41–55% · Red > 55%',
      sampleSize: opp7RightAll.length,
      matchingIds: opp7RightAll.map((p) => p.id),
      formulaExpression: 'Made Shots / Attempts (#7 Right)',
    },
    {
      id: 'kpi-our-transition-ppp',
      title: `${teamCode} Transition Efficiency (PPP)`,
      subtitle: `${ourTransPts} pts across ${ourTrans.length} fast-break possessions`,
      valueDisplay: `${ourTransPPP.toFixed(2)}`,
      rawValue: ourTransPPP,
      status: ourTransStatus,
      statusLabel:
        ourTransStatus === 'green' ? 'GREEN' : ourTransStatus === 'yellow' ? 'YELLOW' : 'RED ALERT',
      thresholdSummary: 'Green ≥ 1.15 · Yellow 0.95–1.14 · Red < 0.95',
      sampleSize: ourTrans.length,
      matchingIds: ourTrans.map((p) => p.id),
      formulaExpression: `Total Points / Total ${teamCode} Transition`,
    },
  ];
}

export function evaluateCustomFormula(
  formula: CustomFormula,
  possessions: Possession[],
  teamCode = 'OUR'
): ExecutiveKpiResult {
  const scoped = possessions.filter((p) => {
    if (p.offense_team !== formula.team) return false;
    if (formula.playerId !== 'ALL' && p.ball_handler_id !== formula.playerId) return false;
    if (formula.setFilter !== 'ALL' && p.detected_set !== formula.setFilter) return false;
    if (formula.coverageFilter !== 'ALL' && p.defensive_coverage !== formula.coverageFilter) {
      return false;
    }
    return true;
  });

  let rawValue = 0;
  let valueDisplay = '0';

  if (formula.metric === 'PPP') {
    const pts = scoped.reduce((s, p) => s + p.points, 0);
    rawValue = scoped.length > 0 ? pts / scoped.length : 0;
    valueDisplay = rawValue.toFixed(2);
  } else if (formula.metric === 'FG%') {
    const att = scoped.filter(
      (p) =>
        p.outcome === 'Made_2PT' ||
        p.outcome === 'Missed_2PT' ||
        p.outcome === 'Made_3PT' ||
        p.outcome === 'Missed_3PT'
    );
    const made = att.filter((p) => p.outcome === 'Made_2PT' || p.outcome === 'Made_3PT');
    rawValue = att.length > 0 ? (made.length / att.length) * 100 : 0;
    valueDisplay = `${rawValue.toFixed(1)}%`;
  } else if (formula.metric === 'Turnover %') {
    const tovs = scoped.filter((p) => p.outcome === 'Turnover');
    rawValue = scoped.length > 0 ? (tovs.length / scoped.length) * 100 : 0;
    valueDisplay = `${rawValue.toFixed(1)}%`;
  } else {
    rawValue = scoped.length;
    valueDisplay = String(rawValue);
  }

  let status: FormulaStatus = 'green';
  if (scoped.length > 0) {
    if (formula.alertDirection === 'above') {
      if (rawValue > formula.redThreshold) status = 'red';
      else if (rawValue > formula.redThreshold * 0.85) status = 'yellow';
    } else {
      if (rawValue < formula.redThreshold) status = 'red';
      else if (rawValue < formula.redThreshold * 1.15) status = 'yellow';
    }
  } else {
    status = 'yellow';
  }

  const playerObj = formula.playerId !== 'ALL' ? getPlayerById(formula.playerId) : null;
  const displayTeam = formula.team === 'OUR' ? teamCode : 'OPP';
  const scopeParts = [
    displayTeam,
    playerObj ? `#${playerObj.number}` : 'All Players',
    formula.setFilter !== 'ALL' ? formatSetLabel(formula.setFilter) : 'All Sets',
    formula.coverageFilter !== 'ALL' ? formatCoverageLabel(formula.coverageFilter) : 'All Cov',
  ];

  return {
    id: `custom-${formula.id}`,
    customId: formula.id,
    isCustom: true,
    title: formula.title,
    subtitle: scopeParts.join(' · '),
    valueDisplay,
    rawValue,
    status,
    statusLabel: status === 'green' ? 'GREEN' : status === 'yellow' ? 'WATCH' : 'RED ALERT',
    thresholdSummary: `Red Alert ${formula.alertDirection === 'above' ? '>' : '<'} ${formula.redThreshold}${
      formula.metric === 'FG%' || formula.metric === 'Turnover %' ? '%' : ''
    }`,
    sampleSize: scoped.length,
    matchingIds: scoped.map((p) => p.id),
    formulaExpression: `${formula.metric} (${scopeParts.join(' / ')})`,
  };
}

export interface PlayerDriveSplit {
  direction: DriveDirection;
  count: number;
  points: number;
  ppp: number;
  turnovers: number;
}

export function computePlayerDriveSplits(
  possessions: Possession[],
  playerId: string
): PlayerDriveSplit[] {
  const dirs: DriveDirection[] = ['Right', 'Left', 'Middle', 'None'];
  const scoped = possessions.filter((p) => p.ball_handler_id === playerId);

  return dirs
    .map((direction) => {
      const list = scoped.filter((p) => p.drive_direction === direction);
      const points = list.reduce((s, p) => s + p.points, 0);
      return {
        direction,
        count: list.length,
        points,
        ppp: list.length ? points / list.length : 0,
        turnovers: list.filter((p) => p.outcome === 'Turnover').length,
      };
    })
    .filter((d) => d.count > 0);
}

export interface ReadReactProfile {
  playerId: string;
  totalPossessions: number;
  totalPoints: number;
  overallPPP: number;
  driveLeftPct: number;
  driveRightPct: number;
  driveMiddlePct: number;
  coverageRows: CoverageBreakdownRow[];
}

export function computeReadReactProfile(
  possessions: Possession[],
  playerId: string
): ReadReactProfile {
  const scoped = possessions.filter((p) => p.ball_handler_id === playerId);
  const totalPoints = scoped.reduce((s, p) => s + p.points, 0);
  const leftCount = scoped.filter((p) => p.drive_direction === 'Left').length;
  const rightCount = scoped.filter((p) => p.drive_direction === 'Right').length;
  const midCount = scoped.filter((p) => p.drive_direction === 'Middle').length;
  const driveTotal = leftCount + rightCount + midCount || 1;
  const team = scoped[0]?.offense_team ?? 'OPP';

  return {
    playerId,
    totalPossessions: scoped.length,
    totalPoints,
    overallPPP: scoped.length > 0 ? totalPoints / scoped.length : 0,
    driveLeftPct: (leftCount / driveTotal) * 100,
    driveRightPct: (rightCount / driveTotal) * 100,
    driveMiddlePct: (midCount / driveTotal) * 100,
    coverageRows: computeCoverageBreakdown(scoped, team),
  };
}
