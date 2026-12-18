import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Radio,
  FlaskConical,
  ClipboardCheck,
  Film,
  BarChart3,
  LogIn,
  LogOut,
  Plus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Check,
  FolderArchive,
  Users,
  Sun,
  Moon,
} from 'lucide-react';
import { useTheme } from './context/ThemeContext';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  DEFAULT_TEAM_ACCOUNTS,
  GAME_META,
  generateMockGame,
} from './data/mockGame';
import {
  ClipNote,
  DefensiveCoverage,
  HeadCoachProfile,
  NavTab,
  OpponentTeamProfile,
  PositionDefinition,
  Possession,
  PossessionAction,
  PracticeFocusItem,
  RepoBin,
  RepoClipItem,
  RepoFolder,
  TeamAccount,
  TeamPlayerProfile,
  TelestrationAnnotation,
} from './types/aureon';
import {
  computeExecutiveScorecard,
  computeScoreSummary,
  formatGameClock,
  formatSetLabel,
} from './utils/analytics';
import { DEFAULT_POSITIONS, normalizePlayerProfile } from './utils/benchmarks';
import { FibaImportResult } from './utils/fibaLiveStatsParser';
import {
  createSeedClientRoster,
  createSeedOpponentRoster,
  createSeedOpponentTeam,
} from './data/seedTeamsAndCoaches';
import {
  auth,
  db,
  ensureTeamWorkspace,
  handleFirestoreError,
  OperationType,
  signInWithGoogle,
  signOutCoach,
} from './lib/firebase';
import { LiveGameView } from './components/LiveGameView';
import { PracticeLabView } from './components/PracticeLabView';
import { FormulaScorecardView } from './components/FormulaScorecardView';
import { ScoutingClipsView } from './components/ScoutingClipsView';
import { AnalyticsView } from './components/AnalyticsView';
import { CreateTeamModal } from './components/CreateTeamModal';
import { RepositoryView } from './components/RepositoryView';
import { SaveToBinModal } from './components/SaveToBinPopover';
import { TeamsCoachingView } from './components/TeamsCoachingView';
import { FibaJsonImportModal } from './components/FibaJsonImportModal';

const CLIP_NOTES_STORAGE_KEY = 'aureon_coach_clip_notes_v1';
const LOCAL_LIVE_LOG_KEY = 'aureon_coach_live_logged_v1';
const LOCAL_LIVE_ACTIONS_KEY = 'aureon_coach_live_actions_v1';
const TEAM_ACCOUNTS_STORAGE_KEY = 'aureon_coach_team_accounts_v1';
const ACTIVE_TEAM_STORAGE_KEY = 'aureon_coach_active_team_id_v1';
const REPO_FOLDERS_KEY = 'aureon_coach_repo_folders_v1';
const REPO_BINS_KEY = 'aureon_coach_repo_bins_v1';
const REPO_CLIPS_KEY = 'aureon_coach_repo_clips_v1';
const PLAYERS_STORAGE_KEY = 'aureon_coach_players_v1';
const OPPONENTS_STORAGE_KEY = 'aureon_coach_opponents_v1';
const POSITIONS_STORAGE_KEY = 'aureon_coach_positions_v1';
const PRACTICE_FOCUS_STORAGE_KEY = 'aureon_coach_practice_focus_v1';
const SIDEBAR_COLLAPSED_KEY = 'aureon_coach_sidebar_collapsed_v1';
const IMPORTED_POSSESSIONS_KEY = 'aureon_coach_imported_poss_v1';

function createStarterBins(teamAccountId: string): RepoBin[] {
  const now = new Date().toISOString();
  return [
    {
      id: `bin-${teamAccountId}-halftime`,
      team_account_id: teamAccountId,
      folder_id: null,
      name: 'Halftime Adjustments',
      createdAt: now,
    },
    {
      id: `bin-${teamAccountId}-opp-pnr`,
      team_account_id: teamAccountId,
      folder_id: null,
      name: 'Opponent PnR Scouts',
      createdAt: now,
    },
    {
      id: `bin-${teamAccountId}-practice`,
      team_account_id: teamAccountId,
      folder_id: null,
      name: 'Practice Rule Fixes',
      createdAt: now,
    },
  ];
}

function createStarterRepoClips(teamAccountId: string): RepoClipItem[] {
  const now = new Date().toISOString();
  return [
    {
      id: `rc-${teamAccountId}-1`,
      team_account_id: teamAccountId,
      bin_id: `bin-${teamAccountId}-halftime`,
      possession_id: 'POS-004',
      note: 'Drop coverage gave #7 Brooks a clean lane. Switch to ICE on second-half Empty Corner reps.',
      addedAt: now,
    },
    {
      id: `rc-${teamAccountId}-2`,
      team_account_id: teamAccountId,
      bin_id: `bin-${teamAccountId}-opp-pnr`,
      possession_id: 'POS-006',
      note: 'Model Hard Hedge <= 0.90m on #8 Petrovic forcing high-elbow turnover.',
      addedAt: now,
    },
  ];
}

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'live', label: 'Live Game', shortLabel: 'Live', icon: Radio },
  { id: 'practice', label: 'Practice Lab', shortLabel: 'Practice', icon: FlaskConical },
  { id: 'formula', label: 'Formula Scorecard', shortLabel: 'Formula', icon: ClipboardCheck },
  { id: 'scouting', label: 'Scouting & Clips', shortLabel: 'Clips', icon: Film },
  { id: 'analytics', label: 'Analytics', shortLabel: 'Stats', icon: BarChart3 },
  { id: 'teams', label: 'Teams & Coaching', shortLabel: 'Teams', icon: Users },
  { id: 'repository', label: 'Repository', shortLabel: 'Repo', icon: FolderArchive },
];

interface StoredLoggedRecord {
  id: string;
  team_account_id: string;
  source_pos_id: string;
  period: number;
  game_clock_ms: number;
  shot_clock_ms: number;
  offense_team: 'OUR' | 'OPP';
  detected_set: string;
  ai_suggested_set: string;
  defensive_coverage: DefensiveCoverage;
  ball_handler_id: string;
  drive_direction: Possession['drive_direction'];
  outcome: Possession['outcome'];
  points: number;
  hedge_distance_m?: number;
  confidence_pct?: number;
}

function hydrateLoggedPossession(
  rec: StoredLoggedRecord,
  basePossessions: Possession[],
  localActionsMap: Record<string, PossessionAction[]>
): Possession {
  const template =
    basePossessions.find((p) => p.id === rec.source_pos_id) ?? basePossessions[0];
  return {
    id: rec.id,
    team_account_id: rec.team_account_id,
    period: rec.period,
    game_clock_ms: rec.game_clock_ms,
    shot_clock_ms: rec.shot_clock_ms,
    offense_team: rec.offense_team,
    detected_set: rec.detected_set,
    ai_suggested_set: rec.ai_suggested_set,
    defensive_coverage: rec.defensive_coverage,
    ball_handler_id: rec.ball_handler_id,
    drive_direction: rec.drive_direction,
    outcome: rec.outcome,
    points: rec.points,
    ...(typeof rec.hedge_distance_m === 'number' ? { hedge_distance_m: rec.hedge_distance_m } : {}),
    actions: localActionsMap[rec.id] ?? template.actions,
    frames: template.frames,
  };
}

const DARK_LOGO_SRC = '/assets/aistudio/aureoncoachblack_9711a3b2.png';
const LIGHT_LOGO_SRC = '/assets/aistudio/aureoncoachwhite_79b2c9eb.png';

