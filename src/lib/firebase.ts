import { FirebaseApp, initializeApp } from 'firebase/app';
import {
  Auth,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
  User,
} from 'firebase/auth';
import {
  deleteDoc,
  doc,
  Firestore,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import appletFirebaseConfig from '../../firebase-applet-config.json';
import {
  CoachProfile,
  CoachRole,
  CustomFormula,
  DefensiveCoverage,
  OpponentTeamProfile,
  PositionDefinition,
  Possession,
  RepoBin,
  RepoClipItem,
  RepoFolder,
  TeamAccount,
  TeamPlayerProfile,
} from '../types/aureon';

const COACH_ROLE_CACHE_KEY = 'aureon_coach_role_cache_v1';
const MAX_PORTRAIT_CHARS = 148000;

interface ResolvedFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  firestoreDatabaseId?: string;
  source: 'env' | 'applet' | 'none';
}

function resolveFirebaseConfig(): ResolvedFirebaseConfig {
  const env = (import.meta.env ?? {}) as Record<string, string | undefined>;
  const envApiKey = env.VITE_FIREBASE_API_KEY?.trim() ?? '';
  const envAuthDomain = env.VITE_FIREBASE_AUTH_DOMAIN?.trim() ?? '';
  const envProjectId = env.VITE_FIREBASE_PROJECT_ID?.trim() ?? '';
  const envAppId = env.VITE_FIREBASE_APP_ID?.trim() ?? '';
  const envDbId = env.VITE_FIREBASE_DATABASE_ID?.trim() ?? '';

  if (envApiKey && envAuthDomain && envProjectId && envAppId) {
    return {
      apiKey: envApiKey,
      authDomain: envAuthDomain,
      projectId: envProjectId,
      appId: envAppId,
      firestoreDatabaseId: envDbId || undefined,
      source: 'env',
    };
  }

  const cfg = appletFirebaseConfig as {
    apiKey?: string;
    authDomain?: string;
    projectId?: string;
    appId?: string;
    firestoreDatabaseId?: string;
  };

  if (
    cfg?.apiKey &&
    cfg?.authDomain &&
    cfg?.projectId &&
    cfg?.appId &&
    cfg.projectId !== 'remixed-project-id'
  ) {
    return {
      apiKey: cfg.apiKey,
      authDomain: cfg.authDomain,
      projectId: cfg.projectId,
      appId: cfg.appId,
      firestoreDatabaseId: cfg.firestoreDatabaseId || undefined,
      source: 'applet',
    };
  }

  return {
    apiKey: '',
    authDomain: '',
    projectId: '',
    appId: '',
    source: 'none',
  };
}

const resolvedConfig = resolveFirebaseConfig();

let appInstance: FirebaseApp | null = null;
let dbInstance: Firestore | null = null;
let authInstance: Auth | null = null;

if (resolvedConfig.source !== 'none') {
  try {
    appInstance = initializeApp({
      apiKey: resolvedConfig.apiKey,
      authDomain: resolvedConfig.authDomain,
      projectId: resolvedConfig.projectId,
      appId: resolvedConfig.appId,
    });
    dbInstance = resolvedConfig.firestoreDatabaseId
      ? getFirestore(appInstance, resolvedConfig.firestoreDatabaseId)
      : getFirestore(appInstance);
    authInstance = getAuth(appInstance);
  } catch (err) {
    console.warn('Firebase initialization failed; falling back to Local Demo Mode.', err);
    appInstance = null;
    dbInstance = null;
    authInstance = null;
  }
}

export const isFirebaseConfigured: boolean = Boolean(appInstance && dbInstance && authInstance);
export const firebaseConfigSource = resolvedConfig.source;
export const db = dbInstance;
export const auth = authInstance;

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = auth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

// ---- Safe ID & Payload Sanitizers (Synchronized verbatim with firebase-blueprint.json & firestore.rules) ----

