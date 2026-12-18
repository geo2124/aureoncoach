import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Loader2,
  RefreshCw,
  Server,
  Terminal,
  WifiOff,
  X,
  AlertCircle,
  Info,
} from 'lucide-react';
import { DEFAULT_BRIDGE_URL, useBridge } from '../context/BridgeContext';

export const BridgeSettingsModal: React.FC = () => {
  const {
    bridgeUrl,
    setBridgeUrl,
    status,
    lastCheckedAt,
    lastError,
    isSettingsOpen,
    closeSettings,
    testConnection,
  } = useBridge();

  const [draftUrl, setDraftUrl] = useState<string>(bridgeUrl);

  useEffect(() => {
    if (isSettingsOpen) {
      setDraftUrl(bridgeUrl);
    }
  }, [isSettingsOpen, bridgeUrl]);

  useEffect(() => {
    if (!isSettingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSettings();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSettingsOpen, closeSettings]);

  if (!isSettingsOpen) return null;

  const handleSaveAndTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setBridgeUrl(draftUrl);
    await testConnection(draftUrl);
  };

  const renderStatusBadge = () => {
    if (status === 'checking') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/40 dark:border-[#D4AF37]/40 text-[#9A7214] dark:text-[#F3D06B]">
          <Loader2 className="w-3 h-3 animate-spin" />
          Checking...
        </span>
      );
    }
    if (status === 'connected') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-[#10B981]/15 border border-[#059669]/35 dark:border-[#10B981]/35 text-[#059669] dark:text-[#10B981]">
          <CheckCircle2 className="w-3 h-3" />
          Connected
        </span>
      );
    }
    if (status === 'offline') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-red-50 dark:bg-[#EF4444]/15 border border-[#DC2626]/35 dark:border-[#EF4444]/35 text-[#DC2626] dark:text-[#EF4444]">
          <WifiOff className="w-3 h-3" />
          Offline
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.12] text-slate-600 dark:text-neutral-400">
        <WifiOff className="w-3 h-3" />
        Offline (Untested)
      </span>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-slate-900/45 dark:bg-black/75 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bridge-settings-title"
      onClick={closeSettings}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.12] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/40 dark:border-[#D4AF37]/40 flex items-center justify-center shrink-0">
              <Server className="w-4 h-4 text-[#9A7214] dark:text-[#F3D06B]" />
            </span>
            <div className="min-w-0">
              <h2
                id="bridge-settings-title"
                className="text-sm font-display font-bold text-slate-900 dark:text-white truncate"
              >
                Local MP4 Clipper Bridge
              </h2>
              <p className="text-[11px] text-slate-600 dark:text-neutral-400 truncate">
                Direct raw MP4 clip downloads via your local yt-dlp + ffmpeg service
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeSettings}
            aria-label="Close bridge settings"
            className="p-1.5 rounded-lg text-slate-500 dark:text-neutral-400 hover:bg-slate-100 dark:hover:bg-white/[0.06] hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSaveAndTest(e)} className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08]">
            <div>
              <div className="text-[11px] font-medium text-slate-600 dark:text-neutral-400">
                Bridge Status
              </div>
              {lastCheckedAt && (
                <div className="text-[10px] font-mono text-slate-500 dark:text-neutral-500 mt-0.5">
                  Last checked: {lastCheckedAt}
                </div>
              )}
            </div>
            {renderStatusBadge()}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="bridge-url-input"
                className="text-xs font-semibold text-slate-900 dark:text-white"
              >
                Bridge Server URL
              </label>
              <button
                type="button"
                onClick={() => setDraftUrl(DEFAULT_BRIDGE_URL)}
                className="text-[11px] font-medium text-[#9A7214] dark:text-[#F3D06B] hover:underline cursor-pointer"
              >
                Reset default
              </button>
            </div>
            <input
              id="bridge-url-input"
              type="url"
              value={draftUrl}
              onChange={(e) => setDraftUrl(e.target.value)}
              placeholder={DEFAULT_BRIDGE_URL}
              className="w-full px-3 py-2 rounded-lg text-xs font-mono bg-slate-50 dark:bg-[#0E0F12] border border-slate-300 dark:border-white/[0.1] text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none focus:border-[#B48A1E] dark:focus:border-[#D4AF37]"
            />
          </div>

          {lastError && status === 'offline' && (
            <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 dark:bg-[#EF4444]/10 border border-[#DC2626]/30 dark:border-[#EF4444]/30 text-[11px] text-[#DC2626] dark:text-[#EF4444]">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{lastError}</span>
            </div>
          )}

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.08] space-y-1.5">
            <div className="text-[11px] font-semibold text-slate-700 dark:text-neutral-300 flex items-center gap-1.5">
              <Terminal className="w-3.5 h-3.5 text-[#9A7214] dark:text-[#F3D06B]" />
              Expected Endpoint Contract
            </div>
            <pre className="text-[10px] font-mono text-slate-600 dark:text-neutral-400 overflow-x-auto leading-relaxed">
{`GET  /health  -> 200 OK
POST /clip    -> { video_url, start_sec, end_sec, filename }
                 returns video/mp4 blob or { download_url }`}
            </pre>
            <p className="text-[10px] text-slate-500 dark:text-neutral-500">
              When offline, clicking Download Video MP4 automatically copies the exact 1-line yt-dlp + ffmpeg command to your clipboard.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={closeSettings}
              className="px-3.5 py-2 rounded-lg text-xs font-medium bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={status === 'checking'}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {status === 'checking' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Testing...
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  Save &amp; Test Connection
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export const BridgeOfflineFallbackModal: React.FC = () => {
  const {
    offlineFallback,
    dismissOfflineFallback,
    copyOfflineCommand,
    openSettings,
  } = useBridge();

  useEffect(() => {
    if (!offlineFallback) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismissOfflineFallback();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [offlineFallback, dismissOfflineFallback]);

  if (!offlineFallback) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-900/45 dark:bg-black/75 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bridge-fallback-title"
      onClick={dismissOfflineFallback}
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#18191D] border border-slate-200 dark:border-white/[0.12] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/40 dark:border-[#D4AF37]/40 flex items-center justify-center shrink-0">
              <Terminal className="w-4 h-4 text-[#9A7214] dark:text-[#F3D06B]" />
            </span>
            <div className="min-w-0">
              <h2
                id="bridge-fallback-title"
                className="text-sm font-display font-bold text-slate-900 dark:text-white"
              >
                Manual MP4 Clip Command
              </h2>
              <p className="text-[11px] text-slate-600 dark:text-neutral-400 truncate">
                {offlineFallback.reason}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={dismissOfflineFallback}
            aria-label="Close command dialog"
            className="p-1.5 rounded-lg text-slate-500 dark:text-neutral-400 hover:bg-slate-100 dark:hover:bg-white/[0.06] hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono text-slate-700 dark:text-neutral-300">
              Output file:{' '}
              <span className="font-semibold text-slate-900 dark:text-white">
                {offlineFallback.filename}
              </span>
            </span>
            {offlineFallback.copied ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 dark:bg-[#10B981]/15 border border-[#059669]/35 dark:border-[#10B981]/35 text-[#059669] dark:text-[#10B981]">
                <ClipboardCheck className="w-3 h-3" />
                Copied to clipboard
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-[#D4AF37]/15 border border-[#B48A1E]/40 dark:border-[#D4AF37]/40 text-[#9A7214] dark:text-[#F3D06B]">
                Click Copy below
              </span>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] overflow-x-auto">
            <code className="text-[11px] font-mono text-slate-900 dark:text-[#F3D06B] whitespace-pre-wrap break-all select-all leading-relaxed">
              {offlineFallback.command}
            </code>
          </div>

          <p className="text-[11px] text-slate-600 dark:text-neutral-400">
            Run this 1-line command in any terminal with <span className="font-mono font-semibold text-slate-900 dark:text-white">yt-dlp</span> and <span className="font-mono font-semibold text-slate-900 dark:text-white">ffmpeg</span> installed, or configure a running local bridge server.
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-white/[0.06]">
            <button
              type="button"
              onClick={() => {
                dismissOfflineFallback();
                openSettings();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-slate-100 dark:bg-[#0E0F12] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-neutral-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <Server className="w-3.5 h-3.5" />
              Bridge Settings
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={dismissOfflineFallback}
                className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => void copyOfflineCommand()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#C59B27] dark:bg-[#D4AF37] text-[#0E0F12] hover:bg-[#B48A1E] dark:hover:bg-[#F3D06B] transition-colors cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                Copy Command
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const BridgeToast: React.FC = () => {
  const { bridgeToast, dismissToast } = useBridge();

  if (!bridgeToast) return null;

  const toneStyles =
    bridgeToast.tone === 'success'
      ? 'bg-emerald-50 dark:bg-[#121C18] border-[#059669]/40 dark:border-[#10B981]/40 text-[#059669] dark:text-[#10B981]'
      : bridgeToast.tone === 'error'
      ? 'bg-red-50 dark:bg-[#1F1416] border-[#DC2626]/40 dark:border-[#EF4444]/40 text-[#DC2626] dark:text-[#EF4444]'
      : 'bg-white dark:bg-[#18191D] border-[#B48A1E]/45 dark:border-[#D4AF37]/45 text-slate-900 dark:text-white';

  const Icon =
    bridgeToast.tone === 'success'
      ? CheckCircle2
      : bridgeToast.tone === 'error'
      ? AlertCircle
      : Info;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed right-4 bottom-16 lg:bottom-5 z-[90] max-w-sm flex items-center gap-2.5 px-3.5 py-2.5 rounded-xl border shadow-xl text-xs font-medium ${toneStyles}`}
    >
      <Icon className="w-4 h-4 shrink-0" />
      <span className="leading-snug">{bridgeToast.text}</span>
      <button
        type="button"
        onClick={dismissToast}
        aria-label="Dismiss notification"
        className="ml-1 p-0.5 opacity-70 hover:opacity-100 cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
