import {
  OpponentTeamProfile,
  PositionDefinition,
  Possession,
  TeamPlayerProfile,
} from '../types/aureon';
import {
  DEFAULT_POSITIONS,
  evaluatePlayerBenchmarks,
  getPrimaryPosition,
  resolvePositionDef,
} from './benchmarks';

export type PortalAlertTone = 'red' | 'gold' | 'emerald' | 'blue';

export interface PortalTacticalAlert {
  id: string;
  label: string;
  detail: string;
  tone: PortalAlertTone;
}

/**
 * Converts height in centimeters to imperial feet/inches string (e.g., 196cm -> 6'5").
 */
export function formatHeightImperial(heightCm: number): string {
  const totalInches = Math.round(heightCm / 2.54);
  const feet = Math.floor(totalInches / 12);
  const inches = totalInches % 12;
  return `${feet}'${inches}"`;
}

/**
 * Builds deterministic, player-readable defensive matchup directives
 * derived from dominant hand, position-relative benchmarks, and tactical tags.
 */
export function buildMatchupAlerts(
  player: TeamPlayerProfile,
  positions: PositionDefinition[] = DEFAULT_POSITIONS
): PortalTacticalAlert[] {
  const alerts: PortalTacticalAlert[] = [];
  const badges = evaluatePlayerBenchmarks(player, positions);
  const posDef = resolvePositionDef(getPrimaryPosition(player), positions);
  const ftBadge = badges.find((b) => b.metric === 'FT%');
  const threeBadge = badges.find((b) => b.metric === '3P%');
  const fgBadge = badges.find((b) => b.metric === 'FG%');
  const tags = new Set(player.tags);

  // 1. Directional Hand Directive
  if (player.dominantHand === 'Left' || tags.has('Leftie')) {
    alerts.push({
      id: 'hand-left',
      label: 'Force Right',
      detail: 'Left-hand dominant — shade hip left & sit on strong-hand drives.',
      tone: 'blue',
    });
  } else if (player.dominantHand === 'Right') {
    alerts.push({
      id: 'hand-right',
      label: 'Force Left',
      detail: 'Right-hand dominant — deny middle & push weak-hand baseline.',
      tone: 'blue',
    });
  } else {
    alerts.push({
      id: 'hand-ambi',
      label: 'Square Up',
      detail: 'Ambidextrous finisher — keep chest centered & avoid reaching.',
      tone: 'gold',
    });
  }

  // 2. Perimeter / Closeout Alert (position-weighted 3P%)
  if (tags.has('Elite Shooter') || threeBadge?.grade === 'emerald') {
    alerts.push({
      id: 'closeout-hard',
      label: 'Close Out Hard',
      detail: `${player.stats.threePct.toFixed(0)}% 3PT (${posDef.code} elite) — high hand, zero catch-and-shoot space.`,
      tone: 'red',
    });
  } else if (tags.has('Non-Shooter') || threeBadge?.grade === 'red') {
    alerts.push({
      id: 'go-under',
      label: 'Go Under / Dare 3',
      detail: `${player.stats.threePct.toFixed(0)}% 3PT (${posDef.code} low) — plug gaps & help on rim drives.`,
      tone: 'emerald',
    });
  } else {
    alerts.push({
      id: 'contest-pop',
      label: 'Controlled Closeout',
      detail: `${player.stats.threePct.toFixed(0)}% 3PT — short closeout, stay ready to contain drive.`,
      tone: 'gold',
    });
  }

  // 3. Position-Weighted FT% Late-Game Alert
  if (tags.has('Poor FT') || ftBadge?.grade === 'red') {
    alerts.push({
      id: 'foul-target',
      label: 'Foul Target Late',
      detail: `${player.stats.ftPct.toFixed(0)}% FT (below ${posDef.code} ${posDef.thresholds.ftRedMax}% floor) — no easy layups.`,
      tone: 'red',
    });
  }

  // 4. Efficiency / Finishing / Slasher Alerts
  if (tags.has('Bad Slasher')) {
    alerts.push({
      id: 'contain-runout',
      label: 'Run Off Line',
      detail: 'Struggles attacking closeouts — chase off 3PT line into help.',
      tone: 'emerald',
    });
  } else if (fgBadge?.grade === 'emerald') {
    alerts.push({
      id: 'no-paint',
      label: 'Protect Paint',
      detail: `${player.stats.fgPct.toFixed(0)}% FG (${posDef.code} high efficiency) — wall up early in lane.`,
      tone: 'red',
    });
  }

  // 5. Defensive / Physicality Tags
  if (tags.has('Rim Protector')) {
    alerts.push({
      id: 'rim-protector',
      label: 'Shot Fake / Kick',
      detail: 'Active rim protector — stay vertical & use pump fakes or dump-offs.',
      tone: 'gold',
    });
  }
  if (tags.has('Foul Prone')) {
    alerts.push({
      id: 'attack-body',
      label: 'Attack Early',
      detail: 'Tends to pick up early fouls — initiate contact downhill.',
      tone: 'emerald',
    });
  }
  if (tags.has('Switchable')) {
    alerts.push({
      id: 'switchable',
      label: 'Moves Feet Well',
      detail: 'Switchable defender — look for quick ball reversals or slip actions.',
      tone: 'gold',
    });
  }

  // 6. Playmaking check (AST >= 4.5 or high turnover risk)
  if (player.stats.ast >= 4.5) {
    alerts.push({
      id: 'primary-creator',
      label: 'Tag Roll / Gaps',
      detail: `${player.stats.ast.toFixed(1)} APG primary creator — blow up first pass & show on screens.`,
      tone: 'red',
    });
  }

  return alerts.slice(0, 6);
}

