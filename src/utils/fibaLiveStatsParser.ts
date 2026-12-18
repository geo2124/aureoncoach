import { COURT_LENGTH_M, COURT_WIDTH_M, ROSTER_OPP, ROSTER_OUR } from '../data/mockGame';
import {
  DefensiveCoverage,
  DriveDirection,
  Frame,
  PlayerCoord,
  Possession,
  PossessionOutcome,
  TacticalTag,
  TeamAccount,
  TeamPlayerProfile,
} from '../types/aureon';

interface FibaRawPlayer {
  pno?: number | string;
  shirtNumber?: string | number;
  firstName?: string;
  familyName?: string;
  name?: string;
  playingPosition?: string;
  height?: number;
  sPoints?: number;
  sFieldGoalsPercentage?: number;
  sThreePointersPercentage?: number;
  sFreeThrowsPercentage?: number;
  sAssists?: number;
  sTurnovers?: number;
}

interface FibaRawTeam {
  name?: string;
  code?: string;
  shortName?: string;
  score?: number;
  pl?: Record<string, FibaRawPlayer> | FibaRawPlayer[];
}

interface FibaRawPbpEvent {
  actionNumber?: number;
  period?: number;
  gt?: string; // e.g. "08:42"
  clock?: string;
  tno?: number | string; // 1 = home/client, 2 = away/opponent
  pno?: number | string;
  shirtNumber?: string | number;
  player?: string;
  actionType?: string; // "2pt", "3pt", "turnover", "foul", "freethrow"
  subType?: string; // "layup", "jumpShot", "pullUpJumpShot", "drivingLayup", "badPass", etc.
  success?: number | boolean; // 1 or 0
  x?: number; // FIBA LiveStats 0..100 court X
  y?: number; // FIBA LiveStats 0..100 court Y
  qualifiers?: string[];
}

interface FibaRawDocument {
  tm?: Record<string, FibaRawTeam> | FibaRawTeam[];
  pl?: Record<string, FibaRawPlayer> | FibaRawPlayer[];
  pbp?: FibaRawPbpEvent[];
}

export interface FibaImportResult {
  homeTeamName: string;
  awayTeamName: string;
  awayTeamCode: string;
  clientPlayers: TeamPlayerProfile[];
  opponentPlayers: TeamPlayerProfile[];
  possessions: Possession[];
  shotCount: number;
  turnoverCount: number;
}

function normalizePosition(raw?: string): { primary: string; secondary?: string } {
  const up = (raw ?? '').trim().toUpperCase();
  if (up.includes('/')) {
    const parts = up.split('/').map((s) => s.trim()).filter(Boolean);
    return { primary: parts[0] || 'SG', secondary: parts[1] };
  }
  if (up === 'G' || up === 'GUARD') return { primary: 'PG', secondary: 'SG' };
  if (up === 'F' || up === 'FORWARD') return { primary: 'SF', secondary: 'PF' };
  if (up === 'FC' || up === 'C-F' || up === 'F-C') return { primary: 'PF', secondary: 'C' };
  if (up === 'GF' || up === 'G-F') return { primary: 'SG', secondary: 'SF' };
  if (['PG', 'SG', 'SF', 'PF', 'C'].includes(up)) return { primary: up };
  return { primary: 'SG' };
}

function parseClockToMs(clock?: string): number {
  if (!clock) return 300_000;
  const parts = clock.trim().split(':');
  if (parts.length === 2) {
    const mins = parseInt(parts[0], 10);
    const secs = parseFloat(parts[1]);
    if (Number.isFinite(mins) && Number.isFinite(secs)) {
      return Math.max(0, Math.round((mins * 60 + secs) * 1000));
    }
  }
  return 300_000;
}

function extractPlayersList(
  pl?: Record<string, FibaRawPlayer> | FibaRawPlayer[]
): FibaRawPlayer[] {
  if (!pl) return [];
  if (Array.isArray(pl)) return pl;
  return Object.entries(pl).map(([key, val]) => ({
    pno: val.pno ?? key,
    ...val,
  }));
}