interface BrandLogoProps {
  mode?: 'expanded' | 'collapsed' | 'mobile';
}

const BrandLogo: React.FC<BrandLogoProps> = ({ mode = 'expanded' }) => {
  const { isDark } = useTheme();
  const [imgFailed, setImgFailed] = useState(false);

  const logoSrc = isDark ? DARK_LOGO_SRC : LIGHT_LOGO_SRC;
  const blendClass = isDark ? 'mix-blend-lighten' : 'mix-blend-multiply';

  useEffect(() => {
    setImgFailed(false);
  }, [logoSrc]);

  if (mode === 'mobile') {
    return (
      <div className="h-11 w-32 overflow-hidden flex items-center justify-center shrink-0">
        {!imgFailed ? (
          <img
            src={logoSrc}
            alt="Aureon Coach"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={`w-full h-full object-contain scale-[1.4] ${blendClass} select-none pointer-events-none`}
          />
        ) : (
          <span className="font-display font-extrabold tracking-tight text-slate-900 dark:text-white text-xs">
            Aureon <span className="text-[#B48A1E] dark:text-[#F3D06B]">Coach</span>
          </span>
        )}
      </div>
    );
  }

  if (mode === 'collapsed') {
    return (
      <div
        className="w-10 h-10 rounded-lg overflow-hidden flex items-center justify-center bg-[radial-gradient(circle_at_center,rgba(197,155,39,0.12)_0%,transparent_72%)] dark:bg-[radial-gradient(circle_at_center,rgba(212,175,55,0.16)_0%,transparent_72%)] border border-[#B48A1E]/35 dark:border-[#D4AF37]/30 shrink-0"
        title="Aureon Coach"
      >
        {!imgFailed ? (
          <img
            src={logoSrc}
            alt="Aureon Coach"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className={`w-full h-full object-contain scale-[2.2] -translate-y-1 ${blendClass} select-none pointer-events-none`}
          />
        ) : (
          <span className="font-display font-extrabold text-sm text-[#B48A1E] dark:text-[#F3D06B]">AC</span>
        )}
      </div>
    );
  }

  return (
    <div className="w-full h-16 flex items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_center,rgba(197,155,39,0.09)_0%,transparent_70%)] dark:bg-[radial-gradient(circle_at_center,rgba(212,175,55,0.11)_0%,transparent_70%)]">
      {!imgFailed ? (
        <img
          src={logoSrc}
          alt="Aureon Coach"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`w-full h-full object-contain scale-[1.45] ${blendClass} select-none pointer-events-none`}
        />
      ) : (
        <span className="font-display font-extrabold tracking-tight text-slate-900 dark:text-white text-base">
          Aureon <span className="text-[#B48A1E] dark:text-[#F3D06B]">Coach</span>
        </span>
      )}
    </div>
  );
};

