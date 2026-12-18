import {
  BasePositionArchetype,
  BenchmarkConfigMap,
  PositionDefinition,
  TeamPlayerProfile,
} from '../types/aureon';

export const BASE_ARCHETYPES: BasePositionArchetype[] = ['PG', 'SG', 'SF', 'PF', 'C'];

export const DEFAULT_POSITION_BENCHMARKS: BenchmarkConfigMap = {
  PG: {
    ftRedMax: 74,
    ftEmeraldMin: 86,
    threeRedMax: 30,
    threeEmeraldMin: 38,
    fgRedMax: 41,
    fgEmeraldMin: 48,
  },
  SG: {
    ftRedMax: 74,
    ftEmeraldMin: 85,
    threeRedMax: 32,
    threeEmeraldMin: 39,
    fgRedMax: 42,
    fgEmeraldMin: 49,
  },
  SF: {
    ftRedMax: 68,
    ftEmeraldMin: 81,
    threeRedMax: 29,
    threeEmeraldMin: 37,
    fgRedMax: 44,
    fgEmeraldMin: 51,
  },
  PF: {
    ftRedMax: 62,
    ftEmeraldMin: 76,
    threeRedMax: 25,
    threeEmeraldMin: 32,
    fgRedMax: 47,
    fgEmeraldMin: 55,
  },
  C: {
    ftRedMax: 58,
    ftEmeraldMin: 73,
    threeRedMax: 22,
    threeEmeraldMin: 32,
    fgRedMax: 52,
    fgEmeraldMin: 61,
  },
};

export const DEFAULT_POSITIONS: PositionDefinition[] = [
  {
    id: 'pos-PG',
    code: 'PG',
    name: 'Point Guard',
    baseArchetype: 'PG',
    isSystem: true,
    thresholds: { ...DEFAULT_POSITION_BENCHMARKS.PG },
  },
  {
    id: 'pos-SG',
    code: 'SG',
    name: 'Shooting Guard',
    baseArchetype: 'SG',
    isSystem: true,
    thresholds: { ...DEFAULT_POSITION_BENCHMARKS.SG },
  },
  {
    id: 'pos-SF',
    code: 'SF',
    name: 'Small Forward',
    baseArchetype: 'SF',
    isSystem: true,
    thresholds: { ...DEFAULT_POSITION_BENCHMARKS.SF },
  },
  {
    id: 'pos-PF',
    code: 'PF',
    name: 'Power Forward',
    baseArchetype: 'PF',
    isSystem: true,
    thresholds: { ...DEFAULT_POSITION_BENCHMARKS.PF },
  },
  {
    id: 'pos-C',
    code: 'C',
    name: 'Center',
    baseArchetype: 'C',
    isSystem: true,
    thresholds: { ...DEFAULT_POSITION_BENCHMARKS.C },
  },
];

export type BenchmarkGrade = 'emerald' | 'gold' | 'red';

export interface PlayerBenchmarkBadge {
  id: string;
  metric: 'FT%' | '3P%' | 'FG%' | 'AST/TO';
  label: string;
  valueDisplay: string;
  grade: BenchmarkGrade;
  detail: string;
}

export function getPrimaryPosition(player: {
  primaryPosition?: string;
  position?: string;
}): string {
  return (player.primaryPosition || player.position || 'PG').trim();
}

export function formatPlayerPosition(player: {
  primaryPosition?: string;
  secondaryPosition?: string;
  position?: string;
}): string {
  const prim = getPrimaryPosition(player);
  const sec = player.secondaryPosition?.trim();
  if (sec && sec !== prim) {
    return `${prim} / ${sec}`;
  }
  return prim;
}

export function normalizePlayerProfile(player: TeamPlayerProfile): TeamPlayerProfile {
  const prim = getPrimaryPosition(player);
  return {
    ...player,
    primaryPosition: prim,
    position: prim,
    ...(player.secondaryPosition && player.secondaryPosition !== prim
      ? { secondaryPosition: player.secondaryPosition }
      : { secondaryPosition: undefined }),
  };
}

export function resolvePositionDef(
  code: string,
  positions: PositionDefinition[] = DEFAULT_POSITIONS
): PositionDefinition {
  const exact = positions.find(
    (p) => p.code.toUpperCase() === code.trim().toUpperCase()
  );
  if (exact) return exact;
  return positions[0] ?? DEFAULT_POSITIONS[0];
}