export function sanitizeFirestoreId(raw: string, maxLen = 64): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen);
  return cleaned || `id_${Date.now()}`;
}

export function getCloudWorkspaceId(teamAccountId: string, uid: string): string {
  const cleanTeam = sanitizeFirestoreId(teamAccountId, 80);
  const suffix = sanitizeFirestoreId(uid.slice(0, 8), 16);
  return `${cleanTeam}_${suffix}`.slice(0, 128);
}

function sanitizeTeamCode(raw: string): string {
  const upper = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return upper.length >= 2 ? upper : 'AUR';
}

function capPortraitDataUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_PORTRAIT_CHARS) return undefined;
  return trimmed;
}

export function getCachedCoachRole(uid: string): CoachRole {
  try {
    const raw = localStorage.getItem(COACH_ROLE_CACHE_KEY);
    if (raw) {
      const map = JSON.parse(raw) as Record<string, CoachRole>;
      const role = map[uid];
      if (role === 'Head Coach' || role === 'Assistant' || role === 'Video Coordinator') {
        return role;
      }
    }
  } catch {
    // Ignore storage errors
  }
  return 'Head Coach';
}

export function cacheCoachRole(uid: string, role: CoachRole) {
  try {
    const raw = localStorage.getItem(COACH_ROLE_CACHE_KEY);
    const map = raw ? (JSON.parse(raw) as Record<string, CoachRole>) : {};
    map[uid] = role;
    localStorage.setItem(COACH_ROLE_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage errors
  }
}

// ---- Authentication & Coach Profile ----

const googleProvider = new GoogleAuthProvider();

export async function loadCoachProfile(user: User): Promise<CoachProfile> {
  const fallback: CoachProfile = {
    uid: user.uid,
    displayName: (user.displayName || user.email?.split('@')[0] || 'Coach').slice(0, 80),
    email: (user.email || 'coach@aureon.app').slice(0, 160),
    coachRole: getCachedCoachRole(user.uid),
  };

  if (!db) return fallback;
  const path = `users/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', user.uid));
    if (snap.exists()) {
      const data = snap.data();
      const role: CoachRole =
        data.coachRole === 'Assistant' || data.coachRole === 'Video Coordinator'
          ? data.coachRole
          : 'Head Coach';
      cacheCoachRole(user.uid, role);
      return {
        uid: user.uid,
        displayName: String(data.displayName || fallback.displayName).slice(0, 80),
        email: String(data.email || fallback.email).slice(0, 160),
        coachRole: role,
      };
    }
    if (user.emailVerified) {
      await setDoc(doc(db, 'users', user.uid), {
        uid: user.uid,
        displayName: fallback.displayName,
        email: fallback.email,
        coachRole: fallback.coachRole,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return fallback;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateCoachProfileRole(
  user: User,
  displayName: string,
  coachRole: CoachRole
): Promise<CoachProfile> {
  const cleanName = (displayName.trim() || user.displayName || 'Coach').slice(0, 80);
  const cleanEmail = (user.email || 'coach@aureon.app').slice(0, 160);
  cacheCoachRole(user.uid, coachRole);

  if (db && user.emailVerified) {
    const ref = doc(db, 'users', user.uid);
    const path = `users/${user.uid}`;
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          displayName: cleanName,
          coachRole,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          uid: user.uid,
          displayName: cleanName,
          email: cleanEmail,
          coachRole,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  return {
    uid: user.uid,
    displayName: cleanName,
    email: cleanEmail,
    coachRole,
  };
}

export async function signInWithGoogle(preferredRole: CoachRole = 'Head Coach'): Promise<User> {
  if (!auth) {
    throw new Error('Firebase is not configured. Running in Local Demo Mode.');
  }
  const result = await signInWithPopup(auth, googleProvider);
  const user = result.user;
  if (user) {
    const existingCached = getCachedCoachRole(user.uid);
    if (!existingCached) {
      cacheCoachRole(user.uid, preferredRole);
    }
  }
  return user;
}

export async function signInCoachWithEmail(email: string, password: string): Promise<User> {
  if (!auth) {
    throw new Error('Firebase is not configured. Running in Local Demo Mode.');
  }
  const result = await signInWithEmailAndPassword(auth, email.trim(), password);
  return result.user;
}

export async function signUpCoachWithEmail(params: {
  email: string;
  password: string;
  displayName: string;
  coachRole: CoachRole;
}): Promise<{ user: User; verificationSent: boolean }> {
  if (!auth) {
    throw new Error('Firebase is not configured. Running in Local Demo Mode.');
  }
  const result = await createUserWithEmailAndPassword(
    auth,
    params.email.trim(),
    params.password
  );
  const user = result.user;
  const cleanName = params.displayName.trim().slice(0, 80);
  if (cleanName) {
    await updateProfile(user, { displayName: cleanName });
  }
  cacheCoachRole(user.uid, params.coachRole);

  let verificationSent = false;
  try {
    await sendEmailVerification(user);
    verificationSent = true;
  } catch {
    verificationSent = false;
  }

  return { user, verificationSent };
}

export async function resendCoachVerificationEmail(): Promise<void> {
  if (!auth?.currentUser) return;
  await sendEmailVerification(auth.currentUser);
}

export async function reloadCoachUser(): Promise<User | null> {
  if (!auth?.currentUser) return null;
  await auth.currentUser.reload();
  return auth.currentUser;
}

export async function signOutCoach(): Promise<void> {
  if (!auth) return;
  await firebaseSignOut(auth);
}

// ---- Multi-Tenant Workspace & Subcollection Writers (workspaces/{team_account_id}/*) ----

export async function ensureCloudWorkspace(
  user: User,
  teamAccount: TeamAccount
): Promise<string | null> {
  if (!db || !user.emailVerified) return null;
  const wsId = getCloudWorkspaceId(teamAccount.id, user.uid);
  const wsRef = doc(db, 'workspaces', wsId);
  const path = `workspaces/${wsId}`;
  try {
    const snap = await getDoc(wsRef);
    if (!snap.exists()) {
      await setDoc(wsRef, {
        ownerId: user.uid,
        team_account_id: wsId,
        name: (teamAccount.name || 'Aureon Team').slice(0, 80),
        code: sanitizeTeamCode(teamAccount.code),
        primaryColor: (teamAccount.primaryColor || '#D4AF37').slice(0, 16),
        secondaryColor: (teamAccount.secondaryColor || '#18191D').slice(0, 16),
        coachName: (teamAccount.coachName || user.displayName || 'Head Coach').slice(0, 80),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return wsId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface CloudPossessionInput {
  id: string;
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
  action_types?: string[];
  video_url?: string;
  video_id?: string;
  video_start_sec?: number;
  video_end_sec?: number;
}

export async function upsertWorkspacePossession(
  user: User,
  wsId: string,
  input: CloudPossessionInput
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(input.id, 64);
  const ref = doc(db, 'workspaces', wsId, 'possessions', docId);
  const path = `workspaces/${wsId}/possessions/${docId}`;

  const actionTypes = Array.isArray(input.action_types)
    ? input.action_types.map((a) => String(a).slice(0, 40)).slice(0, 8)
    : undefined;

  const baseFields: Record<string, unknown> = {
    ownerId: user.uid,
    team_account_id: wsId,
    id: docId,
    source_pos_id: sanitizeFirestoreId(input.source_pos_id, 64),
    period: Math.max(1, Math.min(6, Math.round(input.period))),
    game_clock_ms: Math.max(0, Math.min(900000, Math.round(input.game_clock_ms))),
    shot_clock_ms: Math.max(0, Math.min(24000, Math.round(input.shot_clock_ms))),
    offense_team: input.offense_team === 'OUR' ? 'OUR' : 'OPP',
    detected_set: (input.detected_set || 'Horns_Right').slice(0, 64),
    ai_suggested_set: (input.ai_suggested_set || 'Horns_Right').slice(0, 120),
    defensive_coverage: input.defensive_coverage,
    ball_handler_id: sanitizeFirestoreId(input.ball_handler_id || 'opp-8', 32),
    drive_direction: input.drive_direction,
    outcome: input.outcome,
    points: Math.max(0, Math.min(4, Math.round(input.points))),
    updatedAt: serverTimestamp(),
  };

  if (typeof input.hedge_distance_m === 'number' && Number.isFinite(input.hedge_distance_m)) {
    baseFields.hedge_distance_m = Math.max(0, Math.min(35, input.hedge_distance_m));
  }
  if (typeof input.confidence_pct === 'number' && Number.isFinite(input.confidence_pct)) {
    baseFields.confidence_pct = Math.max(0, Math.min(100, Math.round(input.confidence_pct)));
  }
  if (actionTypes && actionTypes.length > 0) {
    baseFields.action_types = actionTypes;
  }
  if (input.video_url) baseFields.video_url = input.video_url.slice(0, 300);
  if (input.video_id) baseFields.video_id = input.video_id.slice(0, 32);
  if (typeof input.video_start_sec === 'number' && Number.isFinite(input.video_start_sec)) {
    baseFields.video_start_sec = Math.max(0, Math.min(86400, input.video_start_sec));
  }
  if (typeof input.video_end_sec === 'number' && Number.isFinite(input.video_end_sec)) {
    baseFields.video_end_sec = Math.max(0, Math.min(86400, input.video_end_sec));
  }

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const updatePatch: Record<string, unknown> = {
        detected_set: baseFields.detected_set,
        defensive_coverage: baseFields.defensive_coverage,
        updatedAt: serverTimestamp(),
      };
      if (actionTypes) updatePatch.action_types = actionTypes;
      if (baseFields.video_url) updatePatch.video_url = baseFields.video_url;
      if (baseFields.video_id) updatePatch.video_id = baseFields.video_id;
      if (baseFields.video_start_sec !== undefined) updatePatch.video_start_sec = baseFields.video_start_sec;
      if (baseFields.video_end_sec !== undefined) updatePatch.video_end_sec = baseFields.video_end_sec;
      if (baseFields.confidence_pct !== undefined) updatePatch.confidence_pct = baseFields.confidence_pct;
      await updateDoc(ref, updatePatch);
    } else {
      await setDoc(ref, {
        ...baseFields,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertRosterPlayer(
  user: User,
  wsId: string,
  player: TeamPlayerProfile
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(player.id, 64);
  const ref = doc(db, 'workspaces', wsId, 'rosters', docId);
  const path = `workspaces/${wsId}/rosters/${docId}`;

  const safePhoto = capPortraitDataUrl(player.photoDataUrl);
  const payload: Record<string, unknown> = {
    ownerId: user.uid,
    team_account_id: wsId,
    id: docId,
    squadId: sanitizeFirestoreId(player.squadId || 'CLIENT', 64),
    number: Math.max(0, Math.min(99, Math.round(player.number))),
    name: (player.name || 'Player').slice(0, 80),
    primaryPosition: (player.primaryPosition || 'PG').slice(0, 16),
    heightCm: Math.max(140, Math.min(250, Math.round(player.heightCm || 195))),
    dominantHand:
      player.dominantHand === 'Left' || player.dominantHand === 'Ambidextrous'
        ? player.dominantHand
        : 'Right',
    stats: {
      ppg: Math.max(0, Math.min(100, Number(player.stats?.ppg ?? 0))),
      fgPct: Math.max(0, Math.min(100, Number(player.stats?.fgPct ?? 0))),
      threePct: Math.max(0, Math.min(100, Number(player.stats?.threePct ?? 0))),
      ftPct: Math.max(0, Math.min(100, Number(player.stats?.ftPct ?? 0))),
      ast: Math.max(0, Math.min(40, Number(player.stats?.ast ?? 0))),
      tov: Math.max(0, Math.min(40, Number(player.stats?.tov ?? 0))),
    },
    tags: (player.tags ?? []).map((t) => String(t).slice(0, 32)).slice(0, 10),
    updatedAt: serverTimestamp(),
  };

  if (player.linkedTrackingId) {
    payload.linkedTrackingId = player.linkedTrackingId.slice(0, 32);
  }
  if (player.secondaryPosition) {
    payload.secondaryPosition = player.secondaryPosition.slice(0, 16);
  }
  if (safePhoto) {
    payload.photoDataUrl = safePhoto;
  }
  if (player.scoutingNote) {
    payload.scoutingNote = player.scoutingNote.slice(0, 600);
  }

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const { ownerId: _o, team_account_id: _t, id: _i, ...updatable } = payload;
      await updateDoc(ref, updatable);
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudRosterPlayer(
  user: User,
  wsId: string,
  playerId: string
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(playerId, 64);
  const path = `workspaces/${wsId}/rosters/${docId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', wsId, 'rosters', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertOpponentCoachProfile(
  user: User,
  wsId: string,
  opp: OpponentTeamProfile
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(opp.id, 64);
  const ref = doc(db, 'workspaces', wsId, 'coachProfiles', docId);
  const path = `workspaces/${wsId}/coachProfiles/${docId}`;

  const coachPhoto = capPortraitDataUrl(opp.headCoach.photoDataUrl);
  const headCoachPayload: Record<string, unknown> = {
    name: (opp.headCoach.name || 'Head Coach').slice(0, 80),
    systemStyle: (opp.headCoach.systemStyle || '').slice(0, 160),
    atoFavorites: (opp.headCoach.atoFavorites ?? []).slice(0, 15),
    slobBlobSets: (opp.headCoach.slobBlobSets ?? []).slice(0, 15),
    fullCourtPressPct: Math.max(0, Math.min(100, Number(opp.headCoach.fullCourtPressPct ?? 0))),
    zoneVsManTriggers: (opp.headCoach.zoneVsManTriggers || '').slice(0, 400),
    timeoutThreshold: (opp.headCoach.timeoutThreshold || '').slice(0, 400),
    foulUpThreeRule: (opp.headCoach.foulUpThreeRule || '').slice(0, 400),
    endOfGameStyle: (opp.headCoach.endOfGameStyle || '').slice(0, 400),
  };
  if (coachPhoto) headCoachPayload.photoDataUrl = coachPhoto;

  const payload: Record<string, unknown> = {
    ownerId: user.uid,
    team_account_id: wsId,
    id: docId,
    name: (opp.name || 'Opponent').slice(0, 80),
    code: sanitizeTeamCode(opp.code),
    primaryColor: (opp.primaryColor || '#DC2626').slice(0, 16),
    headCoach: headCoachPayload,
    updatedAt: serverTimestamp(),
  };
  if (opp.city) payload.city = opp.city.slice(0, 60);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const { ownerId: _o, team_account_id: _t, id: _i, ...updatable } = payload;
      await updateDoc(ref, updatable);
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudOpponentCoachProfile(
  user: User,
  wsId: string,
  opponentId: string
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(opponentId, 64);
  const path = `workspaces/${wsId}/coachProfiles/${docId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', wsId, 'coachProfiles', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCloudRepoFolder(
  user: User,
  wsId: string,
  folder: RepoFolder
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(folder.id, 64);
  const ref = doc(db, 'workspaces', wsId, 'folders', docId);
  const path = `workspaces/${wsId}/folders/${docId}`;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        name: (folder.name || 'Folder').slice(0, 80),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: user.uid,
        team_account_id: wsId,
        id: docId,
        name: (folder.name || 'Folder').slice(0, 80),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudRepoFolder(
  user: User,
  wsId: string,
  folderId: string
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(folderId, 64);
  const path = `workspaces/${wsId}/folders/${docId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', wsId, 'folders', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCloudRepoBin(
  user: User,
  wsId: string,
  bin: RepoBin
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(bin.id, 64);
  const ref = doc(db, 'workspaces', wsId, 'bins', docId);
  const path = `workspaces/${wsId}/bins/${docId}`;
  const folderId = bin.folder_id ? sanitizeFirestoreId(bin.folder_id, 64) : null;
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        name: (bin.name || 'Bin').slice(0, 80),
        folder_id: folderId,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: user.uid,
        team_account_id: wsId,
        id: docId,
        folder_id: folderId,
        name: (bin.name || 'Bin').slice(0, 80),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudRepoBin(
  user: User,
  wsId: string,
  binId: string
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(binId, 64);
  const path = `workspaces/${wsId}/bins/${docId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', wsId, 'bins', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCloudRepoBinClip(
  user: User,
  wsId: string,
  clip: RepoClipItem
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(clip.id, 64);
  const ref = doc(db, 'workspaces', wsId, 'binClips', docId);
  const path = `workspaces/${wsId}/binClips/${docId}`;

  const payload: Record<string, unknown> = {
    ownerId: user.uid,
    team_account_id: wsId,
    id: docId,
    bin_id: sanitizeFirestoreId(clip.bin_id, 64),
    possession_id: sanitizeFirestoreId(clip.possession_id, 64),
    note: (clip.note || '').slice(0, 1000),
    updatedAt: serverTimestamp(),
  };
  if (clip.diagramTitle) payload.diagramTitle = clip.diagramTitle.slice(0, 120);
  if (typeof clip.freezeTimeMs === 'number' && Number.isFinite(clip.freezeTimeMs)) {
    payload.freezeTimeMs = Math.max(0, Math.min(600000, Math.round(clip.freezeTimeMs)));
  }
  if (Array.isArray(clip.annotations) && clip.annotations.length > 0) {
    payload.annotations = clip.annotations.slice(0, 30);
  }

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const updatePatch: Record<string, unknown> = {
        note: payload.note,
        updatedAt: serverTimestamp(),
      };
      if (payload.diagramTitle) updatePatch.diagramTitle = payload.diagramTitle;
      if (payload.freezeTimeMs !== undefined) updatePatch.freezeTimeMs = payload.freezeTimeMs;
      if (payload.annotations) updatePatch.annotations = payload.annotations;
      await updateDoc(ref, updatePatch);
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudRepoBinClip(
  user: User,
  wsId: string,
  clipId: string
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(clipId, 64);
  const path = `workspaces/${wsId}/binClips/${docId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', wsId, 'binClips', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCloudFormula(
  user: User,
  wsId: string,
  formula: CustomFormula
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(formula.id, 64);
  const ref = doc(db, 'workspaces', wsId, 'formulas', docId);
  const path = `workspaces/${wsId}/formulas/${docId}`;

  const payload = {
    ownerId: user.uid,
    team_account_id: wsId,
    id: docId,
    title: (formula.title || 'Custom KPI').slice(0, 100),
    team: formula.team === 'OUR' ? 'OUR' : 'OPP',
    playerId: (formula.playerId || 'ALL').slice(0, 64),
    setFilter: (formula.setFilter || 'ALL').slice(0, 64),
    coverageFilter: formula.coverageFilter || 'ALL',
    metric: formula.metric,
    redThreshold: Math.max(-1000, Math.min(10000, Number(formula.redThreshold ?? 1))),
    alertDirection: formula.alertDirection === 'below' ? 'below' : 'above',
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const { ownerId: _o, team_account_id: _t, id: _i, ...updatable } = payload;
      await updateDoc(ref, updatable);
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudFormula(
  user: User,
  wsId: string,
  formulaId: string
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(formulaId, 64);
  const path = `workspaces/${wsId}/formulas/${docId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', wsId, 'formulas', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCloudPosition(
  user: User,
  wsId: string,
  position: PositionDefinition
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(position.id, 64);
  const ref = doc(db, 'workspaces', wsId, 'customPositions', docId);
  const path = `workspaces/${wsId}/customPositions/${docId}`;

  const payload = {
    ownerId: user.uid,
    team_account_id: wsId,
    id: docId,
    code: (position.code || 'PG').slice(0, 8),
    name: (position.name || 'Custom Position').slice(0, 48),
    baseArchetype: position.baseArchetype,
    isSystem: Boolean(position.isSystem),
    thresholds: {
      ftRedMax: Math.max(0, Math.min(100, Number(position.thresholds.ftRedMax))),
      ftEmeraldMin: Math.max(0, Math.min(100, Number(position.thresholds.ftEmeraldMin))),
      threeRedMax: Math.max(0, Math.min(100, Number(position.thresholds.threeRedMax))),
      threeEmeraldMin: Math.max(0, Math.min(100, Number(position.thresholds.threeEmeraldMin))),
      fgRedMax: Math.max(0, Math.min(100, Number(position.thresholds.fgRedMax))),
      fgEmeraldMin: Math.max(0, Math.min(100, Number(position.thresholds.fgEmeraldMin))),
    },
    updatedAt: serverTimestamp(),
  };

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        code: payload.code,
        name: payload.name,
        baseArchetype: payload.baseArchetype,
        thresholds: payload.thresholds,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCloudPosition(
  user: User,
  wsId: string,
  positionId: string
): Promise<void> {
  if (!db || !user.emailVerified) return;
  const docId = sanitizeFirestoreId(positionId, 64);
  const path = `workspaces/${wsId}/customPositions/${docId}`;
  try {
    await deleteDoc(doc(db, 'workspaces', wsId, 'customPositions', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---- 1-Click Local-to-Cloud Workspace Migration ----

export interface LocalToCloudSyncSummary {
  possessions: number;
  rosters: number;
  coachProfiles: number;
  folders: number;
  bins: number;
  binClips: number;
  formulas: number;
  customPositions: number;
}

export async function syncLocalWorkspaceToCloud(params: {
  user: User;
  teamAccount: TeamAccount;
  possessions: CloudPossessionInput[];
  players: TeamPlayerProfile[];
  opponents: OpponentTeamProfile[];
  folders: RepoFolder[];
  bins: RepoBin[];
  binClips: RepoClipItem[];
  formulas: CustomFormula[];
  customPositions: PositionDefinition[];
}): Promise<LocalToCloudSyncSummary> {
  const { user, teamAccount } = params;
  if (!db || !user.emailVerified) {
    throw new Error('Verify your email or sign in with Google to sync data to Cloud Firestore.');
  }
  const wsId = await ensureCloudWorkspace(user, teamAccount);
  if (!wsId) {
    throw new Error('Could not initialize Cloud Firestore workspace.');
  }

  for (const pos of params.possessions) {
    await upsertWorkspacePossession(user, wsId, pos);
  }
  for (const player of params.players) {
    await upsertRosterPlayer(user, wsId, player);
  }
  for (const opp of params.opponents) {
    await upsertOpponentCoachProfile(user, wsId, opp);
  }
  for (const folder of params.folders) {
    await upsertCloudRepoFolder(user, wsId, folder);
  }
  for (const bin of params.bins) {
    await upsertCloudRepoBin(user, wsId, bin);
  }
  for (const clip of params.binClips) {
    await upsertCloudRepoBinClip(user, wsId, clip);
  }
  for (const formula of params.formulas) {
    await upsertCloudFormula(user, wsId, formula);
  }
  for (const position of params.customPositions) {
    await upsertCloudPosition(user, wsId, position);
  }

  return {
    possessions: params.possessions.length,
    rosters: params.players.length,
    coachProfiles: params.opponents.length,
    folders: params.folders.length,
    bins: params.bins.length,
    binClips: params.binClips.length,
    formulas: params.formulas.length,
    customPositions: params.customPositions.length,
  };
}