export default function App() {
  const { isDark, toggleTheme } = useTheme();
  // Collapsible Sidebar state (persisted in localStorage)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(sidebarCollapsed));
    } catch {
      // Ignore storage errors
    }
  }, [sidebarCollapsed]);

  // Multi-Tenant SaaS Team Accounts
  const [teamAccounts, setTeamAccounts] = useState<TeamAccount[]>(() => {
    try {
      const raw = localStorage.getItem(TEAM_ACCOUNTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as TeamAccount[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Ignore storage access errors
    }
    return DEFAULT_TEAM_ACCOUNTS;
  });

  const [activeTeamId, setActiveTeamId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(ACTIVE_TEAM_STORAGE_KEY);
      if (saved) return saved;
    } catch {
      // Ignore storage access errors
    }
    return DEFAULT_TEAM_ACCOUNTS[0].id;
  });

  const [switcherOpen, setSwitcherOpen] = useState<boolean>(false);
  const [createModalOpen, setCreateModalOpen] = useState<boolean>(false);
  const [fibaImportModalOpen, setFibaImportModalOpen] = useState<boolean>(false);

  const activeTeam = useMemo<TeamAccount>(
    () =>
      teamAccounts.find((t) => t.id === activeTeamId) ??
      teamAccounts[0] ??
      DEFAULT_TEAM_ACCOUNTS[0],
    [teamAccounts, activeTeamId]
  );

  useEffect(() => {
    try {
      localStorage.setItem(TEAM_ACCOUNTS_STORAGE_KEY, JSON.stringify(teamAccounts));
    } catch {
      // Ignore quota errors
    }
  }, [teamAccounts]);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_TEAM_STORAGE_KEY, activeTeam.id);
    } catch {
      // Ignore quota errors
    }
  }, [activeTeam.id]);

  // Base tracking game data deterministically scoped to activeTeam.id
  const basePossessions = useMemo<Possession[]>(
    () => generateMockGame(activeTeam.id),
    [activeTeam.id]
  );

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<NavTab>('live');
  const [selectedPossessionId, setSelectedPossessionId] = useState<string>(
    basePossessions[1]?.id ?? basePossessions[0].id
  );
  const [pendingScoutPlayer, setPendingScoutPlayer] = useState<string | 'ALL'>('ALL');
  const [pendingScoutSet, setPendingScoutSet] = useState<string | 'ALL'>('ALL');
  const [pendingScoutCoverage, setPendingScoutCoverage] = useState<DefensiveCoverage | 'ALL'>('ALL');

  const [localLoggedRecords, setLocalLoggedRecords] = useState<StoredLoggedRecord[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_LIVE_LOG_KEY);
      if (raw) return JSON.parse(raw) as StoredLoggedRecord[];
    } catch {
      // Ignore storage access errors
    }
    return [];
  });

  const [localActionsMap, setLocalActionsMap] = useState<Record<string, PossessionAction[]>>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_LIVE_ACTIONS_KEY);
      if (raw) return JSON.parse(raw) as Record<string, PossessionAction[]>;
    } catch {
      // Ignore storage errors
    }
    return {};
  });

  const [importedPossessions, setImportedPossessions] = useState<Possession[]>(() => {
    try {
      const raw = localStorage.getItem(IMPORTED_POSSESSIONS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Possession[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });

  const [cloudLoggedRecords, setCloudLoggedRecords] = useState<StoredLoggedRecord[]>([]);

  const [clipNotes, setClipNotes] = useState<Record<string, ClipNote>>(() => {
    try {
      const raw = localStorage.getItem(CLIP_NOTES_STORAGE_KEY);
      if (raw) return JSON.parse(raw) as Record<string, ClipNote>;
    } catch {
      // Ignore storage access errors
    }
    return {
      'POS-004': {
        possessionId: 'POS-004',
        bookmarked: true,
        note: 'Drop coverage gave #7 Brooks clean right-hand lane in Empty Corner. Switch to ICE.',
        updatedAt: '2026-12-18T08:45:00Z',
      },
      'POS-006': {
        possessionId: 'POS-006',
        bookmarked: true,
        note: 'Model Hard Hedge (<= 0.90m) on #8 Petrovic forcing high-elbow turnover.',
        updatedAt: '2026-12-18T08:46:00Z',
      },
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem(CLIP_NOTES_STORAGE_KEY, JSON.stringify(clipNotes));
    } catch {
      // Ignore quota errors
    }
  }, [clipNotes]);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_LIVE_LOG_KEY, JSON.stringify(localLoggedRecords));
    } catch {
      // Ignore quota errors
    }
  }, [localLoggedRecords]);

  useEffect(() => {
    try {
      localStorage.setItem(LOCAL_LIVE_ACTIONS_KEY, JSON.stringify(localActionsMap));
    } catch {
      // Ignore quota errors
    }
  }, [localActionsMap]);

  useEffect(() => {
    try {
      localStorage.setItem(IMPORTED_POSSESSIONS_KEY, JSON.stringify(importedPossessions));
    } catch {
      // Ignore quota errors
    }
  }, [importedPossessions]);

  // Repository Folders, Bins & Clips
  const [repoFolders, setRepoFolders] = useState<RepoFolder[]>(() => {
    try {
      const raw = localStorage.getItem(REPO_FOLDERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as RepoFolder[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });

  const [repoBins, setRepoBins] = useState<RepoBin[]>(() => {
    try {
      const raw = localStorage.getItem(REPO_BINS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as RepoBin[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_TEAM_ACCOUNTS.flatMap((t) => createStarterBins(t.id));
  });

  const [repoClips, setRepoClips] = useState<RepoClipItem[]>(() => {
    try {
      const raw = localStorage.getItem(REPO_CLIPS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as RepoClipItem[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_TEAM_ACCOUNTS.flatMap((t) => createStarterRepoClips(t.id));
  });

  const [saveToBinPossessionId, setSaveToBinPossessionId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(REPO_FOLDERS_KEY, JSON.stringify(repoFolders));
    } catch {
      // Ignore quota errors
    }
  }, [repoFolders]);

  useEffect(() => {
    try {
      localStorage.setItem(REPO_BINS_KEY, JSON.stringify(repoBins));
    } catch {
      // Ignore quota errors
    }
  }, [repoBins]);

  useEffect(() => {
    try {
      localStorage.setItem(REPO_CLIPS_KEY, JSON.stringify(repoClips));
    } catch {
      // Ignore quota errors
    }
  }, [repoClips]);

  // Dynamic Custom Positions (localStorage-persisted)
  const [positions, setPositions] = useState<PositionDefinition[]>(() => {
    try {
      const raw = localStorage.getItem(POSITIONS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PositionDefinition[];
        if (Array.isArray(parsed) && parsed.length >= 5) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_POSITIONS;
  });

  useEffect(() => {
    try {
      localStorage.setItem(POSITIONS_STORAGE_KEY, JSON.stringify(positions));
    } catch {
      // Ignore quota errors
    }
  }, [positions]);

  // Practice-to-Game Focus Plan Items (localStorage-persisted, scoped per TeamAccount)
  const [practiceFocusItems, setPracticeFocusItems] = useState<PracticeFocusItem[]>(() => {
    try {
      const raw = localStorage.getItem(PRACTICE_FOCUS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PracticeFocusItem[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return [];
  });

  useEffect(() => {
    try {
      localStorage.setItem(PRACTICE_FOCUS_STORAGE_KEY, JSON.stringify(practiceFocusItems));
    } catch {
      // Ignore quota errors
    }
  }, [practiceFocusItems]);

  // Dynamic Teams, Rosters & Head Coaches (localStorage-persisted)
  const [opponentTeams, setOpponentTeams] = useState<OpponentTeamProfile[]>(() => {
    try {
      const raw = localStorage.getItem(OPPONENTS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as OpponentTeamProfile[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_TEAM_ACCOUNTS.map((t) => createSeedOpponentTeam(t.id));
  });

  const [teamPlayers, setTeamPlayers] = useState<TeamPlayerProfile[]>(() => {
    try {
      const raw = localStorage.getItem(PLAYERS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as TeamPlayerProfile[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map(normalizePlayerProfile);
        }
      }
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_TEAM_ACCOUNTS.flatMap((t) => {
      const seedOpp = createSeedOpponentTeam(t.id);
      return [...createSeedClientRoster(t), ...createSeedOpponentRoster(t.id, seedOpp.id)];
    });
  });

  useEffect(() => {
    try {
      localStorage.setItem(OPPONENTS_STORAGE_KEY, JSON.stringify(opponentTeams));
    } catch {
      // Ignore quota errors
    }
  }, [opponentTeams]);

  useEffect(() => {
    try {
      localStorage.setItem(PLAYERS_STORAGE_KEY, JSON.stringify(teamPlayers));
    } catch {
      // Ignore quota errors
    }
  }, [teamPlayers]);

  // Firebase Auth readiness gate
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        await ensureTeamWorkspace(nextUser.uid, activeTeam.name);
      } else {
        setCloudLoggedRecords([]);
      }
    });
    return unsubscribe;
  }, [activeTeam.name]);

  // Real-time Firestore listener scoped strictly to authenticated tenant owner
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) return;

    const possPath = `teams/${uid}/possessions`;
    const possQuery = query(
      collection(db, possPath),
      where('ownerId', '==', uid),
      limit(100)
    );
    const unsubPoss = onSnapshot(
      possQuery,
      (snapshot) => {
        const docs: StoredLoggedRecord[] = [];
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          docs.push({
            id: String(d.id),
            team_account_id: String(d.team_account_id ?? DEFAULT_TEAM_ACCOUNTS[0].id),
            source_pos_id: String(d.source_pos_id),
            period: Number(d.period),
            game_clock_ms: Number(d.game_clock_ms),
            shot_clock_ms: Number(d.shot_clock_ms),
            offense_team: d.offense_team === 'OUR' ? 'OUR' : 'OPP',
            detected_set: String(d.detected_set),
            ai_suggested_set: String(d.ai_suggested_set),
            defensive_coverage: d.defensive_coverage as DefensiveCoverage,
            ball_handler_id: String(d.ball_handler_id),
            drive_direction: d.drive_direction as Possession['drive_direction'],
            outcome: d.outcome as Possession['outcome'],
            points: Number(d.points),
            ...(typeof d.hedge_distance_m === 'number'
              ? { hedge_distance_m: d.hedge_distance_m }
              : {}),
            ...(typeof d.confidence_pct === 'number'
              ? { confidence_pct: d.confidence_pct }
              : {}),
          });
        });
        setCloudLoggedRecords(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, possPath);
      }
    );

    const notesPath = `teams/${uid}/clipNotes`;
    const notesQuery = query(
      collection(db, notesPath),
      where('ownerId', '==', uid),
      limit(100)
    );
    const unsubNotes = onSnapshot(
      notesQuery,
      (snapshot) => {
        setClipNotes((prev) => {
          const next = { ...prev };
          snapshot.forEach((docSnap) => {
            const d = docSnap.data();
            next[String(d.possessionId)] = {
              possessionId: String(d.possessionId),
              bookmarked: Boolean(d.bookmarked),
              note: String(d.note ?? ''),
              updatedAt: new Date().toISOString(),
            };
          });
          return next;
        });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, notesPath);
      }
    );

    return () => {
      unsubPoss();
      unsubNotes();
    };
  }, [authReady, uid]);

  // Scope logged & imported possessions strictly to the active TeamAccount
  const activeLoggedRecords = useMemo(() => {
    const source = uid ? cloudLoggedRecords : localLoggedRecords;
    return source.filter((r) => r.team_account_id === activeTeam.id);
  }, [uid, cloudLoggedRecords, localLoggedRecords, activeTeam.id]);

  const activeImportedPossessions = useMemo(
    () => importedPossessions.filter((p) => p.team_account_id === activeTeam.id),
    [importedPossessions, activeTeam.id]
  );

  // Unified reactive possession store for active TeamAccount
  const possessions = useMemo<Possession[]>(() => {
    const hydrated = activeLoggedRecords.map((r) =>
      hydrateLoggedPossession(r, basePossessions, localActionsMap)
    );
    return [...basePossessions, ...activeImportedPossessions, ...hydrated];
  }, [basePossessions, activeImportedPossessions, activeLoggedRecords, localActionsMap]);

  const handleConfirmPossession = useCallback(
    async ({
      basePossession,
      selectedCoverage,
      selectedSet,
      selectedActions,
      confidencePct,
      gameClockMs,
      shotClockMs,
    }: {
      basePossession: Possession;
      selectedCoverage: DefensiveCoverage;
      selectedSet: string;
      selectedActions: string[];
      confidencePct: number;
      gameClockMs: number;
      shotClockMs: number;
    }) => {
      const seqNum = (uid ? cloudLoggedRecords.length : localLoggedRecords.length) + 1;
      const newId = `LIVE-${String(seqNum).padStart(3, '0')}`;
      const sourceId = basePossession.id.startsWith('LIVE-') ? 'POS-002' : basePossession.id;

      // Save action tags locally (keeping Firestore payload strictly compliant with firestore.rules hasOnly)
      if (selectedActions.length > 0) {
        const mappedActions: PossessionAction[] = selectedActions.map((type, idx) => ({
          type,
          start_ms: 800 + idx * 1400,
          end_ms: Math.min(6200, 2600 + idx * 1400),
          primary_player_id: basePossession.ball_handler_id,
        }));
        setLocalActionsMap((prev) => ({ ...prev, [newId]: mappedActions }));
      }

      const record: StoredLoggedRecord = {
        id: newId,
        team_account_id: activeTeam.id,
        source_pos_id: sourceId,
        period: basePossession.period,
        game_clock_ms: Math.max(0, Math.min(900000, Math.round(gameClockMs))),
        shot_clock_ms: Math.max(0, Math.min(24000, Math.round(shotClockMs))),
        offense_team: basePossession.offense_team,
        detected_set: selectedSet.slice(0, 64),
        ai_suggested_set: basePossession.ai_suggested_set.slice(0, 100),
        defensive_coverage: selectedCoverage,
        ball_handler_id: basePossession.ball_handler_id.slice(0, 32),
        drive_direction: basePossession.drive_direction,
        outcome: basePossession.outcome,
        points: Math.max(0, Math.min(4, basePossession.points)),
        ...(typeof basePossession.hedge_distance_m === 'number'
          ? { hedge_distance_m: basePossession.hedge_distance_m }
          : {}),
        confidence_pct: Math.max(0, Math.min(100, Math.round(confidencePct))),
      };

      if (uid) {
        const path = `teams/${uid}/possessions/${newId}`;
        try {
          await setDoc(doc(db, 'teams', uid, 'possessions', newId), {
            ownerId: uid,
            teamId: uid,
            ...record,
            createdAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, path);
        }
      } else {
        setLocalLoggedRecords((prev) => [...prev, record]);
      }
    },
    [uid, cloudLoggedRecords.length, localLoggedRecords.length, activeTeam.id]
  );

  // Save Telestrated Frame to Playbook Diagrams Folder in Repository
  const handleSaveToPlaybook = useCallback(
    ({
      possession,
      annotations,
      freezeTimeMs,
    }: {
      possession: Possession;
      annotations: TelestrationAnnotation[];
      freezeTimeMs: number;
    }) => {
      const now = new Date().toISOString();
      const folderId = `fld-${activeTeam.id}-playbook-diagrams`;
      const binId = `bin-${activeTeam.id}-annotated-playbook`;

      setRepoFolders((prev) => {
        if (prev.some((f) => f.id === folderId)) return prev;
        return [
          ...prev,
          {
            id: folderId,
            team_account_id: activeTeam.id,
            name: 'Playbook Diagrams',
            createdAt: now,
          },
        ];
      });

      setRepoBins((prev) => {
        if (prev.some((b) => b.id === binId)) return prev;
        return [
          ...prev,
          {
            id: binId,
            team_account_id: activeTeam.id,
            folder_id: folderId,
            name: 'Annotated Playbook',
            createdAt: now,
          },
        ];
      });

      const diagramTitle = `${formatSetLabel(possession.detected_set)} · Q${possession.period} ${formatGameClock(possession.game_clock_ms)}`;
      const newClip: RepoClipItem = {
        id: `rc-pb-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        team_account_id: activeTeam.id,
        bin_id: binId,
        possession_id: possession.id,
        note: `Telestrated diagram (${annotations.length} marks) captured at ${(freezeTimeMs / 1000).toFixed(1)}s.`,
        addedAt: now,
        annotations,
        freezeTimeMs,
        diagramTitle,
      };
      setRepoClips((prev) => [newClip, ...prev]);
    },
    [activeTeam.id]
  );

  const handleToggleBookmark = useCallback(
    (id: string) => {
      const existing = clipNotes[id];
      const nextEntry: ClipNote = {
        possessionId: id,
        bookmarked: !(existing?.bookmarked ?? false),
        note: existing?.note ?? '',
        updatedAt: new Date().toISOString(),
      };

      setClipNotes((prev) => ({ ...prev, [id]: nextEntry }));

      if (uid) {
        const path = `teams/${uid}/clipNotes/${id}`;
        void setDoc(doc(db, 'teams', uid, 'clipNotes', id), {
          ownerId: uid,
          teamId: uid,
          possessionId: id,
          bookmarked: nextEntry.bookmarked,
          note: nextEntry.note.slice(0, 1000),
          updatedAt: serverTimestamp(),
        }).catch((error) => handleFirestoreError(error, OperationType.WRITE, path));
      }
    },
    [uid, clipNotes]
  );

  const handleSaveNote = useCallback((id: string, note: string) => {
    setClipNotes((prev) => {
      const existing = prev[id];
      return {
        ...prev,
        [id]: {
          possessionId: id,
          bookmarked: existing?.bookmarked ?? false,
          note: note.slice(0, 1000),
          updatedAt: new Date().toISOString(),
        },
      };
    });
  }, []);

  const handleCreateTeamAccount = useCallback((account: TeamAccount) => {
    const seedOpp = createSeedOpponentTeam(account.id);
    setTeamAccounts((prev) => [...prev, account]);
    setRepoBins((prev) => [...prev, ...createStarterBins(account.id)]);
    setOpponentTeams((prev) => [...prev, seedOpp]);
    setTeamPlayers((prev) => [
      ...prev,
      ...createSeedClientRoster(account),
      ...createSeedOpponentRoster(account.id, seedOpp.id),
    ]);
    setActiveTeamId(account.id);
    setSelectedPossessionId('POS-002');
    setSwitcherOpen(false);
  }, []);

  const handleSwitchTeam = useCallback((teamId: string) => {
    setActiveTeamId(teamId);
    setSelectedPossessionId('POS-002');
    setSwitcherOpen(false);
  }, []);

  const handleSignIn = useCallback(async () => {
    await signInWithGoogle();
  }, []);

  const handleSignOut = useCallback(async () => {
    await signOutCoach();
  }, []);

  const handleReplayOnCourt = useCallback((id: string) => {
    setSelectedPossessionId(id);
    setActiveTab('live');
  }, []);

  const handleJumpToScouting = useCallback((playerId: string) => {
    setPendingScoutPlayer(playerId);
    setActiveTab('scouting');
  }, []);

  const clearPendingScout = useCallback(() => {
    setPendingScoutPlayer('ALL');
  }, []);

  const clearPendingTendency = useCallback(() => {
    setPendingScoutSet('ALL');
    setPendingScoutCoverage('ALL');
  }, []);

  const handleViewPlayerClips = useCallback((player: TeamPlayerProfile) => {
    if (player.linkedTrackingId) {
      setPendingScoutPlayer(player.linkedTrackingId);
    } else {
      const fallbackId = player.squadId === 'CLIENT' ? 'our-4' : 'opp-8';
      setPendingScoutPlayer(fallbackId);
    }
    setActiveTab('scouting');
  }, []);

  const handleJumpToSetClips = useCallback(
    (setFilter: string, coverageFilter?: DefensiveCoverage) => {
      setPendingScoutSet(setFilter);
      setPendingScoutCoverage(coverageFilter ?? 'ALL');
      setActiveTab('scouting');
    },
    []
  );

  // Practice-to-Game Focus Bridge handlers
  const handleSendToNextPractice = useCallback(
    (item: Omit<PracticeFocusItem, 'id' | 'addedAt'>) => {
      setPracticeFocusItems((prev) => {
        const exists = prev.some(
          (existing) =>
            existing.team_account_id === item.team_account_id &&
            existing.sourceKey === item.sourceKey
        );
        if (exists) return prev;
        return [
          {
            ...item,
            id: `pf-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            addedAt: new Date().toISOString(),
          },
          ...prev,
        ];
      });
    },
    []
  );

  const handleUpdateFocusDrillNote = useCallback((id: string, drillNote: string) => {
    setPracticeFocusItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, drillNote } : item))
    );
  }, []);

  const handleRemoveFocusItem = useCallback((id: string) => {
    setPracticeFocusItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  // Teams & Coaching CRUD handlers scoped strictly to activeTeam.id
  const handleSavePlayer = useCallback((player: TeamPlayerProfile) => {
    const normalized = normalizePlayerProfile(player);
    setTeamPlayers((prev) => {
      const exists = prev.some((p) => p.id === normalized.id);
      if (exists) return prev.map((p) => (p.id === normalized.id ? normalized : p));
      return [...prev, normalized];
    });
  }, []);

  const handleDeletePlayer = useCallback((playerId: string) => {
    setTeamPlayers((prev) => prev.filter((p) => p.id !== playerId));
  }, []);

  const handleCreateOpponent = useCallback(
    (input: {
      name: string;
      code: string;
      city: string;
      primaryColor: string;
      coachName: string;
    }): OpponentTeamProfile => {
      const opp: OpponentTeamProfile = {
        id: `opp-team-${Date.now()}`,
        team_account_id: activeTeam.id,
        name: input.name,
        code: input.code,
        primaryColor: input.primaryColor,
        city: input.city,
        createdAt: new Date().toISOString(),
        headCoach: {
          name: input.coachName,
          systemStyle: 'Balanced Half-Court Offense',
          fullCourtPressPct: 12,
          zoneVsManTriggers: 'Primarily man-to-man; situational zone after dead balls.',
          timeoutThreshold: 'Calls TO after 7-0 opponent run.',
          foulUpThreeRule: 'Situational foul under 6.0s remaining.',
          endOfGameStyle: 'High ball-screen set for primary creator.',
          atoFavorites: [
            {
              id: `ato-${Date.now()}-1`,
              label: 'Horns Right PnR',
              category: 'ATO',
              setFilter: 'Horns_Right',
              note: 'Primary ATO alignment targeting elbow mismatch.',
            },
          ],
          slobBlobSets: [
            {
              id: `slob-${Date.now()}-1`,
              label: 'Delay Split Cut (SLOB)',
              category: 'SLOB',
              setFilter: 'Delay_Split',
              note: 'Sideline entry hitting high-post hub for split action.',
            },
          ],
        },
      };
      setOpponentTeams((prev) => [...prev, opp]);
      return opp;
    },
    [activeTeam.id]
  );

  const handleDeleteOpponent = useCallback((opponentId: string) => {
    setOpponentTeams((prev) => prev.filter((o) => o.id !== opponentId));
    setTeamPlayers((prev) => prev.filter((p) => p.squadId !== opponentId));
  }, []);

  const handleUpdateOpponentCoach = useCallback(
    (opponentId: string, coach: HeadCoachProfile) => {
      setOpponentTeams((prev) =>
        prev.map((o) => (o.id === opponentId ? { ...o, headCoach: coach } : o))
      );
    },
    []
  );

  const activeTeamPlayers = useMemo(
    () => teamPlayers.filter((p) => p.team_account_id === activeTeam.id),
    [teamPlayers, activeTeam.id]
  );

  const activeOpponents = useMemo(
    () => opponentTeams.filter((o) => o.team_account_id === activeTeam.id),
    [opponentTeams, activeTeam.id]
  );

  const activePracticeFocusItems = useMemo(
    () => practiceFocusItems.filter((i) => i.team_account_id === activeTeam.id),
    [practiceFocusItems, activeTeam.id]
  );

  // FIBA LiveStats JSON Import Handler
  const handleFibaImportConfirm = useCallback(
    (result: FibaImportResult, replaceExistingImported: boolean) => {
      // 1. Merge imported players into client & opponent rosters (updating matching jersey # or adding)
      if (result.clientPlayers.length > 0 || result.opponentPlayers.length > 0) {
        const incoming = [...result.clientPlayers, ...result.opponentPlayers].map(
          normalizePlayerProfile
        );
        setTeamPlayers((prev) => {
          const next = [...prev];
          for (const imp of incoming) {
            const existingIdx = next.findIndex(
              (p) =>
                p.team_account_id === activeTeam.id &&
                p.squadId === imp.squadId &&
                p.number === imp.number
            );
            if (existingIdx >= 0) {
              next[existingIdx] = {
                ...next[existingIdx],
                name: imp.name,
                primaryPosition: imp.primaryPosition,
                secondaryPosition: imp.secondaryPosition ?? next[existingIdx].secondaryPosition,
                position: imp.primaryPosition,
                heightCm: imp.heightCm,
                stats: imp.stats,
                scoutingNote: imp.scoutingNote,
              };
            } else {
              next.push(imp);
            }
          }
          return next;
        });
      }

      // 2. Append or replace imported possessions for this TeamAccount
      if (result.possessions.length > 0) {
        setImportedPossessions((prev) => {
          const others = replaceExistingImported
            ? prev.filter((p) => p.team_account_id !== activeTeam.id)
            : prev;
          return [...others, ...result.possessions];
        });
        setSelectedPossessionId(result.possessions[0].id);
      }
    },
    [activeTeam.id]
  );

  // Repository CRUD handlers scoped strictly to activeTeam.id
  const handleCreateFolder = useCallback(
    (name: string) => {
      const folder: RepoFolder = {
        id: `fld-${Date.now()}`,
        team_account_id: activeTeam.id,
        name,
        createdAt: new Date().toISOString(),
      };
      setRepoFolders((prev) => [...prev, folder]);
    },
    [activeTeam.id]
  );

  const handleRenameFolder = useCallback((id: string, name: string) => {
    setRepoFolders((prev) => prev.map((f) => (f.id === id ? { ...f, name } : f)));
  }, []);

  const handleDeleteFolder = useCallback((id: string) => {
    setRepoFolders((prev) => prev.filter((f) => f.id !== id));
    setRepoBins((prev) => prev.map((b) => (b.folder_id === id ? { ...b, folder_id: null } : b)));
  }, []);

  const handleCreateBin = useCallback(
    (name: string, folderId: string | null): RepoBin => {
      const bin: RepoBin = {
        id: `bin-${Date.now()}`,
        team_account_id: activeTeam.id,
        folder_id: folderId,
        name,
        createdAt: new Date().toISOString(),
      };
      setRepoBins((prev) => [...prev, bin]);
      return bin;
    },
    [activeTeam.id]
  );

  const handleRenameBin = useCallback((id: string, name: string) => {
    setRepoBins((prev) => prev.map((b) => (b.id === id ? { ...b, name } : b)));
  }, []);

  const handleDeleteBin = useCallback((id: string) => {
    setRepoBins((prev) => prev.filter((b) => b.id !== id));
    setRepoClips((prev) => prev.filter((c) => c.bin_id !== id));
  }, []);

  const handleSaveClipToBin = useCallback(
    (binId: string, possessionId: string, note: string) => {
      setRepoClips((prev) => {
        const existing = prev.find(
          (c) =>
            c.team_account_id === activeTeam.id &&
            c.bin_id === binId &&
            c.possession_id === possessionId
        );
        if (existing) {
          return prev.map((c) => (c.id === existing.id ? { ...c, note: note || c.note } : c));
        }
        return [
          ...prev,
          {
            id: `rc-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            team_account_id: activeTeam.id,
            bin_id: binId,
            possession_id: possessionId,
            note,
            addedAt: new Date().toISOString(),
          },
        ];
      });
    },
    [activeTeam.id]
  );

  const handleUpdateRepoClipNote = useCallback((clipItemId: string, note: string) => {
    setRepoClips((prev) => prev.map((c) => (c.id === clipItemId ? { ...c, note } : c)));
  }, []);

  const handleRemoveClipFromBin = useCallback((clipItemId: string) => {
    setRepoClips((prev) => prev.filter((c) => c.id !== clipItemId));
  }, []);

  const activeRepoFolders = useMemo(
    () => repoFolders.filter((f) => f.team_account_id === activeTeam.id),
    [repoFolders, activeTeam.id]
  );
  const activeRepoBins = useMemo(
    () => repoBins.filter((b) => b.team_account_id === activeTeam.id),
    [repoBins, activeTeam.id]
  );
  const activeRepoClips = useMemo(
    () => repoClips.filter((c) => c.team_account_id === activeTeam.id),
    [repoClips, activeTeam.id]
  );

  const saveToBinPossession = useMemo(
    () =>
      saveToBinPossessionId
        ? possessions.find((p) => p.id === saveToBinPossessionId) ?? null
        : null,
    [saveToBinPossessionId, possessions]
  );

  const scoreSummary = useMemo(() => computeScoreSummary(possessions), [possessions]);
  const executiveKpis = useMemo(
    () => computeExecutiveScorecard(possessions, activeTeam.code),
    [possessions, activeTeam.code]
  );
  const redAlertCount = useMemo(
    () => executiveKpis.filter((k) => k.status === 'red').length,
    [executiveKpis]
  );

  const loggedCount = activeLoggedRecords.length;

  return (
    <div className="min-h-screen bg-[#F4F5F7] dark:bg-[#0E0F12] text-[#0F172A] dark:text-white flex flex-col lg:flex-row transition-colors duration-150">
      {/* Compact & Collapsible Desktop Left Sidebar (w-48 expanded / w-16 collapsed) */}
      <aside
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-0 bg-white dark:bg-[#18191D] border-r border-slate-200 dark:border-white/[0.06] z-30 transition-[width,background-color] duration-200 ${
          sidebarCollapsed ? 'lg:w-16' : 'lg:w-48'
        }`}
      >
        {/* Sleek Collapse / Expand Edge Toggle Button */}
        <button
          type="button"
          onClick={() => {
            setSidebarCollapsed((prev) => !prev);
            setSwitcherOpen(false);
          }}
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="absolute -right-3 top-5 z-40 w-6 h-6 rounded-full bg-white dark:bg-[#18191D] border border-slate-300 dark:border-white/[0.14] hover:border-[#B48A1E] dark:hover:border-[#D4AF37] text-slate-500 dark:text-neutral-400 hover:text-[#B48A1E] dark:hover:text-[#F3D06B] flex items-center justify-center shadow-md dark:shadow-lg transition-colors cursor-pointer"
        >
          {sidebarCollapsed ? (
            <ChevronRight className="w-3.5 h-3.5" />
          ) : (
            <ChevronLeft className="w-3.5 h-3.5" />
          )}
        </button>

        {/* Aureon Coach SaaS Logo Header */}
        <div
          className={`flex items-center justify-center border-b border-slate-200 dark:border-white/10 ${
            sidebarCollapsed ? 'px-2 py-3' : 'px-3 py-3'
          }`}
        >
          <BrandLogo mode={sidebarCollapsed ? 'collapsed' : 'expanded'} />
        </div>

        {/* Team Workspace Account Switcher */}
        <div
          className={`border-b border-slate-200 dark:border-white/[0.06] relative ${
            sidebarCollapsed ? 'px-2 py-2.5 flex justify-center' : 'px-2.5 py-2.5'
          }`}
        >
          {!sidebarCollapsed && (
            <div className="text-[9px] font-semibold uppercase tracking-wider text-slate-500 dark:text-neutral-500 px-0.5 mb-1">
              Team Workspace
            </div>
          )}

          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => setSwitcherOpen((v) => !v)}
              title={`${activeTeam.name} (${activeTeam.code}) — Switch Team Workspace`}
              className="w-9 h-9 rounded-lg font-mono text-[10px] font-bold flex items-center justify-center text-white border border-slate-900/15 dark:border-white/20 hover:border-[#B48A1E] dark:hover:border-[#F3D06B] transition-colors cursor-pointer"
              style={{ backgroundColor: activeTeam.primaryColor }}
            >
              {activeTeam.code}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSwitcherOpen((v) => !v)}
              className="w-full flex items-center justify-between gap-1.5 px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/45 transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-5 h-5 rounded text-[9px] font-mono font-bold flex items-center justify-center shrink-0 text-white border border-slate-900/15 dark:border-white/20"
                  style={{ backgroundColor: activeTeam.primaryColor }}
                >
                  {activeTeam.code}
                </span>
                <div className="text-left min-w-0">
                  <div className="text-[11px] font-semibold text-slate-900 dark:text-white truncate leading-tight">
                    {activeTeam.name}
                  </div>
                  <div className="text-[9px] text-slate-500 dark:text-neutral-500 truncate leading-tight mt-0.5">
                    {activeTeam.coachName}
                  </div>
                </div>
              </div>
              <ChevronDown
                className={`w-3 h-3 text-slate-500 dark:text-neutral-400 shrink-0 transition-transform ${
                  switcherOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
          )}

          {switcherOpen && (
            <div
              className={`absolute top-full mt-1 z-50 bg-white dark:bg-[#121318] border border-slate-200 dark:border-white/[0.12] rounded-xl shadow-xl dark:shadow-2xl overflow-hidden py-1 ${
                sidebarCollapsed ? 'left-2 w-48' : 'left-2.5 right-2.5'
              }`}
            >
              <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.04]">
                {teamAccounts.map((acc) => {
                  const isActive = acc.id === activeTeam.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => handleSwitchTeam(acc.id)}
                      className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-4 h-4 rounded text-[8px] font-mono font-bold flex items-center justify-center text-white shrink-0"
                          style={{ backgroundColor: acc.primaryColor }}
                        >
                          {acc.code}
                        </span>
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium text-slate-900 dark:text-white truncate">
                            {acc.name}
                          </div>
                          <div className="text-[9px] text-slate-500 dark:text-neutral-500 truncate">
                            {acc.coachName}
                          </div>
                        </div>
                      </div>
                      {isActive && <Check className="w-3 h-3 text-[#B48A1E] dark:text-[#F3D06B] shrink-0" />}
                    </button>
                  );
                })}
              </div>

              <div className="border-t border-slate-200 dark:border-white/[0.08] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setSwitcherOpen(false);
                    setCreateModalOpen(true);
                  }}
                  className="w-full flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-semibold text-[#9A7214] dark:text-[#F3D06B] hover:bg-[#C59B27]/12 dark:hover:bg-[#D4AF37]/12 transition-colors cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Create Team Account
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Navigation Links (Slim typography + Icon-rail hover tooltips when collapsed) */}
        <nav
          className={`flex-1 py-2.5 space-y-0.5 ${sidebarCollapsed ? 'px-2' : 'px-2'}`}
          aria-label="Main navigation"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const showRedBadge = item.id === 'formula' && redAlertCount > 0;
            const showPracticeBadge =
              item.id === 'practice' && activePracticeFocusItems.length > 0;

            return (
              <div key={item.id} className="relative group">
                <button
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  title={sidebarCollapsed ? item.label : undefined}
                  aria-label={item.label}
                  className={`w-full flex items-center rounded-lg font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    sidebarCollapsed
                      ? 'justify-center py-2.5 px-0'
                      : 'justify-between gap-2 px-2.5 py-2 text-[11px]'
                  } ${
                    active
                      ? 'bg-[#C59B27]/14 dark:bg-[#D4AF37]/15 text-[#9A7214] dark:text-[#F3D06B] font-semibold'
                      : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.04]'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        active
                          ? 'text-[#B48A1E] dark:text-[#F3D06B]'
                          : 'text-slate-400 dark:text-neutral-500'
                      }`}
                    />
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </span>

                  {!sidebarCollapsed && showRedBadge && (
                    <span className="text-[10px] font-mono tabular-nums font-bold text-[#DC2626] dark:text-[#EF4444]">
                      {redAlertCount}
                    </span>
                  )}
                  {!sidebarCollapsed && showPracticeBadge && (
                    <span className="text-[10px] font-mono tabular-nums font-bold text-[#B48A1E] dark:text-[#F3D06B]">
                      {activePracticeFocusItems.length}
                    </span>
                  )}
                  {sidebarCollapsed && (showRedBadge || showPracticeBadge) && (
                    <span
                      className={`absolute top-1.5 right-2 w-1.5 h-1.5 rounded-full ${
                        showRedBadge
                          ? 'bg-[#DC2626] dark:bg-[#EF4444]'
                          : 'bg-[#B48A1E] dark:bg-[#F3D06B]'
                      }`}
                    />
                  )}
                </button>

                {/* Crisp hover tooltip when collapsed */}
                {sidebarCollapsed && (
                  <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-full top-1/2 -translate-y-1/2 ml-2.5 z-50 px-2.5 py-1 rounded-md bg-slate-900 dark:bg-[#121318] border border-slate-700 dark:border-white/[0.14] text-[11px] font-medium text-white whitespace-nowrap shadow-xl">
                    {item.label}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Compact Sidebar Footer: Theme Toggle + Match Context + Auth */}
        <div
          className={`border-t border-slate-200 dark:border-white/[0.06] ${
            sidebarCollapsed ? 'p-2 flex flex-col items-center gap-2' : 'p-2.5 space-y-2'
          }`}
        >
          {sidebarCollapsed ? (
            <>
              {/* Theme Toggle Icon Button with Hover Tooltip */}
              <div className="relative group">
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                  className="p-2 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/50 hover:text-[#B48A1E] dark:hover:text-[#F3D06B] transition-colors cursor-pointer"
                >
                  {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                </button>
                <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-full top-1/2 -translate-y-1/2 ml-2.5 z-50 px-2.5 py-1 rounded-md bg-slate-900 dark:bg-[#121318] border border-slate-700 dark:border-white/[0.14] text-[11px] font-medium text-white whitespace-nowrap shadow-xl">
                  {isDark ? 'Light Mode' : 'Dark Mode'}
                </div>
              </div>

              <div
                className="text-[9px] font-mono tabular-nums text-center leading-tight text-slate-700 dark:text-neutral-300"
                title={`${activeTeam.code} ${scoreSummary.ourPoints} — ${scoreSummary.oppPoints} ${GAME_META.oppTeamCode}`}
              >
                <div className="font-bold" style={{ color: activeTeam.primaryColor }}>
                  {scoreSummary.ourPoints}
                </div>
                <div className="text-slate-500 dark:text-neutral-500">{scoreSummary.oppPoints}</div>
              </div>
              {user ? (
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="p-2 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  title={`Sign out (${user.email})`}
                  aria-label="Sign out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSignIn()}
                  className="p-2 rounded-lg bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-300 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/50 hover:text-[#B48A1E] dark:hover:text-[#F3D06B] cursor-pointer"
                  title="Coach Sign In (Live DB)"
                  aria-label="Coach Sign In"
                >
                  <LogIn className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          ) : (
            <>
              {/* Expanded Theme Toggle Button */}
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-[10px] font-semibold bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-700 dark:text-neutral-300 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/50 hover:text-[#9A7214] dark:hover:text-[#F3D06B] transition-colors cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  {isDark ? (
                    <Sun className="w-3.5 h-3.5 text-[#F3D06B]" />
                  ) : (
                    <Moon className="w-3.5 h-3.5 text-[#B48A1E]" />
                  )}
                  <span>{isDark ? 'Light Mode' : 'Dark Mode'}</span>
                </span>
                <span className="text-[9px] font-mono uppercase text-slate-400 dark:text-neutral-500">
                  {isDark ? 'OFF' : 'ON'}
                </span>
              </button>

              <div className="space-y-1">
                <div className="text-[9px] text-slate-500 dark:text-neutral-500 truncate">
                  {GAME_META.competition}
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                  <span className="font-semibold" style={{ color: activeTeam.primaryColor }}>
                    {activeTeam.code}
                  </span>
                  <span className="text-slate-900 dark:text-white font-bold">
                    {scoreSummary.ourPoints} — {scoreSummary.oppPoints}
                  </span>
                  <span className="font-semibold text-slate-500 dark:text-neutral-400">
                    {GAME_META.oppTeamCode}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[9px] text-slate-500 dark:text-neutral-400 font-mono tabular-nums">
                  <span>{possessions.length} Poss</span>
                  <span>{loggedCount} Logged</span>
                </div>
              </div>

              {user ? (
                <div className="pt-1.5 border-t border-slate-200 dark:border-white/[0.06] flex items-center justify-between gap-1.5">
                  <span className="text-[10px] text-slate-700 dark:text-neutral-300 truncate">
                    {user.email}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="p-1 rounded bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer shrink-0"
                    title="Sign out"
                    aria-label="Sign out"
                  >
                    <LogOut className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleSignIn()}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg text-[10px] font-medium bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-200 hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/50 hover:text-[#9A7214] dark:hover:text-[#F3D06B] transition-colors cursor-pointer"
                >
                  <LogIn className="w-3 h-3" />
                  Coach Sign In
                </button>
              )}
            </>
          )}
        </div>
      </aside>

      {/* Mobile Sticky Top Header with Logo + Theme Toggle + Compact Team Switcher */}
      <header className="lg:hidden sticky top-0 z-30 h-14 px-3 bg-white dark:bg-[#18191D] border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
        <BrandLogo mode="mobile" />

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="p-1.5 rounded-md bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.12] text-slate-700 dark:text-[#F3D06B] hover:border-[#B48A1E] dark:hover:border-[#D4AF37] transition-colors cursor-pointer"
          >
            {isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>

          <select
            aria-label="Switch team workspace"
            value={activeTeam.id}
            onChange={(e) => {
              if (e.target.value === '__create__') {
                setCreateModalOpen(true);
              } else {
                handleSwitchTeam(e.target.value);
              }
            }}
            className="bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.12] rounded-md px-2 py-1 text-[11px] font-mono font-bold text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
          >
            {teamAccounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.code}
              </option>
            ))}
            <option value="__create__">+ New Team</option>
          </select>

          <div className="text-[11px] font-mono tabular-nums text-slate-700 dark:text-neutral-300 whitespace-nowrap">
            <span className="font-bold" style={{ color: activeTeam.primaryColor }}>
              {scoreSummary.ourPoints}
            </span>
            <span className="text-slate-400 dark:text-neutral-600 mx-0.5">-</span>
            <span className="font-bold text-slate-900 dark:text-neutral-200">
              {scoreSummary.oppPoints}
            </span>
          </div>
        </div>
      </header>

      {/* Main Content Area (Expands seamlessly when sidebar is slim or collapsed) */}
      <main
        className={`flex-1 pb-20 lg:pb-8 min-w-0 transition-[padding] duration-200 ${
          sidebarCollapsed ? 'lg:pl-16' : 'lg:pl-48'
        }`}
      >
        <div className="max-w-[1520px] mx-auto px-4 sm:px-6 py-5">
          {activeTab === 'live' && (
            <LiveGameView
              possessions={possessions}
              teamAccount={activeTeam}
              selectedPossessionId={selectedPossessionId}
              onSelectPossession={setSelectedPossessionId}
              clipNotes={clipNotes}
              onToggleBookmark={handleToggleBookmark}
              onConfirmPossession={handleConfirmPossession}
              loggedCount={loggedCount}
              cloudSyncedCount={
                cloudLoggedRecords.filter((r) => r.team_account_id === activeTeam.id).length
              }
              user={user}
              onSignIn={handleSignIn}
              onJumpToScouting={handleJumpToScouting}
              onOpenSaveToBin={setSaveToBinPossessionId}
              onOpenFibaImport={() => setFibaImportModalOpen(true)}
              onSaveToPlaybook={handleSaveToPlaybook}
            />
          )}

          {activeTab === 'practice' && (
            <PracticeLabView
              possessions={possessions}
              teamAccount={activeTeam}
              practiceFocusItems={activePracticeFocusItems}
              onSendToNextPractice={handleSendToNextPractice}
              onUpdateFocusDrillNote={handleUpdateFocusDrillNote}
              onRemoveFocusItem={handleRemoveFocusItem}
              onOpenSaveToBin={setSaveToBinPossessionId}
              onSaveToPlaybook={handleSaveToPlaybook}
            />
          )}

          {activeTab === 'formula' && (
            <FormulaScorecardView
              possessions={possessions}
              teamAccount={activeTeam}
              practiceFocusItems={activePracticeFocusItems}
              onSendToNextPractice={handleSendToNextPractice}
              onReplayOnCourt={handleReplayOnCourt}
            />
          )}

          {activeTab === 'scouting' && (
            <ScoutingClipsView
              possessions={possessions}
              teamAccount={activeTeam}
              selectedPossessionId={selectedPossessionId}
              onSelectPossession={setSelectedPossessionId}
              initialPlayerFilter={pendingScoutPlayer}
              onClearInitialPlayer={clearPendingScout}
              initialSetFilter={pendingScoutSet}
              initialCoverageFilter={pendingScoutCoverage}
              onClearInitialTendency={clearPendingTendency}
              clipNotes={clipNotes}
              onToggleBookmark={handleToggleBookmark}
              onSaveNote={handleSaveNote}
              onOpenSaveToBin={setSaveToBinPossessionId}
              onSaveToPlaybook={handleSaveToPlaybook}
            />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsView
              teamAccount={activeTeam}
              possessions={possessions}
              players={activeTeamPlayers}
              opponents={activeOpponents}
              positions={positions}
              onReplayOnCourt={handleReplayOnCourt}
              onOpenFibaImport={() => setFibaImportModalOpen(true)}
            />
          )}

          {activeTab === 'teams' && (
            <TeamsCoachingView
              teamAccount={activeTeam}
              possessions={possessions}
              players={activeTeamPlayers}
              opponents={activeOpponents}
              positions={positions}
              onUpdatePositions={setPositions}
              onSavePlayer={handleSavePlayer}
              onDeletePlayer={handleDeletePlayer}
              onCreateOpponent={handleCreateOpponent}
              onDeleteOpponent={handleDeleteOpponent}
              onUpdateOpponentCoach={handleUpdateOpponentCoach}
              onViewPlayerClips={handleViewPlayerClips}
              onJumpToSetClips={handleJumpToSetClips}
            />
          )}

          {activeTab === 'repository' && (
            <RepositoryView
              teamAccount={activeTeam}
              possessions={possessions}
              folders={activeRepoFolders}
              bins={activeRepoBins}
              repoClips={activeRepoClips}
              onCreateFolder={handleCreateFolder}
              onRenameFolder={handleRenameFolder}
              onDeleteFolder={handleDeleteFolder}
              onCreateBin={handleCreateBin}
              onRenameBin={handleRenameBin}
              onDeleteBin={handleDeleteBin}
              onUpdateClipNote={handleUpdateRepoClipNote}
              onRemoveClipFromBin={handleRemoveClipFromBin}
            />
          )}
        </div>
      </main>

      {/* Mobile Sticky Bottom Navigation Bar (7 tabs) */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-white dark:bg-[#18191D] border-t border-slate-200 dark:border-white/[0.08] grid grid-cols-7"
        aria-label="Mobile navigation"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] px-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                active
                  ? 'text-[#B48A1E] dark:text-[#F3D06B] font-semibold'
                  : 'text-slate-500 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="truncate max-w-[56px]">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>

      {/* + Create Team Account Modal */}
      <CreateTeamModal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        onCreate={handleCreateTeamAccount}
      />

      {/* + Save Clip to Bin Modal */}
      <SaveToBinModal
        possession={saveToBinPossession}
        teamAccount={activeTeam}
        bins={activeRepoBins}
        repoClips={activeRepoClips}
        onClose={() => setSaveToBinPossessionId(null)}
        onSaveToBin={handleSaveClipToBin}
        onCreateBin={handleCreateBin}
      />

      {/* FIBA LiveStats / PBP JSON Importer Modal */}
      <FibaJsonImportModal
        isOpen={fibaImportModalOpen}
        onClose={() => setFibaImportModalOpen(false)}
        teamAccount={activeTeam}
        targetOpponent={activeOpponents[0] ?? null}
        onImportConfirm={handleFibaImportConfirm}
      />
    </div>
  );
}
