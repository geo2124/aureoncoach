import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudOff,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { ALL_COACH_ROLES, CoachRole } from '../types/aureon';
import {
  isFirebaseConfigured,
  reloadCoachUser,
  resendCoachVerificationEmail,
  signInCoachWithEmail,
  signInWithGoogle,
  signUpCoachWithEmail,
} from '../lib/firebase';

interface CoachAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null;
  onAuthSuccess?: (role: CoachRole, displayName?: string) => void;
  onVerificationRefreshed?: (user: User) => void;
}

function formatAuthError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')) {
    return 'Invalid email or password. Please check your credentials and try again.';
  }
  if (raw.includes('auth/user-not-found')) {
    return 'No coach account found for that email. Switch to Create Account to register.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists. Switch to Sign In instead.';
  }
  if (raw.includes('auth/weak-password')) {
    return 'Password must be at least 6 characters long.';
  }
  if (raw.includes('auth/operation-not-allowed')) {
    return 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method -> Email/Password). Use Google Sign-In or enable Email/Password.';
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'Google sign-in popup was closed before completion.';
  }
  if (raw.includes('auth/popup-blocked')) {
    return 'Browser blocked the Google sign-in popup. Allow popups for this site and try again.';
  }
  if (raw.includes('auth/too-many-requests')) {
    return 'Too many attempts. Wait a moment and try again.';
  }
  return raw.replace(/^Firebase:\s*/i, '');
}