function mapRawPlayer(
  raw: FibaRawPlayer,
  idx: number,
  teamAccountId: string,
  squadId: string,
  prefix: 'our' | 'opp'
): TeamPlayerProfile {
  const num = Number(raw.shirtNumber ?? raw.pno ?? idx + 1) || idx + 1;
  const fullName =
    raw.name?.trim() ||
    `${raw.firstName ?? ''} ${raw.familyName ?? ''}`.trim() ||
    `Player #${num}`;
  const { primary, secondary } = normalizePosition(raw.playingPosition);
  const ppg = Number(raw.sPoints ?? 8) || 0;
  const fgPct = Number(raw.sFieldGoalsPercentage ?? 46) || 46;
  const threePct = Number(raw.sThreePointersPercentage ?? 34) || 34;
  const ftPct = Number(raw.sFreeThrowsPercentage ?? 75) || 75;
  const ast = Number(raw.sAssists ?? 2) || 0;
  const tov = Number(raw.sTurnovers ?? 1.2) || 0;

  const defaultHeight =
    primary === 'C' ? 211 : primary === 'PF' ? 205 : primary === 'SF' ? 200 : primary === 'SG' ? 195 : 190;
  const heightCm = Number(raw.height) > 150 ? Number(raw.height) : defaultHeight;

  const tags: TacticalTag[] = [];
  if (threePct >= 38) tags.push('Elite Shooter');
  if (threePct <= 22) tags.push('Non-Shooter');
  if (ftPct > 0 && ftPct < 68) tags.push('Poor FT');
  if (primary === 'C' && heightCm >= 209) tags.push('Rim Protector');

  return {
    id: `fiba-${teamAccountId}-${squadId}-${num}-${idx}`,
    team_account_id: teamAccountId,
    squadId,
    linkedTrackingId: `${prefix}-${num}`,
    number: num,
    name: fullName,
    primaryPosition: primary,
    ...(secondary ? { secondaryPosition: secondary } : {}),
    position: primary,
    heightCm,
    dominantHand: num % 4 === 0 ? 'Left' : 'Right',
    stats: { ppg, fgPct, threePct, ftPct, ast, tov },
    tags,
    scoutingNote: `Imported from FIBA LiveStats boxscore (${ppg.toFixed(1)} PTS, ${fgPct.toFixed(0)}% FG, ${threePct.toFixed(0)}% 3PT).`,
  };
}

// Synthesize a clean 32-frame 2D FIBA trajectory ending at the exact imported shot (x, y) coordinates
function buildImportedFrames(
  offenseTeam: 'OUR' | 'OPP',
  handlerId: string,
  handlerNum: number,
  handlerName: string,
  targetCourtX: number, // attacking-right canonical x in 14..27.6
  targetCourtY: number, // y in 0.5..14.5
  made: boolean,
  isTurnover: boolean
): Frame[] {
  const frames: Frame[] = [];
  const totalFrames = 32;

  const flip = offenseTeam === 'OPP';
  const mapX = (x: number) => (flip ? COURT_LENGTH_M - x : x);
  const mapY = (y: number) => (flip ? COURT_WIDTH_M - y : y);

  const hoopX = mapX(26.425);
  const hoopY = mapY(7.5);
  const relX = mapX(targetCourtX);
  const relY = mapY(targetCourtY);
  const startX = mapX(17.5);
  const startY = mapY(7.5);

  const offRoster = offenseTeam === 'OUR' ? ROSTER_OUR : ROSTER_OPP;
  const defRoster = offenseTeam === 'OUR' ? ROSTER_OPP : ROSTER_OUR;

  for (let i = 0; i < totalFrames; i++) {
    const t = i / (totalFrames - 1);
    const tMs = Math.round(t * 6200);
    const moveT = Math.min(1, t / 0.76);
    const ease = moveT * (2 - moveT);

    const bhX = startX + (relX - startX) * ease;
    const bhY = startY + (relY - startY) * ease;

    const players: PlayerCoord[] = [];
    // 5 offensive players
    const offSpots = [
      { x: bhX, y: bhY, id: handlerId, number: handlerNum, name: handlerName },
      { x: mapX(25.2), y: mapY(1.2), id: offRoster[1].id, number: offRoster[1].number, name: offRoster[1].name },
      { x: mapX(25.2), y: mapY(13.8), id: offRoster[2].id, number: offRoster[2].number, name: offRoster[2].name },
      { x: mapX(20.6 + ease * 2.2), y: mapY(4.4), id: offRoster[3].id, number: offRoster[3].number, name: offRoster[3].name },
      { x: mapX(22.0 + ease * 2.8), y: mapY(8.8), id: offRoster[4].id, number: offRoster[4].number, name: offRoster[4].name },
    ];

    for (const sp of offSpots) {
      players.push({
        id: sp.id,
        number: sp.number,
        name: sp.name,
        team: offenseTeam,
        x: sp.x,
        y: sp.y,
      });
    }

    // 5 defenders tracking
    const defTeam: 'OUR' | 'OPP' = offenseTeam === 'OUR' ? 'OPP' : 'OUR';
    offSpots.forEach((sp, idx) => {
      const def = defRoster[idx] ?? defRoster[0];
      const dx = hoopX - sp.x;
      const dy = hoopY - sp.y;
      const len = Math.hypot(dx, dy) || 1;
      const gap = idx === 0 ? 1.15 : 1.45;
      players.push({
        id: def.id,
        number: def.number,
        name: def.name,
        team: defTeam,
        x: sp.x + (dx / len) * gap,
        y: sp.y + (dy / len) * gap,
      });
    });

    // Ball trajectory
    let bx = bhX;
    let by = bhY;
    let bz = 1.0;

    if (t > 0.76) {
      const flightT = (t - 0.76) / 0.24;
      if (isTurnover) {
        bx = relX + (flip ? 2.4 : -2.4) * flightT;
        by = relY + 1.5 * flightT;
        bz = 0.6;
      } else {
        const missOffX = made ? 0 : flip ? 0.65 : -0.65;
        const missOffY = made ? 0 : 0.7;
        bx = relX + (hoopX + missOffX - relX) * flightT;
        by = relY + (hoopY + missOffY - relY) * flightT;
        bz = 2.2 + Math.sin(flightT * Math.PI) * 2.5;
      }
    }

    frames.push({
      t_ms: tMs,
      ball: { x: bx, y: by, z: bz },
      players,
    });
  }

  return frames;
}

