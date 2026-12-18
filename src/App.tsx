import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Radio,
  FlaskConical,
  ClipboardCheck,
  Film,
  LogIn,
  LogOut,
  Plus,
  ChevronDown,
  Check,
} from 'lucide-react';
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
  NavTab,
  Possession,
  TeamAccount,
} from './types/aureon';
import { computeExecutiveScorecard, computeScoreSummary } from './utils/analytics';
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
import { CreateTeamModal } from './components/CreateTeamModal';

const CLIP_NOTES_STORAGE_KEY = 'aureon_coach_clip_notes_v1';
const LOCAL_LIVE_LOG_KEY = 'aureon_coach_live_logged_v1';
const TEAM_ACCOUNTS_STORAGE_KEY = 'aureon_coach_team_accounts_v1';
const ACTIVE_TEAM_STORAGE_KEY = 'aureon_coach_active_team_id_v1';

const NAV_ITEMS: {
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'live', label: 'Live Game', shortLabel: 'Live', icon: Radio },
  { id: 'practice', label: 'Practice Lab', shortLabel: 'Practice', icon: FlaskConical },
  { id: 'formula', label: 'Formula Scorecard', shortLabel: 'Formula', icon: ClipboardCheck },
  { id: 'scouting', label: 'Scouting & Clips', shortLabel: 'Scouting', icon: Film },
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
  basePossessions: Possession[]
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
    frames: template.frames,
  };
}

interface BrandLogoProps {
  compact?: boolean;
}

