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

export type CoachRole = 'Head Coach' | 'Assistant' | 'Video Coordinator';

export const ALL_COACH_ROLES: CoachRole[] = [
  'Head Coach',
  'Assistant',
  'Video Coordinator',
];

export interface CoachProfile {
  uid: string;
  displayName: string;
  email: string;
  coachRole: CoachRole;
}

export interface PossessionAction {
  type: string;
  start_ms: number;
  end_ms: number;
  primary_player_id?: string;
}

export type TelestrationTool = 'none' | 'solid_arrow' | 'dashed_arrow' | 'screen_tbar' | 'spotlight';

export interface TelestrationAnnotation {
  id: string;
  tool: Exclude<TelestrationTool, 'none'>;
  x1: number; // FIBA court meters (0..28)
  y1: number; // FIBA court meters (0..15)
  x2: number; // FIBA court meters (0..28)
  y2: number; // FIBA court meters (0..15)
  color: string;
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
  actions: PossessionAction[];
  frames: Frame[];
  video_url?: string;
  video_id?: string;
  video_start_sec?: number;
  video_end_sec?: number;
}

export interface GameSession {
  id: string;
  team_account_id: string;
  opponent_name: string;
  youtube_url: string;
  video_id: string;
  date: string;
}

export type LiveViewportMode = 'youtube' | 'court' | 'split';

export interface RosterPlayer {
  id: string;
  number: number;
  name: string;
  team: 'OUR' | 'OPP';
  position: 'PG' | 'SG' | 'SF' | 'PF' | 'C';
  scoutingTag: string;
}

export type NavTab = 'live' | 'practice' | 'formula' | 'scouting' | 'analytics' | 'teams' | 'repository';

export type BasePositionArchetype = 'PG' | 'SG' | 'SF' | 'PF' | 'C';

export type PlayerPosition = string;

export interface PositionBenchmarkThresholds {
  ftRedMax: number; // < this = Poor FT Target (Red)
  ftEmeraldMin: number; // >= this = Reliable FT (Emerald)
  threeRedMax: number; // < this = Non-Shooter / Go Under (Red)
  threeEmeraldMin: number; // >= this = Stretch / Elite Threat (Emerald)
  fgRedMax: number; // < this = Low Efficiency (Red)
  fgEmeraldMin: number; // >= this = Efficient Finisher (Emerald)
}

export interface PositionDefinition {
  id: string;
  code: string; // e.g., 'PG', 'CG', 'PFW', 'S5'
  name: string; // e.g., 'Point Guard', 'Combo Guard', 'Stretch 5'
  baseArchetype: BasePositionArchetype;
  isSystem?: boolean;
  thresholds: PositionBenchmarkThresholds;
}

export type BenchmarkConfigMap = Record<BasePositionArchetype, PositionBenchmarkThresholds>;

export type DominantHand = 'Right' | 'Left' | 'Ambidextrous';

export type TacticalTag =
  | 'Leftie'
  | 'Elite Shooter'
  | 'Non-Shooter'
  | 'Bad Slasher'
  | 'Poor FT'
  | 'Switchable'
  | 'Rim Protector'
  | 'Foul Prone';

export const ALL_TACTICAL_TAGS: TacticalTag[] = [
  'Leftie',
  'Elite Shooter',
  'Non-Shooter',
  'Bad Slasher',
  'Poor FT',
  'Switchable',
  'Rim Protector',
  'Foul Prone',
];

export interface PlayerStats {
  ppg: number;
  fgPct: number;
  threePct: number;
  ftPct: number;
  ast: number;
  tov: number;
}

export interface TeamPlayerProfile {
  id: string;
  team_account_id: string;
  squadId: string; // 'CLIENT' or OpponentTeamProfile.id
  linkedTrackingId?: string; // maps to mockGame player id (e.g., 'opp-8', 'our-4')
  number: number;
  name: string;
  primaryPosition: PlayerPosition;
  secondaryPosition?: PlayerPosition;
  /** @deprecated Kept for backward compatibility with older saved localStorage records */
  position?: PlayerPosition;
  heightCm: number;
  dominantHand: DominantHand;
  photoDataUrl?: string;
  stats: PlayerStats;
  tags: TacticalTag[];
  scoutingNote?: string;
}

export interface TendencyPlayLink {
  id: string;
  label: string;
  category: 'ATO' | 'SLOB' | 'BLOB';
  setFilter: string; // maps to detected_set (e.g. 'Horns_Right', 'Spain_PnR')
  coverageFilter?: DefensiveCoverage;
  note: string;
}

export interface HeadCoachProfile {
  name: string;
  photoDataUrl?: string;
  systemStyle: string;
  atoFavorites: TendencyPlayLink[];
  slobBlobSets: TendencyPlayLink[];
  fullCourtPressPct: number;
  zoneVsManTriggers: string;
  timeoutThreshold: string;
  foulUpThreeRule: string;
  endOfGameStyle: string;
}

export interface OpponentTeamProfile {
  id: string;
  team_account_id: string;
  name: string;
  code: string;
  primaryColor: string;
  city?: string;
  headCoach: HeadCoachProfile;
  createdAt: string;
}

export interface RepoFolder {
  id: string;
  team_account_id: string;
  name: string;
  createdAt: string;
}

export interface RepoBin {
  id: string;
  team_account_id: string;
  folder_id: string | null;
  name: string;
  createdAt: string;
}

export interface RepoClipItem {
  id: string;
  team_account_id: string;
  bin_id: string;
  possession_id: string;
  note: string;
  addedAt: string;
  annotations?: TelestrationAnnotation[];
  freezeTimeMs?: number;
  diagramTitle?: string;
}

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

export interface PracticeFocusItem {
  id: string;
  team_account_id: string;
  sourceType: 'formula_red' | 'broken_rule';
  sourceKey: string;
  title: string;
  summary: string;
  metricValue: string;
  clipIds: string[]; // Top teaching clips (up to 3)
  drillNote: string;
  addedAt: string;
}