export function evaluatePlayerBenchmarks(
  player: TeamPlayerProfile,
  positions: PositionDefinition[] = DEFAULT_POSITIONS
): PlayerBenchmarkBadge[] {
  const primaryCode = getPrimaryPosition(player);
  const posDef = resolvePositionDef(primaryCode, positions);
  const th = posDef.thresholds;
  const isBig = posDef.baseArchetype === 'C' || posDef.baseArchetype === 'PF';
  const badges: PlayerBenchmarkBadge[] = [];

  // 1. Free-Throw Grade (primary position-relative)
  const ft = player.stats.ftPct;
  if (ft < th.ftRedMax) {
    badges.push({
      id: `${player.id}-ft`,
      metric: 'FT%',
      label: 'Poor FT Target',
      valueDisplay: `${ft.toFixed(0)}%`,
      grade: 'red',
      detail: `${posDef.code} floor is ${th.ftRedMax}% — viable late-game foul target.`,
    });
  } else if (ft >= th.ftEmeraldMin) {
    badges.push({
      id: `${player.id}-ft`,
      metric: 'FT%',
      label: 'Safe FT Shooter',
      valueDisplay: `${ft.toFixed(0)}%`,
      grade: 'emerald',
      detail: `Above ${posDef.code} elite mark (${th.ftEmeraldMin}%).`,
    });
  } else {
    badges.push({
      id: `${player.id}-ft`,
      metric: 'FT%',
      label: `Average ${posDef.code} FT`,
      valueDisplay: `${ft.toFixed(0)}%`,
      grade: 'gold',
      detail: `Within ${posDef.code} normal band (${th.ftRedMax}–${th.ftEmeraldMin - 1}%).`,
    });
  }

  // 2. Three-Point Grade (primary position-relative)
  const tp = player.stats.threePct;
  if (tp >= th.threeEmeraldMin) {
    badges.push({
      id: `${player.id}-3p`,
      metric: '3P%',
      label: isBig ? 'Stretch Threat' : 'Elite Spacer',
      valueDisplay: `${tp.toFixed(0)}%`,
      grade: 'emerald',
      detail: `${posDef.code} shooting >= ${th.threeEmeraldMin}% — close out high.`,
    });
  } else if (tp < th.threeRedMax) {
    badges.push({
      id: `${player.id}-3p`,
      metric: '3P%',
      label: 'Go Under / Dare',
      valueDisplay: `${tp.toFixed(0)}%`,
      grade: 'red',
      detail: `Below ${posDef.code} floor (${th.threeRedMax}%) — help off in gaps.`,
    });
  } else {
    badges.push({
      id: `${player.id}-3p`,
      metric: '3P%',
      label: isBig ? 'Respect Pop' : 'Go Under',
      valueDisplay: `${tp.toFixed(0)}%`,
      grade: 'gold',
      detail: `Moderate ${posDef.code} range (${th.threeRedMax}–${th.threeEmeraldMin - 1}%).`,
    });
  }

  // 3. Field-Goal Efficiency Grade
  const fg = player.stats.fgPct;
  if (fg >= th.fgEmeraldMin) {
    badges.push({
      id: `${player.id}-fg`,
      metric: 'FG%',
      label: 'High Efficiency',
      valueDisplay: `${fg.toFixed(0)}%`,
      grade: 'emerald',
      detail: `Above ${posDef.code} benchmark (${th.fgEmeraldMin}%).`,
    });
  } else if (fg < th.fgRedMax) {
    badges.push({
      id: `${player.id}-fg`,
      metric: 'FG%',
      label: 'Low Efficiency',
      valueDisplay: `${fg.toFixed(0)}%`,
      grade: 'red',
      detail: `Below ${posDef.code} floor (${th.fgRedMax}%).`,
    });
  } else {
    badges.push({
      id: `${player.id}-fg`,
      metric: 'FG%',
      label: 'Avg Efficiency',
      valueDisplay: `${fg.toFixed(0)}%`,
      grade: 'gold',
      detail: `Normal ${posDef.code} conversion band.`,
    });
  }

  return badges;
}

export function getPositionLabel(
  code: string,
  positions: PositionDefinition[] = DEFAULT_POSITIONS
): string {
  const found = positions.find((p) => p.code.toUpperCase() === code.trim().toUpperCase());
  if (found) return found.name;
  return code;
}

// Client-side portrait compressor -> small Base64 JPEG (~8-16KB) safe for localStorage
export async function compressImageToBase64(
  file: File,
  maxSize = 220,
  quality = 0.72
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        canvas.width = targetW;
        canvas.height = targetH;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
