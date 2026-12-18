import {
  DefensiveCoverage,
  DriveDirection,
  Frame,
  PlayerCoord,
  Possession,
  PossessionAction,
  PossessionOutcome,
  RosterPlayer,
  TeamAccount,
} from '../types/aureon';

export const ACTION_CATALOG = [
  'Zoom',
  'Pin_Down',
  'Ghost_Screen',
  'Spain',
  'Stagger',
  'Flare',
  'DHO',
  'Empty_PnR',
] as const;

export const COURT_LENGTH_M = 28;
export const COURT_WIDTH_M = 15;
export const LEFT_HOOP = { x: 1.575, y: 7.5 };
export const RIGHT_HOOP = { x: 26.425, y: 7.5 };

export const ROSTER_OUR: RosterPlayer[] = [
  { id: 'our-4', number: 4, name: 'Luka Vance', team: 'OUR', position: 'PG', scoutingTag: 'Primary PnR Creator' },
  { id: 'our-9', number: 9, name: 'Mateo Soler', team: 'OUR', position: 'SG', scoutingTag: 'Movement Shooter' },
  { id: 'our-11', number: 11, name: 'Jonas Berg', team: 'OUR', position: 'SF', scoutingTag: 'Weakside Wing / Slash' },
  { id: 'our-23', number: 23, name: 'Darius Cole', team: 'OUR', position: 'PF', scoutingTag: 'Stretch Four / Switch' },
  { id: 'our-34', number: 34, name: 'Nikola Radic', team: 'OUR', position: 'C', scoutingTag: 'Rim Anchor / Hard Hedge' },
];

export const ROSTER_OPP: RosterPlayer[] = [
  { id: 'opp-8', number: 8, name: 'Marko Petrovic', team: 'OPP', position: 'PG', scoutingTag: 'Primary PnR Ball-Handler' },
  { id: 'opp-7', number: 7, name: 'Devon Brooks', team: 'OPP', position: 'SG', scoutingTag: 'Strong Right-Hand Driver' },
  { id: 'opp-12', number: 12, name: 'Henrik Lind', team: 'OPP', position: 'SF', scoutingTag: 'Corner 3 Specialist' },
  { id: 'opp-15', number: 15, name: 'Tomas Silva', team: 'OPP', position: 'PF', scoutingTag: 'Pop / Short-Roll Big' },
  { id: 'opp-44', number: 44, name: 'Viktor Koval', team: 'OPP', position: 'C', scoutingTag: 'Vertical Screener' },
];

export const ALL_PLAYERS: RosterPlayer[] = [...ROSTER_OUR, ...ROSTER_OPP];

export const DEFAULT_TEAM_ACCOUNTS: TeamAccount[] = [
  {
    id: 'team-lbn',
    name: 'Lebanon National Team',
    code: 'LBN',
    primaryColor: '#EF4444',
    secondaryColor: '#FFFFFF',
    coachName: 'Coach Jad Khoury',
    createdAt: '2026-12-01T08:00:00Z',
  },
  {
    id: 'team-dcp',
    name: 'Demo Club Pro',
    code: 'DCP',
    primaryColor: '#26B6B1',
    secondaryColor: '#FFFFFF',
    coachName: 'Coach Marco Silva',
    createdAt: '2026-12-05T08:00:00Z',
  },
];

export const GAME_META = {
  oppTeamName: 'Valkyrie Belgrade',
  oppTeamCode: 'VLK',
  competition: 'FIBA Champions Cup · Round 14',
  venue: 'Main Arena · Court 1',
  dateLabel: '18 Dec 2026',
};

// Deterministic Mulberry32 PRNG — zero Math.random() calls
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Vec2 {
  x: number;
  y: number;
}

type SetName = 'Horns_Right' | 'Spain_PnR' | 'Delay_Split' | 'Empty_Corner' | 'Transition';

interface PossessionBlueprint {
  period: number;
  game_clock_ms: number;
  shot_clock_ms: number;
  offense_team: 'OUR' | 'OPP';
  detected_set: SetName;
  ai_suggested_set: string;
  defensive_coverage: DefensiveCoverage;
  ball_handler_id: string;
  drive_direction: DriveDirection;
  outcome: PossessionOutcome;
  points: number;
  targetHedgeM?: number;
}

