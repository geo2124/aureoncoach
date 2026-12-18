export interface PlayerCoord {
  id: string;
  number: number;
  name: string;
  team: 'OUR' | 'OPP';
  x: number;
  y: number;
}

export interface Frame {
  t_ms: number;
  ball: { x: number; y: number; z: number };
  players: PlayerCoord[];
}

export type DefensiveCoverage = 'Hard_Hedge' | 'Drop' | 'Switch' | 'ICE' | 'Blitz';

export type DriveDirection = 'Left' | 'Right' | 'Middle' | 'None';

export type PossessionOutcome =
  | 'Made_2PT'
  | 'Missed_2PT'
  | 'Made_3PT'
  | 'Missed_3PT'
  | 'Turnover'
  | 'Foul';

export interface TeamAccount {
  id: string;
  name: string;
  code: string; // 3-letter code e.g. LBN, DCP
  primaryColor: string;
  secondaryColor: string;
  coachName: string;
  createdAt: string;
}

export interface Possession {
  id: string;
  team_account_id: string;
  period: number;
  game_clock_ms: number;
  shot_clock_ms: number;
  offense_team: 'OUR' | 'OPP';
  detected_set: string;
  ai_suggested_set: string;
  defensive_coverage: DefensiveCoverage;
  ball_handler_id: string;
  drive_direction: DriveDirection;
  outcome: PossessionOutcome;
  points: number;
  hedge_distance_m?: number;
  frames: Frame[];
}

export interface RosterPlayer {
  id: string;
  number: number;
  name: string;
  team: 'OUR' | 'OPP';
  position: 'PG' | 'SG' | 'SF' | 'PF' | 'C';
  scoutingTag: string;
}

export type NavTab = 'live' | 'practice' | 'formula' | 'scouting';

export interface ClipNote {
  possessionId: string;
  bookmarked: boolean;
  note: string;
  updatedAt: string;
}

export type FormulaStatus = 'green' | 'yellow' | 'red';

export type CustomFormulaMetric = 'PPP' | 'FG%' | 'Count' | 'Turnover %';

export interface CustomFormula {
  id: string;
  team_account_id: string;
  title: string;
  team: 'OUR' | 'OPP';
  playerId: string; // 'ALL' or player id
  setFilter: string; // 'ALL' or set name
  coverageFilter: DefensiveCoverage | 'ALL';
  metric: CustomFormulaMetric;
  redThreshold: number;
  alertDirection: 'above' | 'below'; // red alert when value > threshold or < threshold
  createdAt: string;
}

export interface ExecutiveKpiResult {
  id: string;
  title: string;
  subtitle: string;
  valueDisplay: string;
  rawValue: number;
  status: FormulaStatus;
  statusLabel: string;
  thresholdSummary: string;
  sampleSize: number;
  matchingIds: string[];
  formulaExpression: string;
  isCustom?: boolean;
  customId?: string;
}