const BrandLogo: React.FC<BrandLogoProps> = ({ compact = false }) => {
  const [imgFailed, setImgFailed] = useState(false);

  if (compact) {
    return (
      <div className="h-12 w-36 overflow-hidden flex items-center justify-center shrink-0">
        {!imgFailed ? (
          <img
            src="/assets/aistudio/aureoncoachblack_9711a3b2.png"
            alt="Aureon Coach"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-contain scale-[1.4] mix-blend-lighten select-none pointer-events-none"
          />
        ) : (
          <span className="font-display font-extrabold tracking-tight text-white text-sm">
            Aureon <span className="text-[#F3D06B]">Coach</span>
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="w-full h-24 flex items-center justify-center overflow-hidden bg-[radial-gradient(circle_at_center,rgba(212,175,55,0.10)_0%,transparent_70%)]">
      {!imgFailed ? (
        <img
          src="/assets/aistudio/aureoncoachblack_9711a3b2.png"
          alt="Aureon Coach"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-contain scale-[1.45] mix-blend-lighten select-none pointer-events-none"
        />
      ) : (
        <span className="font-display font-extrabold tracking-tight text-white text-xl">
          Aureon <span className="text-[#F3D06B]">Coach</span>
        </span>
      )}
    </div>
  );
};

export default function App() {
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

  const activeTeam = useMemo<TeamAccount>(
    () => teamAccounts.find((t) => t.id === activeTeamId) ?? teamAccounts[0] ?? DEFAULT_TEAM_ACCOUNTS[0],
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

  const [localLoggedRecords, setLocalLoggedRecords] = useState<StoredLoggedRecord[]>(() => {
    try {
      const raw = localStorage.getItem(LOCAL_LIVE_LOG_KEY);
      if (raw) return JSON.parse(raw) as StoredLoggedRecord[];
    } catch {
      // Ignore storage access errors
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

  // Scope logged possessions strictly to the active TeamAccount
  const activeLoggedRecords = useMemo(() => {
    const source = uid ? cloudLoggedRecords : localLoggedRecords;
    return source.filter((r) => r.team_account_id === activeTeam.id);
  }, [uid, cloudLoggedRecords, localLoggedRecords, activeTeam.id]);

  // Unified reactive possession store for active TeamAccount
  const possessions = useMemo<Possession[]>(() => {
    const hydrated = activeLoggedRecords.map((r) => hydrateLoggedPossession(r, basePossessions));
    return [...basePossessions, ...hydrated];
  }, [basePossessions, activeLoggedRecords]);

  const handleConfirmPossession = useCallback(
    async ({
      basePossession,
      selectedCoverage,
      selectedSet,
      confidencePct,
      gameClockMs,
      shotClockMs,
    }: {
      basePossession: Possession;
      selectedCoverage: DefensiveCoverage;
      selectedSet: string;
      confidencePct: number;
      gameClockMs: number;
      shotClockMs: number;
    }) => {
      const seqNum = (uid ? cloudLoggedRecords.length : localLoggedRecords.length) + 1;
      const newId = `LIVE-${String(seqNum).padStart(3, '0')}`;
      const sourceId = basePossession.id.startsWith('LIVE-') ? 'POS-002' : basePossession.id;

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

  const handleToggleBookmark = useCallback(
    (id: string) => {
      setClipNotes((prev) => {
        const existing = prev[id];
        const nextEntry: ClipNote = {
          possessionId: id,
          bookmarked: !(existing?.bookmarked ?? false),
          note: existing?.note ?? '',
          updatedAt: new Date().toISOString(),
        };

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

        return { ...prev, [id]: nextEntry };
      });
    },
    [uid]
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
    setTeamAccounts((prev) => [...prev, account]);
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
    <div className="min-h-screen bg-[#0E0F12] text-white flex flex-col lg:flex-row">
      {/* Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#18191D] border-r border-white/[0.06] z-30">
        {/* Seamless Aureon Coach SaaS Logo Header */}
        <div className="px-4 py-5 flex items-center justify-center border-b border-white/10">
          <BrandLogo />
        </div>

        {/* Team Workspace Account Switcher (SaaS Multi-Tenant Selector) */}
        <div className="px-3 py-3 border-b border-white/[0.06] relative">
          <div className="text-[10px] font-medium uppercase tracking-wider text-neutral-500 px-1 mb-1.5">
            Team Workspace
          </div>
          <button
            type="button"
            onClick={() => setSwitcherOpen((v) => !v)}
            className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-[#0E0F12] border border-white/[0.08] hover:border-[#D4AF37]/45 transition-colors cursor-pointer"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-6 h-6 rounded-md text-[10px] font-mono font-bold flex items-center justify-center shrink-0 text-white border border-white/20"
                style={{ backgroundColor: activeTeam.primaryColor }}
              >
                {activeTeam.code}
              </span>
              <div className="text-left min-w-0">
                <div className="text-xs font-semibold text-white truncate">{activeTeam.name}</div>
                <div className="text-[10px] text-neutral-500 truncate">{activeTeam.coachName}</div>
              </div>
            </div>
            <ChevronDown
              className={`w-3.5 h-3.5 text-neutral-400 shrink-0 transition-transform ${
                switcherOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {switcherOpen && (
            <div className="absolute left-3 right-3 top-full mt-1 z-40 bg-[#121318] border border-white/[0.12] rounded-xl shadow-2xl overflow-hidden py-1">
              <div className="max-h-56 overflow-y-auto divide-y divide-white/[0.04]">
                {teamAccounts.map((acc) => {
                  const isActive = acc.id === activeTeam.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => handleSwitchTeam(acc.id)}
                      className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-white/[0.05] transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-5 h-5 rounded text-[9px] font-mono font-bold flex items-center justify-center text-white shrink-0"
                          style={{ backgroundColor: acc.primaryColor }}
                        >
                          {acc.code}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">{acc.name}</div>
                          <div className="text-[10px] text-neutral-500 truncate">
                            {acc.coachName}
                          </div>
                        </div>
                      </div>
                      {isActive && <Check className="w-3.5 h-3.5 text-[#F3D06B] shrink-0" />}
                    </button>
                  );
                })}
              </div>

              <div className="border-t border-white/[0.08] p-1">
                <button
                  type="button"
                  onClick={() => {
                    setSwitcherOpen(false);
                    setCreateModalOpen(true);
                  }}
                  className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold text-[#F3D06B] hover:bg-[#D4AF37]/12 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Team Account
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-4 space-y-1" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#D4AF37]/14 text-[#F3D06B]'
                    : 'text-neutral-400 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                <span className="inline-flex items-center gap-3">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-[#F3D06B]' : 'text-neutral-500'
                    }`}
                  />
                  <span>{item.label}</span>
                </span>
                {item.id === 'formula' && redAlertCount > 0 && (
                  <span className="text-[11px] font-mono tabular-nums font-bold text-[#EF4444]">
                    {redAlertCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Auth + Match Context */}
        <div className="p-4 border-t border-white/[0.06] space-y-3 text-xs">
          <div className="space-y-1.5">
            <div className="text-[11px] text-neutral-500">{GAME_META.competition}</div>
            <div className="flex items-center justify-between font-mono tabular-nums">
              <span className="font-semibold" style={{ color: activeTeam.primaryColor }}>
                {activeTeam.code}
              </span>
              <span className="text-white font-bold">
                {scoreSummary.ourPoints} — {scoreSummary.oppPoints}
              </span>
              <span className="font-semibold text-neutral-400">{GAME_META.oppTeamCode}</span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-neutral-400 font-mono tabular-nums">
              <span>{possessions.length} Poss</span>
              <span>{loggedCount} Confirmed</span>
            </div>
          </div>

          {user ? (
            <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2">
              <span className="text-[11px] text-neutral-300 truncate">{user.email}</span>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="p-1.5 rounded-md bg-[#0E0F12] border border-white/[0.08] text-neutral-400 hover:text-white cursor-pointer shrink-0"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void handleSignIn()}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-medium bg-[#0E0F12] border border-white/[0.1] text-neutral-200 hover:border-[#D4AF37]/50 hover:text-[#F3D06B] transition-colors cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              Coach Sign In (Live DB)
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Sticky Top Header with Logo + Compact Team Switcher */}
      <header className="lg:hidden sticky top-0 z-30 h-14 px-3 bg-[#18191D] border-b border-white/10 flex items-center justify-between gap-2">
        <BrandLogo compact />

        <div className="flex items-center gap-2 shrink-0">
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
            className="bg-[#0E0F12] border border-white/[0.12] rounded-md px-2 py-1 text-[11px] font-mono font-bold text-white focus:outline-none focus:border-[#D4AF37]"
          >
            {teamAccounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.code}
              </option>
            ))}
            <option value="__create__">+ New Team</option>
          </select>

          <div className="text-[11px] font-mono tabular-nums text-neutral-300 whitespace-nowrap">
            <span className="font-bold" style={{ color: activeTeam.primaryColor }}>
              {scoreSummary.ourPoints}
            </span>
            <span className="text-neutral-600 mx-0.5">-</span>
            <span className="font-bold text-neutral-200">{scoreSummary.oppPoints}</span>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 lg:pl-64 pb-20 lg:pb-8 min-w-0">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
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
            />
          )}

          {activeTab === 'practice' && (
            <PracticeLabView possessions={possessions} teamAccount={activeTeam} />
          )}

          {activeTab === 'formula' && (
            <FormulaScorecardView
              possessions={possessions}
              teamAccount={activeTeam}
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
              clipNotes={clipNotes}
              onToggleBookmark={handleToggleBookmark}
              onSaveNote={handleSaveNote}
            />
          )}
        </div>
      </main>

      {/* Mobile Sticky Bottom Navigation Bar (56px) */}
      <nav
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-[#18191D] border-t border-white/[0.08] grid grid-cols-4"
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
              className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] text-[11px] font-medium transition-colors cursor-pointer ${
                active ? 'text-[#F3D06B]' : 'text-neutral-400 hover:text-white'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-[76px]">{item.shortLabel}</span>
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
    </div>
  );
}