// 45 curated realistic FIBA possessions across 4 periods
const BLUEPRINTS: PossessionBlueprint[] = [
  // PERIOD 1 (11 possessions)
  { period: 1, game_clock_ms: 582000, shot_clock_ms: 14200, offense_team: 'OUR', detected_set: 'Horns_Right', ai_suggested_set: 'Horns_Right (Short Roll)', defensive_coverage: 'Drop', ball_handler_id: 'our-4', drive_direction: 'Right', outcome: 'Made_2PT', points: 2 },
  { period: 1, game_clock_ms: 549000, shot_clock_ms: 12600, offense_team: 'OPP', detected_set: 'Spain_PnR', ai_suggested_set: 'Hard_Hedge + Tag Roller', defensive_coverage: 'Hard_Hedge', ball_handler_id: 'opp-8', drive_direction: 'Middle', outcome: 'Missed_3PT', points: 0, targetHedgeM: 0.94 },
  { period: 1, game_clock_ms: 518000, shot_clock_ms: 19400, offense_team: 'OUR', detected_set: 'Transition', ai_suggested_set: 'Early Drag Screen', defensive_coverage: 'Switch', ball_handler_id: 'our-4', drive_direction: 'Middle', outcome: 'Made_3PT', points: 3 },
  { period: 1, game_clock_ms: 484000, shot_clock_ms: 11200, offense_team: 'OPP', detected_set: 'Empty_Corner', ai_suggested_set: 'ICE Side PnR (Force Left)', defensive_coverage: 'Drop', ball_handler_id: 'opp-7', drive_direction: 'Right', outcome: 'Made_2PT', points: 2 },
  { period: 1, game_clock_ms: 446000, shot_clock_ms: 9800, offense_team: 'OUR', detected_set: 'Delay_Split', ai_suggested_set: 'Delay_Split Backdoor', defensive_coverage: 'Switch', ball_handler_id: 'our-9', drive_direction: 'Left', outcome: 'Missed_2PT', points: 0 },
  { period: 1, game_clock_ms: 405000, shot_clock_ms: 13500, offense_team: 'OPP', detected_set: 'Horns_Right', ai_suggested_set: 'Hard_Hedge High Elbow', defensive_coverage: 'Hard_Hedge', ball_handler_id: 'opp-8', drive_direction: 'Right', outcome: 'Turnover', points: 0, targetHedgeM: 0.86 },
  { period: 1, game_clock_ms: 368000, shot_clock_ms: 20100, offense_team: 'OUR', detected_set: 'Transition', ai_suggested_set: 'Hit-Ahead Wing Attack', defensive_coverage: 'Drop', ball_handler_id: 'our-11', drive_direction: 'Right', outcome: 'Made_2PT', points: 2 },
  { period: 1, game_clock_ms: 325000, shot_clock_ms: 10400, offense_team: 'OPP', detected_set: 'Empty_Corner', ai_suggested_set: 'ICE Side PnR (Deny Right)', defensive_coverage: 'ICE', ball_handler_id: 'opp-7', drive_direction: 'Left', outcome: 'Missed_2PT', points: 0 },
  { period: 1, game_clock_ms: 281000, shot_clock_ms: 8200, offense_team: 'OUR', detected_set: 'Spain_PnR', ai_suggested_set: 'Spain_PnR Lob Counter', defensive_coverage: 'Hard_Hedge', ball_handler_id: 'our-4', drive_direction: 'Middle', outcome: 'Made_2PT', points: 2, targetHedgeM: 1.12 },
  { period: 1, game_clock_ms: 229000, shot_clock_ms: 14900, offense_team: 'OPP', detected_set: 'Delay_Split', ai_suggested_set: 'Top-Lock Split Cut', defensive_coverage: 'Switch', ball_handler_id: 'opp-8', drive_direction: 'None', outcome: 'Made_3PT', points: 3 },
  { period: 1, game_clock_ms: 162000, shot_clock_ms: 6800, offense_team: 'OUR', detected_set: 'Empty_Corner', ai_suggested_set: 'Empty_Corner Reject', defensive_coverage: 'ICE', ball_handler_id: 'our-4', drive_direction: 'Left', outcome: 'Foul', points: 2 },

  // PERIOD 2 (11 possessions)
  { period: 2, game_clock_ms: 576000, shot_clock_ms: 13100, offense_team: 'OPP', detected_set: 'Horns_Right', ai_suggested_set: 'ICE Right Elbow (#7)', defensive_coverage: 'Switch', ball_handler_id: 'opp-7', drive_direction: 'Right', outcome: 'Made_2PT', points: 2 },
  { period: 2, game_clock_ms: 538000, shot_clock_ms: 11400, offense_team: 'OUR', detected_set: 'Spain_PnR', ai_suggested_set: 'Spain_PnR Popper 3', defensive_coverage: 'Drop', ball_handler_id: 'our-4', drive_direction: 'Middle', outcome: 'Made_3PT', points: 3 },
  { period: 2, game_clock_ms: 497000, shot_clock_ms: 12000, offense_team: 'OPP', detected_set: 'Spain_PnR', ai_suggested_set: 'Blitz High Screen', defensive_coverage: 'Blitz', ball_handler_id: 'opp-8', drive_direction: 'Right', outcome: 'Turnover', points: 0, targetHedgeM: 0.79 },
  { period: 2, game_clock_ms: 454000, shot_clock_ms: 18600, offense_team: 'OUR', detected_set: 'Transition', ai_suggested_set: 'Trailer Pick-and-Pop', defensive_coverage: 'Drop', ball_handler_id: 'our-4', drive_direction: 'Left', outcome: 'Missed_3PT', points: 0 },
  { period: 2, game_clock_ms: 412000, shot_clock_ms: 16400, offense_team: 'OPP', detected_set: 'Transition', ai_suggested_set: 'Load Right Lane (#7)', defensive_coverage: 'Drop', ball_handler_id: 'opp-7', drive_direction: 'Right', outcome: 'Foul', points: 2 },
  { period: 2, game_clock_ms: 365000, shot_clock_ms: 9500, offense_team: 'OUR', detected_set: 'Horns_Right', ai_suggested_set: 'Horns_Right Flare', defensive_coverage: 'Hard_Hedge', ball_handler_id: 'our-9', drive_direction: 'Right', outcome: 'Made_3PT', points: 3, targetHedgeM: 1.08 },
  { period: 2, game_clock_ms: 319000, shot_clock_ms: 11800, offense_team: 'OPP', detected_set: 'Spain_PnR', ai_suggested_set: 'Hard_Hedge <= 1.1m', defensive_coverage: 'Drop', ball_handler_id: 'opp-8', drive_direction: 'Middle', outcome: 'Made_2PT', points: 2 },
  { period: 2, game_clock_ms: 274000, shot_clock_ms: 10200, offense_team: 'OUR', detected_set: 'Delay_Split', ai_suggested_set: 'Delay_Split Slip', defensive_coverage: 'Switch', ball_handler_id: 'our-23', drive_direction: 'None', outcome: 'Made_2PT', points: 2 },
  { period: 2, game_clock_ms: 221000, shot_clock_ms: 8800, offense_team: 'OPP', detected_set: 'Empty_Corner', ai_suggested_set: 'ICE Force Left Hand', defensive_coverage: 'ICE', ball_handler_id: 'opp-7', drive_direction: 'Left', outcome: 'Turnover', points: 0 },
  { period: 2, game_clock_ms: 173000, shot_clock_ms: 7400, offense_team: 'OUR', detected_set: 'Empty_Corner', ai_suggested_set: 'Empty_Corner Pocket', defensive_coverage: 'Hard_Hedge', ball_handler_id: 'our-4', drive_direction: 'Right', outcome: 'Turnover', points: 0, targetHedgeM: 0.91 },
  { period: 2, game_clock_ms: 118000, shot_clock_ms: 5200, offense_team: 'OPP', detected_set: 'Horns_Right', ai_suggested_set: 'Hard_Hedge + Recover', defensive_coverage: 'Hard_Hedge', ball_handler_id: 'opp-8', drive_direction: 'Left', outcome: 'Missed_2PT', points: 0, targetHedgeM: 1.04 },

  // PERIOD 3 (12 possessions)
  { period: 3, game_clock_ms: 584000, shot_clock_ms: 15000, offense_team: 'OUR', detected_set: 'Spain_PnR', ai_suggested_set: 'Spain_PnR Skip Corner', defensive_coverage: 'Switch', ball_handler_id: 'our-4', drive_direction: 'Right', outcome: 'Made_3PT', points: 3 },
  { period: 3, game_clock_ms: 542000, shot_clock_ms: 12900, offense_team: 'OPP', detected_set: 'Empty_Corner', ai_suggested_set: 'ICE + Nail Help (#7)', defensive_coverage: 'Drop', ball_handler_id: 'opp-7', drive_direction: 'Right', outcome: 'Made_2PT', points: 2 },
  { period: 3, game_clock_ms: 501000, shot_clock_ms: 11100, offense_team: 'OUR', detected_set: 'Delay_Split', ai_suggested_set: 'Delay_Split Curl', defensive_coverage: 'Drop', ball_handler_id: 'our-9', drive_direction: 'Right', outcome: 'Made_2PT', points: 2 },
  { period: 3, game_clock_ms: 461000, shot_clock_ms: 13800, offense_team: 'OPP', detected_set: 'Spain_PnR', ai_suggested_set: 'Hard_Hedge High Show', defensive_coverage: 'Hard_Hedge', ball_handler_id: 'opp-8', drive_direction: 'Middle', outcome: 'Missed_2PT', points: 0, targetHedgeM: 0.98 },
  { period: 3, game_clock_ms: 422000, shot_clock_ms: 19800, offense_team: 'OUR', detected_set: 'Transition', ai_suggested_set: 'Pitch-Ahead Corner 3', defensive_coverage: 'Switch', ball_handler_id: 'our-11', drive_direction: 'Left', outcome: 'Made_3PT', points: 3 },
  { period: 3, game_clock_ms: 379000, shot_clock_ms: 10900, offense_team: 'OPP', detected_set: 'Horns_Right', ai_suggested_set: 'Blitz #8 Off Elbow', defensive_coverage: 'Blitz', ball_handler_id: 'opp-8', drive_direction: 'Right', outcome: 'Missed_3PT', points: 0, targetHedgeM: 0.84 },
  { period: 3, game_clock_ms: 334000, shot_clock_ms: 8600, offense_team: 'OUR', detected_set: 'Horns_Right', ai_suggested_set: 'Horns_Right Twist', defensive_coverage: 'Switch', ball_handler_id: 'our-4', drive_direction: 'Left', outcome: 'Missed_2PT', points: 0 },
  { period: 3, game_clock_ms: 288000, shot_clock_ms: 17100, offense_team: 'OPP', detected_set: 'Transition', ai_suggested_set: 'Wall Paint Early', defensive_coverage: 'Drop', ball_handler_id: 'opp-7', drive_direction: 'Right', outcome: 'Made_2PT', points: 2 },
  { period: 3, game_clock_ms: 241000, shot_clock_ms: 9200, offense_team: 'OUR', detected_set: 'Empty_Corner', ai_suggested_set: 'Empty_Corner Snake', defensive_coverage: 'ICE', ball_handler_id: 'our-4', drive_direction: 'Middle', outcome: 'Made_2PT', points: 2 },
  { period: 3, game_clock_ms: 196000, shot_clock_ms: 12400, offense_team: 'OPP', detected_set: 'Delay_Split', ai_suggested_set: 'Switch All Perimeter', defensive_coverage: 'Switch', ball_handler_id: 'opp-12', drive_direction: 'None', outcome: 'Missed_3PT', points: 0 },
  { period: 3, game_clock_ms: 147000, shot_clock_ms: 10100, offense_team: 'OUR', detected_set: 'Spain_PnR', ai_suggested_set: 'Spain_PnR Short Roll', defensive_coverage: 'Hard_Hedge', ball_handler_id: 'our-4', drive_direction: 'Right', outcome: 'Missed_3PT', points: 0, targetHedgeM: 1.15 },
  { period: 3, game_clock_ms: 89000, shot_clock_ms: 6100, offense_team: 'OPP', detected_set: 'Empty_Corner', ai_suggested_set: 'ICE Baseline Trap (#7)', defensive_coverage: 'ICE', ball_handler_id: 'opp-7', drive_direction: 'Left', outcome: 'Missed_2PT', points: 0 },

  // PERIOD 4 (11 possessions)
  { period: 4, game_clock_ms: 571000, shot_clock_ms: 13600, offense_team: 'OUR', detected_set: 'Horns_Right', ai_suggested_set: 'Horns_Right Dive', defensive_coverage: 'Drop', ball_handler_id: 'our-4', drive_direction: 'Right', outcome: 'Made_2PT', points: 2 },
  { period: 4, game_clock_ms: 526000, shot_clock_ms: 11700, offense_team: 'OPP', detected_set: 'Spain_PnR', ai_suggested_set: 'Hard_Hedge <= 1.0m', defensive_coverage: 'Hard_Hedge', ball_handler_id: 'opp-8', drive_direction: 'Middle', outcome: 'Turnover', points: 0, targetHedgeM: 0.88 },
  { period: 4, game_clock_ms: 482000, shot_clock_ms: 18900, offense_team: 'OUR', detected_set: 'Transition', ai_suggested_set: 'Secondary Drag 3', defensive_coverage: 'Drop', ball_handler_id: 'our-9', drive_direction: 'None', outcome: 'Made_3PT', points: 3 },
  { period: 4, game_clock_ms: 434000, shot_clock_ms: 10500, offense_team: 'OPP', detected_set: 'Horns_Right', ai_suggested_set: 'ICE Right Elbow (#7)', defensive_coverage: 'Switch', ball_handler_id: 'opp-7', drive_direction: 'Right', outcome: 'Made_2PT', points: 2 },
  { period: 4, game_clock_ms: 386000, shot_clock_ms: 9100, offense_team: 'OUR', detected_set: 'Delay_Split', ai_suggested_set: 'Delay_Split Ghost', defensive_coverage: 'Switch', ball_handler_id: 'our-4', drive_direction: 'Left', outcome: 'Foul', points: 2 },
  { period: 4, game_clock_ms: 332000, shot_clock_ms: 12200, offense_team: 'OPP', detected_set: 'Spain_PnR', ai_suggested_set: 'Hard_Hedge High Show', defensive_coverage: 'Drop', ball_handler_id: 'opp-8', drive_direction: 'Middle', outcome: 'Made_3PT', points: 3 },
  { period: 4, game_clock_ms: 279000, shot_clock_ms: 8400, offense_team: 'OUR', detected_set: 'Empty_Corner', ai_suggested_set: 'Empty_Corner Iso Split', defensive_coverage: 'Blitz', ball_handler_id: 'our-4', drive_direction: 'Right', outcome: 'Turnover', points: 0, targetHedgeM: 0.92 },
  { period: 4, game_clock_ms: 224000, shot_clock_ms: 11300, offense_team: 'OPP', detected_set: 'Empty_Corner', ai_suggested_set: 'ICE Force Left (#7)', defensive_coverage: 'ICE', ball_handler_id: 'opp-7', drive_direction: 'Left', outcome: 'Missed_2PT', points: 0 },
  { period: 4, game_clock_ms: 165000, shot_clock_ms: 9700, offense_team: 'OUR', detected_set: 'Spain_PnR', ai_suggested_set: 'Spain_PnR Pocket Lob', defensive_coverage: 'Hard_Hedge', ball_handler_id: 'our-4', drive_direction: 'Middle', outcome: 'Made_2PT', points: 2, targetHedgeM: 1.09 },
  { period: 4, game_clock_ms: 102000, shot_clock_ms: 7800, offense_team: 'OPP', detected_set: 'Horns_Right', ai_suggested_set: 'Blitz + X-Out Corners', defensive_coverage: 'Blitz', ball_handler_id: 'opp-8', drive_direction: 'Right', outcome: 'Turnover', points: 0, targetHedgeM: 0.81 },
  { period: 4, game_clock_ms: 38000, shot_clock_ms: 4600, offense_team: 'OUR', detected_set: 'Horns_Right', ai_suggested_set: 'Clock-Drain High PnR', defensive_coverage: 'Hard_Hedge', ball_handler_id: 'our-4', drive_direction: 'Right', outcome: 'Made_2PT', points: 2, targetHedgeM: 1.18 },
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

// Smooth piecewise Catmull-Rom / cubic interpolation through waypoints
function samplePath(waypoints: Vec2[], progress: number): Vec2 {
  const n = waypoints.length;
  if (n === 0) return { x: 14, y: 7.5 };
  if (n === 1) return waypoints[0];
  const scaled = clamp(progress, 0, 1) * (n - 1);
  const idx = Math.min(Math.floor(scaled), n - 2);
  const localT = scaled - idx;

  const p0 = waypoints[Math.max(0, idx - 1)];
  const p1 = waypoints[idx];
  const p2 = waypoints[idx + 1];
  const p3 = waypoints[Math.min(n - 1, idx + 2)];

  const t2 = localT * localT;
  const t3 = t2 * localT;

  const x =
    0.5 *
    (2 * p1.x +
      (-p0.x + p2.x) * localT +
      (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
      (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
  const y =
    0.5 *
    (2 * p1.y +
      (-p0.y + p2.y) * localT +
      (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
      (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);

  return {
    x: clamp(x, 0.45, COURT_LENGTH_M - 0.45),
    y: clamp(y, 0.45, COURT_WIDTH_M - 0.45),
  };
}

interface CanonicalPaths {
  // 5 offensive roles: [0]=BallHandler, [1]=SecondaryGuard/Wing, [2]=CornerWing, [3]=PF, [4]=Screener/C
  offense: Vec2[][];
  // Which offense index finishes/shoots (0..4)
  shooterIdx: number;
  // Pass frame ratio (optional, null if ball-handler finishes)
  passAt?: number;
}

function buildCanonicalOffense(bp: PossessionBlueprint, rng: () => number): CanonicalPaths {
  const jitter = () => (rng() - 0.5) * 0.45;
  const isThree = bp.outcome === 'Made_3PT' || bp.outcome === 'Missed_3PT';
  const dirSign = bp.drive_direction === 'Left' ? -1 : 1; // +1 = right-hand side (+y when attacking right)

  switch (bp.detected_set) {
    case 'Horns_Right': {
      const driveY = bp.drive_direction === 'Left' ? 4.3 : 10.6;
      const finishPt = isThree
        ? { x: 19.6 + jitter(), y: 7.5 + dirSign * 3.1 }
        : { x: 24.7 + jitter(), y: 7.5 + dirSign * 1.4 };
      return {
        offense: [
          // Ball handler
          [
            { x: 17.8, y: 7.5 },
            { x: 19.5, y: 7.5 + dirSign * 1.4 },
            { x: 21.8, y: driveY },
            { x: 23.6, y: 7.5 + dirSign * 2.1 },
            finishPt,
          ],
          // Wing opposite
          [
            { x: 25.8, y: 1.2 },
            { x: 24.4, y: 1.5 },
            { x: 22.8, y: 2.1 },
            { x: 21.5, y: 2.6 },
            { x: 21.2, y: 2.8 },
          ],
          // Strong corner
          [
            { x: 26.2, y: 13.8 },
            { x: 26.1, y: 13.9 },
            { x: 25.8, y: 13.8 },
            { x: 25.2, y: 13.6 },
            { x: 24.9, y: 13.4 },
          ],
          // Left elbow big (PF) lifts to slot
          [
            { x: 21.9, y: 5.1 },
            { x: 21.4, y: 4.8 },
            { x: 20.1, y: 4.5 },
            { x: 19.3, y: 5.1 },
            { x: 19.4, y: 5.6 },
          ],
          // Right elbow screener (C) screens and rolls
          [
            { x: 21.9, y: 9.8 },
            { x: 21.3, y: 9.4 },
            { x: 22.3, y: 8.6 },
            { x: 24.2, y: 7.9 },
            { x: 25.3, y: 7.5 },
          ],
        ],
        shooterIdx: isThree && bp.outcome === 'Made_3PT' && bp.offense_team === 'OUR' ? 3 : 0,
        passAt: isThree && bp.outcome === 'Made_3PT' && bp.offense_team === 'OUR' ? 0.68 : undefined,
      };
    }

    case 'Spain_PnR': {
      const popShooter = isThree;
      return {
        offense: [
          // Ball handler
          [
            { x: 17.6, y: 8.4 },
            { x: 19.2, y: 8.3 },
            { x: 21.1, y: 7.8 },
            { x: 23.2, y: 7.1 + jitter() },
            { x: 24.4, y: 6.9 + jitter() },
          ],
          // Back-screener (SG) starts inside key, sets back-screen, pops to 3PT arc
          [
            { x: 23.4, y: 5.6 },
            { x: 23.1, y: 6.8 },
            { x: 22.5, y: 7.4 },
            { x: 20.6, y: 7.6 },
            { x: 19.2, y: 7.9 + jitter() },
          ],
          // Corner spacer
          [
            { x: 26.2, y: 13.8 },
            { x: 26.1, y: 13.9 },
            { x: 25.9, y: 13.9 },
            { x: 25.8, y: 13.7 },
            { x: 25.5, y: 13.5 },
          ],
          // Weakside wing spacer
          [
            { x: 25.6, y: 1.3 },
            { x: 24.8, y: 1.4 },
            { x: 23.9, y: 1.6 },
            { x: 23.2, y: 1.8 },
            { x: 22.9, y: 1.9 },
          ],
          // High screener (C) dives hard through Spain back-screen to rim
          [
            { x: 20.4, y: 7.7 },
            { x: 20.2, y: 8.0 },
            { x: 22.1, y: 7.7 },
            { x: 24.3, y: 7.5 },
            { x: 25.5, y: 7.5 },
          ],
        ],
        shooterIdx: popShooter ? 1 : bp.outcome === 'Made_2PT' ? 4 : 0,
        passAt: popShooter ? 0.66 : bp.outcome === 'Made_2PT' ? 0.64 : undefined,
      };
    }

    case 'Delay_Split': {
      return {
        offense: [
          // Ball handler initiates to top big then splits weakside
          [
            { x: 18.2, y: 10.6 },
            { x: 19.7, y: 11.4 },
            { x: 21.8, y: 11.8 },
            { x: 23.4, y: 9.8 },
            { x: 24.4, y: 8.3 + jitter() },
          ],
          // Split cutter curling off the wing screen
          [
            { x: 24.2, y: 13.2 },
            { x: 22.6, y: 12.1 },
            { x: 20.8, y: 10.8 },
            { x: 20.2, y: 9.2 },
            { x: 21.8, y: 8.8 },
          ],
          // Weakside corner
          [
            { x: 26.2, y: 1.2 },
            { x: 25.5, y: 1.3 },
            { x: 24.4, y: 1.5 },
            { x: 22.5, y: 1.9 },
            { x: 21.4, y: 2.3 },
          ],
          // Weakside slot
          [
            { x: 20.6, y: 3.4 },
            { x: 21.4, y: 3.1 },
            { x: 22.6, y: 3.6 },
            { x: 23.8, y: 4.9 },
            { x: 24.5, y: 6.1 },
          ],
          // Delay hub big at top of key
          [
            { x: 19.4, y: 7.5 },
            { x: 19.6, y: 7.8 },
            { x: 20.1, y: 8.2 },
            { x: 21.6, y: 7.7 },
            { x: 23.6, y: 7.3 },
          ],
        ],
        shooterIdx: isThree ? 2 : 0,
        passAt: isThree ? 0.65 : undefined,
      };
    }

    case 'Empty_Corner': {
      // Strong side is right (+y), corner cleared empty for downhill right-hand drive!
      // When forced Left (ICE), driver is pushed toward baseline/sideline or counter-spins left
      const forcedLeft = bp.drive_direction === 'Left';
      return {
        offense: [
          // Ball handler (e.g., OPP #7 strong right-hand driver)
          forcedLeft
            ? [
                { x: 19.6, y: 11.8 },
                { x: 21.1, y: 12.7 },
                { x: 22.8, y: 13.2 },
                { x: 24.1, y: 12.4 },
                { x: 24.8, y: 10.8 + jitter() },
              ]
            : [
                { x: 19.6, y: 11.4 },
                { x: 21.3, y: 11.6 },
                { x: 23.0, y: 10.6 },
                { x: 24.4, y: 9.2 },
                { x: 25.3, y: 8.1 + jitter() },
              ],
          // Top slot spacer
          [
            { x: 18.6, y: 5.0 },
            { x: 18.9, y: 4.5 },
            { x: 19.3, y: 4.2 },
            { x: 19.5, y: 4.0 },
            { x: 19.6, y: 4.1 },
          ],
          // Weakside wing
          [
            { x: 22.1, y: 1.7 },
            { x: 22.4, y: 1.6 },
            { x: 22.8, y: 1.6 },
            { x: 22.9, y: 1.8 },
            { x: 22.7, y: 2.0 },
          ],
          // Weakside corner
          [
            { x: 26.3, y: 1.1 },
            { x: 26.3, y: 1.1 },
            { x: 26.1, y: 1.2 },
            { x: 25.8, y: 1.3 },
            { x: 25.6, y: 1.5 },
          ],
          // Side PnR Screener (C)
          [
            { x: 21.6, y: 10.2 },
            { x: 21.4, y: 11.0 },
            { x: 22.2, y: 9.6 },
            { x: 23.9, y: 8.0 },
            { x: 25.1, y: 7.2 },
          ],
        ],
        shooterIdx: 0,
      };
    }

    case 'Transition': {
      const laneY = bp.drive_direction === 'Left' ? 5.1 : bp.drive_direction === 'Right' ? 10.2 : 7.6;
      return {
        offense: [
          // Ball handler sprinting across half court
          [
            { x: 8.8, y: 7.5 },
            { x: 13.8, y: 7.8 },
            { x: 18.9, y: laneY },
            { x: 22.6, y: lerp(laneY, 7.5, 0.45) },
            isThree ? { x: 20.4, y: laneY } : { x: 25.1, y: lerp(laneY, 7.5, 0.72) },
          ],
          // Left wide lane runner
          [
            { x: 11.4, y: 2.6 },
            { x: 16.5, y: 1.9 },
            { x: 21.8, y: 1.5 },
            { x: 25.2, y: 1.3 },
            { x: 25.8, y: 1.4 },
          ],
          // Right wide lane runner
          [
            { x: 11.8, y: 12.6 },
            { x: 17.2, y: 13.2 },
            { x: 22.4, y: 13.5 },
            { x: 25.4, y: 13.6 },
            { x: 25.9, y: 13.5 },
          ],
          // Second trailer / stretch 4
          [
            { x: 7.2, y: 4.8 },
            { x: 11.8, y: 5.1 },
            { x: 16.4, y: 5.5 },
            { x: 19.6, y: 5.2 },
            { x: 20.1, y: 4.9 },
          ],
          // Rim runner / drag screener (C)
          [
            { x: 6.4, y: 8.4 },
            { x: 11.9, y: 8.1 },
            { x: 17.6, y: 7.8 },
            { x: 22.4, y: 7.6 },
            { x: 24.9, y: 7.5 },
          ],
        ],
        shooterIdx: isThree && bp.drive_direction === 'Left' ? 1 : 0,
        passAt: isThree && bp.drive_direction === 'Left' ? 0.68 : undefined,
      };
    }
  }
}

function mirrorForOffense(pt: Vec2, offenseTeam: 'OUR' | 'OPP'): Vec2 {
  if (offenseTeam === 'OUR') return pt;
  return {
    x: Number((COURT_LENGTH_M - pt.x).toFixed(2)),
    y: Number((COURT_WIDTH_M - pt.y).toFixed(2)),
  };
}

function orderOffenseRoster(offenseTeam: 'OUR' | 'OPP', ballHandlerId: string): RosterPlayer[] {
  const roster = offenseTeam === 'OUR' ? [...ROSTER_OUR] : [...ROSTER_OPP];
  const bhIdx = roster.findIndex((p) => p.id === ballHandlerId);
  const bh = bhIdx >= 0 ? roster.splice(bhIdx, 1)[0] : roster.shift()!;
  // Keep C (last player) as slot 4 screener unless C is ball-handler
  const cIdx = roster.findIndex((p) => p.position === 'C');
  const center = cIdx >= 0 ? roster.splice(cIdx, 1)[0] : roster.pop()!;
  return [bh, roster[0], roster[1], roster[2], center];
}

function generatePossession(
  bp: PossessionBlueprint,
  index: number,
  rng: () => number,
  teamAccountId: string
): Possession {
  const FRAME_COUNT = 32;
  const FRAME_STEP_MS = 200; // 6.2s total action clip
  const canonical = buildCanonicalOffense(bp, rng);

  const offRoster = orderOffenseRoster(bp.offense_team, bp.ball_handler_id);
  const defRoster = bp.offense_team === 'OUR' ? [...ROSTER_OPP] : [...ROSTER_OUR];

  const hoopCanonical: Vec2 = { x: RIGHT_HOOP.x, y: RIGHT_HOOP.y };
  const frames: Frame[] = [];

  let minHedgeDistance = Infinity;

  for (let f = 0; f < FRAME_COUNT; f++) {
    const progress = f / (FRAME_COUNT - 1);
    const t_ms = f * FRAME_STEP_MS;

    // 1. Sample 5 offensive player positions in canonical (attacking-right) space
    const offPts: Vec2[] = canonical.offense.map((path) => samplePath(path, progress));

    // 2. Compute 5 defensive player positions in canonical space based on coverage
    const defPts: Vec2[] = offPts.map((offPt, roleIdx) => {
      // Base shell position: between offensive man and hoop
      const toHoopX = hoopCanonical.x - offPt.x;
      const toHoopY = hoopCanonical.y - offPt.y;
      const d = Math.hypot(toHoopX, toHoopY) || 1;
      const ux = toHoopX / d;
      const uy = toHoopY / d;

      // Default gap by role (on-ball tighter, weakside helps toward paint)
      let gap = roleIdx === 0 ? 1.38 : roleIdx === 4 ? 1.55 : 1.95;
      let dx = offPt.x + ux * gap;
      let dy = offPt.y + uy * gap;

      // Weakside help sag toward nail/paint
      if (roleIdx === 2 || roleIdx === 3) {
        dx = lerp(dx, 24.0, 0.22);
        dy = lerp(dy, 7.5, 0.24);
      }

      // Coverage-specific geometric mechanics during screen/drive window (progress 0.25..0.72)
      const screenWindow = Math.sin(clamp((progress - 0.18) / 0.56, 0, 1) * Math.PI);

      if (bp.defensive_coverage === 'Hard_Hedge') {
        if (roleIdx === 4) {
          // Screener's defender steps up aggressively to hedge the ball-handler!
          const targetM = bp.targetHedgeM ?? 0.96;
          const bh = offPts[0];
          const hedgePt = {
            x: bh.x + ux * targetM * 0.85,
            y: bh.y + (bp.drive_direction === 'Left' ? -0.45 : 0.45) * targetM,
          };
          dx = lerp(dx, hedgePt.x, screenWindow * 0.96);
          dy = lerp(dy, hedgePt.y, screenWindow * 0.96);
        } else if (roleIdx === 0) {
          // On-ball defender trails slightly over the screen
          dx = lerp(dx, offPts[0].x - 0.65, screenWindow * 0.65);
          dy = lerp(dy, offPts[0].y - (bp.drive_direction === 'Left' ? -0.5 : 0.5), screenWindow * 0.55);
        }
      } else if (bp.defensive_coverage === 'Blitz') {
        const targetM = bp.targetHedgeM ?? 0.85;
        const bh = offPts[0];
        if (roleIdx === 4) {
          const trapA = { x: bh.x + 0.68 * targetM, y: bh.y + 0.52 * targetM };
          dx = lerp(dx, trapA.x, screenWindow * 0.97);
          dy = lerp(dy, trapA.y, screenWindow * 0.97);
        } else if (roleIdx === 0) {
          const trapB = { x: bh.x + 0.58 * targetM, y: bh.y - 0.62 * targetM };
          dx = lerp(dx, trapB.x, screenWindow * 0.95);
          dy = lerp(dy, trapB.y, screenWindow * 0.95);
        }
      } else if (bp.defensive_coverage === 'Drop') {
        if (roleIdx === 4) {
          // Big drops deep to protect paint/rim
          dx = lerp(dx, 24.4, 0.72);
          dy = lerp(dy, lerp(offPts[0].y, 7.5, 0.6), 0.72);
        } else if (roleIdx === 0) {
          gap = 1.48;
          dx = offPt.x + ux * gap;
          dy = offPt.y + uy * gap;
        }
      } else if (bp.defensive_coverage === 'Switch') {
        const switchBlend = clamp((progress - 0.36) / 0.18, 0, 1);
        if (roleIdx === 4) {
          const onBh = { x: offPts[0].x + ux * 1.35, y: offPts[0].y + uy * 1.35 };
          dx = lerp(dx, onBh.x, switchBlend);
          dy = lerp(dy, onBh.y, switchBlend);
        } else if (roleIdx === 0) {
          const onRoll = { x: offPts[4].x + 0.9, y: offPts[4].y };
          dx = lerp(dx, onRoll.x, switchBlend);
          dy = lerp(dy, onRoll.y, switchBlend);
        }
      } else if (bp.defensive_coverage === 'ICE') {
        if (roleIdx === 0) {
          // Shade top side to push handler away from middle / right hand toward sideline
          const iceOffsetY = bp.drive_direction === 'Left' ? -0.95 : 0.95;
          dx = lerp(dx, offPts[0].x + 0.55, screenWindow * 0.85);
          dy = lerp(dy, offPts[0].y + iceOffsetY, screenWindow * 0.85);
        } else if (roleIdx === 4) {
          // Corral low on sideline side
          dx = lerp(dx, offPts[0].x + 1.85, screenWindow * 0.8);
          dy = lerp(dy, lerp(offPts[0].y, 7.5, 0.35), screenWindow * 0.8);
        }
      }

      return {
        x: clamp(dx, 0.55, COURT_LENGTH_M - 0.55),
        y: clamp(dy, 0.55, COURT_WIDTH_M - 0.55),
      };
    });

    // Track exact geometric minimum distance from screener's defender (defPts[4]) to ball-handler (offPts[0])
    // during active action frames (f = 6..23)
    if (f >= 6 && f <= 23) {
      const dHedge = dist(defPts[4], offPts[0]);
      if (dHedge < minHedgeDistance) {
        minHedgeDistance = dHedge;
      }
    }

    // 3. Compute ball trajectory (x, y, z)
    const releaseProgress = 0.78;
    const passStart = canonical.passAt ? canonical.passAt - 0.08 : 1.1;
    const passEnd = canonical.passAt ?? 1.1;

    let ballPos: Vec2 = offPts[0];
    let ballZ = 0.95 + Math.abs(Math.sin(f * 1.15)) * 0.55; // dribble rhythm

    if (canonical.passAt && progress >= passStart && progress < passEnd) {
      const pt = (progress - passStart) / (passEnd - passStart);
      ballPos = {
        x: lerp(offPts[0].x, offPts[canonical.shooterIdx].x, pt),
        y: lerp(offPts[0].y, offPts[canonical.shooterIdx].y, pt),
      };
      ballZ = 1.45 + Math.sin(pt * Math.PI) * 0.9;
    } else if (canonical.passAt && progress >= passEnd && progress < releaseProgress) {
      ballPos = offPts[canonical.shooterIdx];
      ballZ = 1.25;
    } else if (progress >= releaseProgress) {
      const shotT = (progress - releaseProgress) / (1 - releaseProgress);
      const shooterPos = offPts[canonical.shooterIdx];

      if (bp.outcome === 'Turnover') {
        // Deflected ball flies to hedging/helping defender
        const stealer = defPts[4];
        ballPos = {
          x: lerp(shooterPos.x, stealer.x - 1.2, shotT),
          y: lerp(shooterPos.y, stealer.y, shotT),
        };
        ballZ = 1.35 - shotT * 0.5;
      } else if (bp.outcome === 'Foul') {
        // Whistle stop near drive contact
        ballPos = {
          x: lerp(shooterPos.x, hoopCanonical.x - 1.1, shotT * 0.45),
          y: lerp(shooterPos.y, hoopCanonical.y, shotT * 0.45),
        };
        ballZ = 1.55 + Math.sin(shotT * Math.PI) * 0.8;
      } else if (bp.outcome === 'Made_2PT' || bp.outcome === 'Made_3PT') {
        const arcT = clamp(shotT / 0.82, 0, 1);
        ballPos = {
          x: lerp(shooterPos.x, hoopCanonical.x, arcT),
          y: lerp(shooterPos.y, hoopCanonical.y, arcT),
        };
        ballZ =
          shotT <= 0.82
            ? lerp(2.1, 3.05, arcT) + Math.sin(arcT * Math.PI) * 1.35
            : lerp(3.05, 1.35, (shotT - 0.82) / 0.18);
      } else {
        // Missed_2PT or Missed_3PT bounces off rim
        if (shotT < 0.72) {
          const arcT = shotT / 0.72;
          ballPos = {
            x: lerp(shooterPos.x, hoopCanonical.x, arcT),
            y: lerp(shooterPos.y, hoopCanonical.y, arcT),
          };
          ballZ = lerp(2.1, 3.1, arcT) + Math.sin(arcT * Math.PI) * 1.3;
        } else {
          const rebT = (shotT - 0.72) / 0.28;
          const rebTarget = { x: hoopCanonical.x - 2.2, y: hoopCanonical.y + (index % 2 === 0 ? -1.4 : 1.4) };
          ballPos = {
            x: lerp(hoopCanonical.x, rebTarget.x, rebT),
            y: lerp(hoopCanonical.y, rebTarget.y, rebT),
          };
          ballZ = lerp(3.1, 1.8, rebT) + Math.sin(rebT * Math.PI) * 0.55;
        }
      }
    }

    // 4. Mirror to actual FIBA court orientation and assemble 10 PlayerCoords
    const players: PlayerCoord[] = [];
    for (let i = 0; i < 5; i++) {
      const p = offRoster[i];
      const m = mirrorForOffense(offPts[i], bp.offense_team);
      players.push({
        id: p.id,
        number: p.number,
        name: p.name,
        team: p.team,
        x: Number(m.x.toFixed(2)),
        y: Number(m.y.toFixed(2)),
      });
    }
    for (let i = 0; i < 5; i++) {
      const p = defRoster[i];
      const m = mirrorForOffense(defPts[i], bp.offense_team);
      players.push({
        id: p.id,
        number: p.number,
        name: p.name,
        team: p.team,
        x: Number(m.x.toFixed(2)),
        y: Number(m.y.toFixed(2)),
      });
    }

    const ballMirrored = mirrorForOffense(ballPos, bp.offense_team);
    frames.push({
      t_ms,
      ball: {
        x: Number(ballMirrored.x.toFixed(2)),
        y: Number(ballMirrored.y.toFixed(2)),
        z: Number(ballZ.toFixed(2)),
      },
      players,
    });
  }

  const computedHedge = Number(minHedgeDistance.toFixed(2));
  const includeHedge =
    bp.defensive_coverage === 'Hard_Hedge' ||
    bp.defensive_coverage === 'Blitz' ||
    computedHedge <= 2.4;

  const actions = buildPossessionActions(bp, index, frames[frames.length - 1]?.t_ms ?? 6200);

  return {
    id: `POS-${String(index + 1).padStart(3, '0')}`,
    team_account_id: teamAccountId,
    period: bp.period,
    game_clock_ms: bp.game_clock_ms,
    shot_clock_ms: bp.shot_clock_ms,
    offense_team: bp.offense_team,
    detected_set: bp.detected_set,
    ai_suggested_set: bp.ai_suggested_set,
    defensive_coverage: bp.defensive_coverage,
    ball_handler_id: bp.ball_handler_id,
    drive_direction: bp.drive_direction,
    outcome: bp.outcome,
    points: bp.points,
    ...(includeHedge ? { hedge_distance_m: computedHedge } : {}),
    actions,
    frames,
  };
}

function buildPossessionActions(
  bp: PossessionBlueprint,
  index: number,
  totalMs: number
): PossessionAction[] {
  const clampT = (ms: number) => Math.max(0, Math.min(totalMs, Math.round(ms)));
  const actions: PossessionAction[] = [];

  if (bp.detected_set === 'Horns_Right') {
    actions.push({
      type: index % 2 === 0 ? 'Zoom' : 'Flare',
      start_ms: clampT(totalMs * 0.14),
      end_ms: clampT(totalMs * 0.44),
      primary_player_id: bp.ball_handler_id,
    });
    actions.push({
      type: index % 3 === 0 ? 'DHO' : 'Ghost_Screen',
      start_ms: clampT(totalMs * 0.42),
      end_ms: clampT(totalMs * 0.76),
      primary_player_id: bp.ball_handler_id,
    });
    if (index % 2 === 1) {
      actions.push({
        type: 'Pin_Down',
        start_ms: clampT(totalMs * 0.22),
        end_ms: clampT(totalMs * 0.56),
      });
    }
  } else if (bp.detected_set === 'Spain_PnR') {
    actions.push({
      type: 'Spain',
      start_ms: clampT(totalMs * 0.24),
      end_ms: clampT(totalMs * 0.72),
      primary_player_id: bp.ball_handler_id,
    });
    actions.push({
      type: index % 2 === 0 ? 'Zoom' : 'Stagger',
      start_ms: clampT(totalMs * 0.1),
      end_ms: clampT(totalMs * 0.36),
      primary_player_id: bp.ball_handler_id,
    });
    if (index % 3 === 1) {
      actions.push({
        type: 'Flare',
        start_ms: clampT(totalMs * 0.52),
        end_ms: clampT(totalMs * 0.84),
      });
    }
  } else if (bp.detected_set === 'Delay_Split') {
    actions.push({
      type: 'DHO',
      start_ms: clampT(totalMs * 0.16),
      end_ms: clampT(totalMs * 0.48),
      primary_player_id: bp.ball_handler_id,
    });
    actions.push({
      type: index % 2 === 0 ? 'Zoom' : 'Pin_Down',
      start_ms: clampT(totalMs * 0.34),
      end_ms: clampT(totalMs * 0.68),
      primary_player_id: bp.ball_handler_id,
    });
    actions.push({
      type: 'Stagger',
      start_ms: clampT(totalMs * 0.54),
      end_ms: clampT(totalMs * 0.85),
    });
  } else if (bp.detected_set === 'Empty_Corner') {
    actions.push({
      type: 'Empty_PnR',
      start_ms: clampT(totalMs * 0.22),
      end_ms: clampT(totalMs * 0.74),
      primary_player_id: bp.ball_handler_id,
    });
    actions.push({
      type: index % 2 === 0 ? 'Zoom' : 'Ghost_Screen',
      start_ms: clampT(totalMs * 0.12),
      end_ms: clampT(totalMs * 0.42),
      primary_player_id: bp.ball_handler_id,
    });
    if (index % 3 === 0) {
      actions.push({
        type: 'Pin_Down',
        start_ms: clampT(totalMs * 0.46),
        end_ms: clampT(totalMs * 0.78),
      });
    }
  } else {
    // Transition shares recurring early drag / ghost / zoom actions
    actions.push({
      type: index % 2 === 0 ? 'Ghost_Screen' : 'Zoom',
      start_ms: clampT(totalMs * 0.2),
      end_ms: clampT(totalMs * 0.58),
      primary_player_id: bp.ball_handler_id,
    });
    actions.push({
      type: index % 3 === 0 ? 'DHO' : 'Flare',
      start_ms: clampT(totalMs * 0.45),
      end_ms: clampT(totalMs * 0.78),
    });
  }

  return actions;
}

function hashSeed(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function generateMockGame(teamAccountId = 'team-lbn'): Possession[] {
  const rng = createRng(20261218 ^ hashSeed(teamAccountId));
  return BLUEPRINTS.map((bp, idx) => generatePossession(bp, idx, rng, teamAccountId));
}

export const MOCK_GAME_POSSESSIONS: Possession[] = generateMockGame('team-lbn');