/**
 * Selects the top 5–8 most relevant tagged scouting clips for a player matchup.
 * Direct ball-handler clips are prioritized first (real YouTube timestamp clips boosted),
 * then supplemented with opponent possessions if fewer than 5 direct clips exist.
 */
export function selectPortalMatchupClips({
  player,
  possessions,
  binClipIds,
  maxClips = 8,
  minTarget = 5,
}: {
  player: TeamPlayerProfile | null;
  possessions: Possession[];
  binClipIds?: string[];
  maxClips?: number;
  minTarget?: number;
}): { clips: Possession[]; directCount: number; source: 'bin' | 'player' | 'team' } {
  // Bin-scoped portal link
  if (binClipIds && binClipIds.length > 0) {
    const posMap = new Map(possessions.map((p) => [p.id, p]));
    const resolved = binClipIds
      .map((id) => posMap.get(id))
      .filter((p): p is Possession => Boolean(p))
      .slice(0, maxClips);
    if (resolved.length > 0) {
      return { clips: resolved, directCount: resolved.length, source: 'bin' };
    }
  }

  const scoreClip = (p: Possession): number => {
    let score = 0;
    if (p.video_id && typeof p.video_start_sec === 'number') score += 50;
    if (p.points >= 2) score += 12;
    if (p.outcome === 'Turnover') score += 10;
    if (p.detected_set === 'Spain_PnR' || p.detected_set === 'Empty_Corner') score += 6;
    if (p.actions && p.actions.length > 0) score += Math.min(8, p.actions.length * 2);
    return score;
  };

  if (player) {
    const trackId = player.linkedTrackingId;
    const direct = trackId
      ? possessions
          .filter((p) => p.ball_handler_id === trackId)
          .sort((a, b) => scoreClip(b) - scoreClip(a))
      : [];

    if (direct.length >= minTarget) {
      return {
        clips: direct.slice(0, maxClips),
        directCount: Math.min(direct.length, maxClips),
        source: 'player',
      };
    }

    // Pad bench / non-primary ball-handlers with opponent key actions up to minTarget
    const directIds = new Set(direct.map((p) => p.id));
    const oppFallback = possessions
      .filter((p) => p.offense_team === 'OPP' && !directIds.has(p.id))
      .sort((a, b) => scoreClip(b) - scoreClip(a));

    const combined = [...direct, ...oppFallback].slice(0, Math.max(minTarget, direct.length));
    return {
      clips: combined.slice(0, maxClips),
      directCount: direct.length,
      source: direct.length > 0 ? 'player' : 'team',
    };
  }

  const oppAll = possessions
    .filter((p) => p.offense_team === 'OPP')
    .sort((a, b) => scoreClip(b) - scoreClip(a))
    .slice(0, maxClips);

  return { clips: oppAll, directCount: 0, source: 'team' };
}

/**
 * Builds a clean, shareable read-only Player Portal URL preserving current origin/path.
 */
export function buildPlayerPortalUrl({
  teamId,
  playerId,
  binId,
}: {
  teamId: string;
  playerId?: string;
  binId?: string;
}): string {
  const base =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}`
      : 'https://aureoncoach.app/';
  const params = new URLSearchParams();
  params.set('portal', 'true');
  params.set('team', teamId);
  if (playerId) params.set('player', playerId);
  if (binId) params.set('bin', binId);
  return `${base}?${params.toString()}`;
}

export function resolveOpponentForPlayer(
  player: TeamPlayerProfile | null,
  opponents: OpponentTeamProfile[]
): OpponentTeamProfile | null {
  if (!player) return opponents[0] ?? null;
  return opponents.find((o) => o.id === player.squadId) ?? opponents[0] ?? null;
}