export const CoachAuthModal: React.FC<CoachAuthModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onAuthSuccess,
  onVerificationRefreshed,
}) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [displayName, setDisplayName] = useState<string>('');
  const [coachRole, setCoachRole] = useState<CoachRole>('Head Coach');
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [googleLoading, setGoogleLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setInfoMsg(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isPendingVerification = Boolean(currentUser && !currentUser.emailVerified);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setGoogleLoading(true);
    try {
      await signInWithGoogle(coachRole);
      onAuthSuccess?.(coachRole);
      onClose();
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg('Enter both email and password.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'signin') {
        const user = await signInCoachWithEmail(email, password);
        onAuthSuccess?.(coachRole);
        if (user.emailVerified) {
          onClose();
        } else {
          setInfoMsg('Signed in! Verify your email to activate Live Cloud Firestore writes.');
        }
      } else {
        const cleanName = displayName.trim() || email.split('@')[0];
        const { verificationSent } = await signUpCoachWithEmail({
          email,
          password,
          displayName: cleanName,
          coachRole,
        });
        onAuthSuccess?.(coachRole, cleanName);
        setInfoMsg(
          verificationSent
            ? 'Account created! We sent a verification link to your inbox — click it, then hit Refresh Status below to unlock Live Cloud Sync.'
            : 'Account created! Verify your email address to unlock Live Cloud Firestore sync.'
        );
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      await resendCoachVerificationEmail();
      setInfoMsg('Verification email resent. Check your inbox or spam folder.');
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefreshVerification = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const refreshed = await reloadCoachUser();
      if (refreshed?.emailVerified) {
        onVerificationRefreshed?.(refreshed);
        onClose();
      } else {
        setInfoMsg('Email is not verified yet. Open the link in your inbox, then click Refresh Status again.');
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-900/50 dark:bg-black/80 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="coach-auth-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.12] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/40 dark:border-[#D4AF37]/40 flex items-center justify-center shrink-0">
              {isFirebaseConfigured ? (
                <Cloud className="w-4 h-4 text-[#9A7214] dark:text-[#F3D06B]" />
              ) : (
                <CloudOff className="w-4 h-4 text-slate-500 dark:text-neutral-400" />
              )}
            </span>
            <div className="min-w-0">
              <h2
                id="coach-auth-modal-title"
                className="text-sm font-display font-bold text-slate-900 dark:text-white truncate"
              >
                {isPendingVerification
                  ? 'Verify Coach Email'
                  : mode === 'signin'
                  ? 'Coach Sign In — Live Cloud DB'
                  : 'Create Coach Workspace Account'}
              </h2>
              <p className="text-[11px] text-slate-600 dark:text-neutral-400 truncate">
                Multi-tenant real-time sync across bench laptops &amp; tablets
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close sign-in dialog"
            className="p-1.5 rounded-lg text-slate-500 dark:text-neutral-400 hover:bg-slate-100 dark:hover:bg-white/[0.06] hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {!isFirebaseConfigured ? (
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-[#D4AF37]/10 border border-[#B48A1E]/35 dark:border-[#D4AF37]/35 text-xs text-slate-700 dark:text-neutral-200 space-y-1.5">
                <div className="font-semibold text-[#9A7214] dark:text-[#F3D06B]">
                  Running in Local Demo Mode
                </div>
                <p className="text-[11px] text-slate-600 dark:text-neutral-400 leading-relaxed">
                  Firebase environment variables (<span className="font-mono">VITE_FIREBASE_API_KEY</span>,{' '}
                  <span className="font-mono">VITE_FIREBASE_PROJECT_ID</span>,{' '}
                  <span className="font-mono">VITE_FIREBASE_APP_ID</span>) are not configured yet.
                  All rosters, possessions, bins, and formulas continue saving safely to local storage.
                </p>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] cursor-pointer"
                >
                  Continue in Local Demo Mode
                </button>
              </div>
            </div>
          ) : isPendingVerification && currentUser ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-[#D4AF37]/12 border border-[#B48A1E]/40 dark:border-[#D4AF37]/40 space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#9A7214] dark:text-[#F3D06B]">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  Email Verification Required for Cloud Writes
                </div>
                <p className="text-[11px] text-slate-700 dark:text-neutral-300 leading-relaxed">
                  Signed in as <span className="font-mono font-semibold">{currentUser.email}</span>.
                  Open the verification email sent by Firebase, then click Refresh Status to unlock real-time Firestore sync.
                </p>
              </div>

              {infoMsg && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-emerald-50 dark:bg-[#10B981]/12 border border-[#059669]/35 dark:border-[#10B981]/35 text-[11px] text-[#059669] dark:text-[#10B981]">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{infoMsg}</span>
                </div>
              )}

              {errorMsg && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 dark:bg-[#EF4444]/12 border border-[#DC2626]/35 dark:border-[#EF4444]/35 text-[11px] text-[#DC2626] dark:text-[#EF4444]">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => void handleResendVerification()}
                  disabled={submitting}
                  className="px-3 py-2 rounded-lg text-xs font-medium bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white disabled:opacity-50 cursor-pointer"
                >
                  Resend Email
                </button>
                <button
                  type="button"
                  onClick={() => void handleRefreshVerification()}
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  Refresh Status
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Segmented Sign In / Sign Up Switch */}
              <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'signin'
                      ? 'bg-white dark:bg-[#23252C] text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                      : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setErrorMsg(null);
                    setInfoMsg(null);
                  }}
                  className={`py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'signup'
                      ? 'bg-white dark:bg-[#23252C] text-slate-900 dark:text-white shadow-xs dark:shadow-none'
                      : 'text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  Create Account
                </button>
              </div>

              {/* Google Sign-In CTA */}
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={googleLoading || submitting}
                className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 rounded-xl text-xs font-semibold bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.14] text-slate-900 dark:text-white hover:border-[#B48A1E] dark:hover:border-[#D4AF37]/60 hover:bg-amber-50/50 dark:hover:bg-[#D4AF37]/10 disabled:opacity-55 transition-colors cursor-pointer"
              >
                {googleLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#9A7214] dark:text-[#F3D06B]" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                )}
                <span>Continue with Google (Instant Verified Sync)</span>
              </button>

              <div className="relative flex items-center">
                <div className="flex-1 border-t border-slate-200 dark:border-white/[0.08]" />
                <span className="px-2.5 text-[10px] font-medium uppercase tracking-wider text-slate-400 dark:text-neutral-500">
                  or email &amp; password
                </span>
                <div className="flex-1 border-t border-slate-200 dark:border-white/[0.08]" />
              </div>

              <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
                {mode === 'signup' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-700 dark:text-neutral-300">
                        Coach Name
                      </label>
                      <div className="relative">
                        <UserIcon className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={displayName}
                          onChange={(e) => setDisplayName(e.target.value)}
                          placeholder="Coach Dimitri"
                          maxLength={80}
                          required
                          className="w-full pl-8 pr-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-700 dark:text-neutral-300">
                        Coaching Role
                      </label>
                      <select
                        value={coachRole}
                        onChange={(e) => setCoachRole(e.target.value as CoachRole)}
                        className="w-full px-2.5 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] text-slate-900 dark:text-white focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                      >
                        {ALL_COACH_ROLES.map((role) => (
                          <option key={role} value={role}>
                            {role}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-700 dark:text-neutral-300">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="coach@club.org"
                      required
                      autoComplete="email"
                      className="w-full pl-8 pr-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-700 dark:text-neutral-300">
                    Password
                  </label>
                  <div className="relative">
                    <Lock className="w-3.5 h-3.5 text-slate-400 dark:text-neutral-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      required
                      minLength={6}
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      className="w-full pl-8 pr-3 py-2 rounded-lg text-xs bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
                    />
                  </div>
                </div>

                {errorMsg && (
                  <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 dark:bg-[#EF4444]/12 border border-[#DC2626]/35 dark:border-[#EF4444]/35 text-[11px] text-[#DC2626] dark:text-[#EF4444]">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {infoMsg && (
                  <div className="flex items-start gap-2 p-3 rounded-lg bg-emerald-50 dark:bg-[#10B981]/12 border border-[#059669]/35 dark:border-[#10B981]/35 text-[11px] text-[#059669] dark:text-[#10B981]">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{infoMsg}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || googleLoading}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] disabled:opacity-55 transition-colors cursor-pointer"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {mode === 'signin' ? 'Sign In with Email' : 'Create Coach Account'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