export function parseFibaLiveStatsJson(
  rawText: string,
  teamAccount: TeamAccount,
  targetOpponentId: string
): FibaImportResult {
  let parsed: FibaRawDocument;
  try {
    parsed = JSON.parse(rawText) as FibaRawDocument;
  } catch {
    throw new Error('Invalid JSON syntax. Please check the file or pasted text.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('JSON root must be a FIBA LiveStats object containing tm, pl, or pbp.');
  }

  // Extract teams (tm can be {"1": {...}, "2": {...}} or [{...}, {...}])
  let homeTeam: FibaRawTeam | undefined;
  let awayTeam: FibaRawTeam | undefined;

  if (Array.isArray(parsed.tm)) {
    homeTeam = parsed.tm[0];
    awayTeam = parsed.tm[1];
  } else if (parsed.tm && typeof parsed.tm === 'object') {
    const keys = Object.keys(parsed.tm);
    homeTeam = parsed.tm['1'] ?? parsed.tm[keys[0]];
    awayTeam = parsed.tm['2'] ?? parsed.tm[keys[1]];
  }

  const homeTeamName = homeTeam?.name?.trim() || teamAccount.name;
  const awayTeamName = awayTeam?.name?.trim() || 'FIBA Imported Opponent';
  const awayTeamCode =
    awayTeam?.code?.trim().toUpperCase().slice(0, 3) ||
    awayTeamName
      .replace(/[^a-zA-Z]/g, '')
      .slice(0, 3)
      .toUpperCase() ||
    'OPP';

  const rawHomePlayers = extractPlayersList(homeTeam?.pl);
  const rawAwayPlayers = extractPlayersList(awayTeam?.pl);

  // Fallback: top-level `pl` if teams don't embed `pl`
  const fallbackTopPlayers = extractPlayersList(parsed.pl);
  const clientPlayers = (rawHomePlayers.length > 0 ? rawHomePlayers : fallbackTopPlayers.slice(0, 5)).map(
    (rp, idx) => mapRawPlayer(rp, idx, teamAccount.id, 'CLIENT', 'our')
  );
  const opponentPlayers = (rawAwayPlayers.length > 0 ? rawAwayPlayers : fallbackTopPlayers.slice(5, 10)).map(
    (rp, idx) => mapRawPlayer(rp, idx, teamAccount.id, targetOpponentId, 'opp')
  );

  // Parse PBP events into Possession[]
  const pbpEvents = Array.isArray(parsed.pbp) ? parsed.pbp : [];
  const possessions: Possession[] = [];
  let shotCount = 0;
  let turnoverCount = 0;

  const setsCycle = ['Horns_Right', 'Spain_PnR', 'Delay_Split', 'Empty_Corner', 'Transition'];
  const covCycle: DefensiveCoverage[] = ['Hard_Hedge', 'Drop', 'Switch', 'ICE', 'Blitz'];
  const actionCycle = ['Zoom', 'Pin_Down', 'Spain', 'DHO', 'Ghost_Screen', 'Flare'];

  pbpEvents.forEach((ev, idx) => {
    const at = String(ev.actionType ?? '').toLowerCase();
    const is2pt = at === '2pt' || at === '2p' || at === 'fieldgoal2';
    const is3pt = at === '3pt' || at === '3p' || at === 'fieldgoal3';
    const isTov = at === 'turnover' || at === 'tov';
    const isFoul = at === 'foul' && String(ev.subType ?? '').toLowerCase().includes('shooting');

    if (!is2pt && !is3pt && !isTov && !isFoul) return;

    const offenseTeam: 'OUR' | 'OPP' = Number(ev.tno) === 2 ? 'OPP' : 'OUR';
    const made = ev.success === 1 || ev.success === true;

    let outcome: PossessionOutcome = 'Missed_2PT';
    let points = 0;
    if (is2pt) {
      outcome = made ? 'Made_2PT' : 'Missed_2PT';
      points = made ? 2 : 0;
      shotCount += 1;
    } else if (is3pt) {
      outcome = made ? 'Made_3PT' : 'Missed_3PT';
      points = made ? 3 : 0;
      shotCount += 1;
    } else if (isTov) {
      outcome = 'Turnover';
      points = 0;
      turnoverCount += 1;
    } else {
      outcome = 'Foul';
      points = 2;
    }

    // Scale FIBA LiveStats 0..100 coordinates into right-attacking half-court meters (x: 14.5..27.5, y: 0.5..14.5)
    let courtX = 24.0;
    let courtY = 7.5;
    if (typeof ev.x === 'number' && typeof ev.y === 'number') {
      // Standard FIBA LiveStats places hoop near x~5..95 depending on team; normalize cleanly onto attacking half
      const normX = ev.x > 50 ? ev.x : 100 - ev.x; // 50..100
      courtX = 14 + (normX / 100) * 14;
      courtY = Math.max(0.5, Math.min(14.5, (ev.y / 100) * COURT_WIDTH_M));
    } else if (is3pt) {
      courtX = 19.6;
      courtY = idx % 3 === 0 ? 1.4 : idx % 3 === 1 ? 13.6 : 7.5;
    } else if (is2pt) {
      courtX = 25.4;
      courtY = 7.5 + ((idx % 3) - 1) * 1.4;
    }

    const rosterPool = offenseTeam === 'OUR' ? clientPlayers : opponentPlayers;
    const matchedPlayer =
      rosterPool.find(
        (p) =>
          String(p.number) === String(ev.shirtNumber ?? '') ||
          String(p.number) === String(ev.pno ?? '')
      ) ?? rosterPool[idx % Math.max(1, rosterPool.length)];

    const fallbackRoster = offenseTeam === 'OUR' ? ROSTER_OUR : ROSTER_OPP;
    const handlerId =
      matchedPlayer?.linkedTrackingId ??
      fallbackRoster[idx % fallbackRoster.length].id;
    const handlerNum = matchedPlayer?.number ?? fallbackRoster[idx % fallbackRoster.length].number;
    const handlerName =
      ev.player?.trim() ||
      matchedPlayer?.name ||
      fallbackRoster[idx % fallbackRoster.length].name;

    const sub = String(ev.subType ?? '').toLowerCase();
    const detectedSet = sub.includes('fastbreak') || ev.qualifiers?.includes('fastbreak')
      ? 'Transition'
      : setsCycle[idx % 4];
    const coverage = covCycle[idx % covCycle.length];
    const driveDirection: DriveDirection =
      courtY < 5.5 ? 'Left' : courtY > 9.5 ? 'Right' : is3pt ? 'None' : 'Middle';

    const frames = buildImportedFrames(
      offenseTeam,
      handlerId,
      handlerNum,
      handlerName,
      courtX,
      courtY,
      made,
      isTov
    );

    const primaryAction = actionCycle[idx % actionCycle.length];
    possessions.push({
      id: `FIBA-${String(idx + 1).padStart(3, '0')}`,
      team_account_id: teamAccount.id,
      period: Math.max(1, Math.min(4, Number(ev.period) || 1)),
      game_clock_ms: parseClockToMs(ev.gt ?? ev.clock),
      shot_clock_ms: 9500,
      offense_team: offenseTeam,
      detected_set: detectedSet,
      ai_suggested_set: `${detectedSet.replace(/_/g, ' ')} (FIBA PBP)`,
      defensive_coverage: coverage,
      ball_handler_id: handlerId,
      drive_direction: driveDirection,
      outcome,
      points,
      hedge_distance_m: coverage === 'Hard_Hedge' ? 1.08 : 1.55,
      actions: [
        {
          type: primaryAction,
          start_ms: 1400,
          end_ms: 4200,
          primary_player_id: handlerId,
        },
      ],
      frames,
    });
  });

  if (clientPlayers.length === 0 && opponentPlayers.length === 0 && possessions.length === 0) {
    throw new Error(
      'No recognizable FIBA LiveStats fields (tm, pl, pbp) were found in this JSON.'
    );
  }

  return {
    homeTeamName,
    awayTeamName,
    awayTeamCode,
    clientPlayers,
    opponentPlayers,
    possessions,
    shotCount,
    turnoverCount,
  };
}

export const SAMPLE_FIBA_LIVESTATS_JSON = {
  tm: {
    '1': {
      name: 'Active Club Squad',
      code: 'CLB',
      score: 84,
      pl: {
        '4': {
          shirtNumber: '4',
          firstName: 'Luka',
          familyName: 'Vance',
          playingPosition: 'PG/SG',
          height: 191,
          sPoints: 19,
          sFieldGoalsPercentage: 54,
          sThreePointersPercentage: 43,
          sFreeThrowsPercentage: 90,
          sAssists: 8,
          sTurnovers: 2,
        },
        '9': {
          shirtNumber: '9',
          firstName: 'Mateo',
          familyName: 'Soler',
          playingPosition: 'SG',
          height: 195,
          sPoints: 16,
          sFieldGoalsPercentage: 48,
          sThreePointersPercentage: 44,
          sFreeThrowsPercentage: 86,
          sAssists: 3,
          sTurnovers: 1,
        },
        '11': {
          shirtNumber: '11',
          firstName: 'Jonas',
          familyName: 'Berg',
          playingPosition: 'SF/PF',
          height: 202,
          sPoints: 14,
          sFieldGoalsPercentage: 52,
          sThreePointersPercentage: 38,
          sFreeThrowsPercentage: 80,
          sAssists: 2,
          sTurnovers: 1,
        },
        '23': {
          shirtNumber: '23',
          firstName: 'Darius',
          familyName: 'Cole',
          playingPosition: 'PF',
          height: 205,
          sPoints: 12,
          sFieldGoalsPercentage: 55,
          sThreePointersPercentage: 36,
          sFreeThrowsPercentage: 78,
          sAssists: 3,
          sTurnovers: 1,
        },
        '34': {
          shirtNumber: '34',
          firstName: 'Nikola',
          familyName: 'Radic',
          playingPosition: 'C',
          height: 214,
          sPoints: 11,
          sFieldGoalsPercentage: 67,
          sThreePointersPercentage: 0,
          sFreeThrowsPercentage: 68,
          sAssists: 2,
          sTurnovers: 2,
        },
      },
    },
    '2': {
      name: 'Valkyrie Belgrade',
      code: 'VLK',
      score: 79,
      pl: {
        '8': {
          shirtNumber: '8',
          firstName: 'Marko',
          familyName: 'Petrovic',
          playingPosition: 'PG',
          height: 193,
          sPoints: 21,
          sFieldGoalsPercentage: 50,
          sThreePointersPercentage: 42,
          sFreeThrowsPercentage: 88,
          sAssists: 7,
          sTurnovers: 3,
        },
        '7': {
          shirtNumber: '7',
          firstName: 'Devon',
          familyName: 'Brooks',
          playingPosition: 'SG/SF',
          height: 196,
          sPoints: 17,
          sFieldGoalsPercentage: 47,
          sThreePointersPercentage: 29,
          sFreeThrowsPercentage: 66,
          sAssists: 3,
          sTurnovers: 2,
        },
        '12': {
          shirtNumber: '12',
          firstName: 'Henrik',
          familyName: 'Lind',
          playingPosition: 'SF',
          height: 201,
          sPoints: 13,
          sFieldGoalsPercentage: 45,
          sThreePointersPercentage: 40,
          sFreeThrowsPercentage: 84,
          sAssists: 2,
          sTurnovers: 1,
        },
        '15': {
          shirtNumber: '15',
          firstName: 'Tomas',
          familyName: 'Silva',
          playingPosition: 'PF/C',
          height: 206,
          sPoints: 12,
          sFieldGoalsPercentage: 51,
          sThreePointersPercentage: 35,
          sFreeThrowsPercentage: 73,
          sAssists: 3,
          sTurnovers: 1,
        },
        '44': {
          shirtNumber: '44',
          firstName: 'Viktor',
          familyName: 'Koval',
          playingPosition: 'C',
          height: 213,
          sPoints: 10,
          sFieldGoalsPercentage: 63,
          sThreePointersPercentage: 0,
          sFreeThrowsPercentage: 64,
          sAssists: 1,
          sTurnovers: 2,
        },
      },
    },
  },
  pbp: [
    { actionNumber: 101, period: 1, gt: '09:18', tno: 1, shirtNumber: '4', actionType: '2pt', subType: 'drivingLayup', success: 1, x: 92, y: 49 },
    { actionNumber: 102, period: 1, gt: '08:42', tno: 2, shirtNumber: '8', actionType: '3pt', subType: 'pullUpJumpShot', success: 1, x: 70, y: 26 },
    { actionNumber: 103, period: 1, gt: '08:05', tno: 1, shirtNumber: '9', actionType: '3pt', subType: 'jumpShot', success: 1, x: 91, y: 8 },
    { actionNumber: 104, period: 1, gt: '07:29', tno: 2, shirtNumber: '7', actionType: '2pt', subType: 'jumpShot', success: 0, x: 80, y: 76 },
    { actionNumber: 105, period: 2, gt: '06:51', tno: 1, shirtNumber: '34', actionType: '2pt', subType: 'layup', success: 1, x: 93, y: 52 },
    { actionNumber: 106, period: 2, gt: '06:10', tno: 2, shirtNumber: '8', actionType: 'turnover', subType: 'badPass', success: 0, x: 72, y: 44 },
    { actionNumber: 107, period: 2, gt: '05:48', tno: 1, shirtNumber: '11', actionType: '2pt', subType: 'fastbreakLayup', qualifiers: ['fastbreak'], success: 1, x: 94, y: 50 },
    { actionNumber: 108, period: 2, gt: '04:33', tno: 2, shirtNumber: '12', actionType: '3pt', subType: 'jumpShot', success: 1, x: 92, y: 92 },
    { actionNumber: 109, period: 3, gt: '07:40', tno: 1, shirtNumber: '23', actionType: '3pt', subType: 'jumpShot', success: 1, x: 69, y: 52 },
    { actionNumber: 110, period: 3, gt: '06:12', tno: 2, shirtNumber: '44', actionType: '2pt', subType: 'dunk', success: 1, x: 94, y: 48 },
    { actionNumber: 111, period: 3, gt: '04:08', tno: 1, shirtNumber: '4', actionType: '2pt', subType: 'floater', success: 0, x: 85, y: 46 },
    { actionNumber: 112, period: 4, gt: '03:19', tno: 2, shirtNumber: '15', actionType: '3pt', subType: 'jumpShot', success: 0, x: 68, y: 74 },
    { actionNumber: 113, period: 4, gt: '02:04', tno: 1, shirtNumber: '9', actionType: '3pt', subType: 'jumpShot', success: 1, x: 91, y: 91 },
    { actionNumber: 114, period: 4, gt: '01:12', tno: 2, shirtNumber: '7', actionType: 'turnover', subType: 'ballHandling', success: 0, x: 81, y: 68 },
  ],
};
