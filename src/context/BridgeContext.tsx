import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Possession } from '../types/aureon';
import {
  buildCanonicalYouTubeUrl,
  buildClipFilename,
  buildYtDlpFfmpegCommand,
} from '../utils/youtube';

const BRIDGE_URL_STORAGE_KEY = 'aureon_coach_bridge_url_v1';
export const DEFAULT_BRIDGE_URL = 'http://localhost:8000';

export type BridgeStatus = 'unknown' | 'checking' | 'connected' | 'offline';

export interface OfflineClipFallback {
  possessionId: string;
  filename: string;
  command: string;
  copied: boolean;
  reason: string;
}

interface BridgeContextValue {
  bridgeUrl: string;
  setBridgeUrl: (url: string) => void;
  status: BridgeStatus;
  lastCheckedAt: string | null;
  lastError: string | null;
  isSettingsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;
  testConnection: (urlOverride?: string) => Promise<boolean>;
  downloadingClipId: string | null;
  bridgeToast: { text: string; tone: 'success' | 'info' | 'error' } | null;
  dismissToast: () => void;
  offlineFallback: OfflineClipFallback | null;
  dismissOfflineFallback: () => void;
  copyOfflineCommand: () => Promise<void>;
  requestClipDownload: (pos: Possession, teamCode: string) => Promise<void>;
}

const BridgeContext = createContext<BridgeContextValue | undefined>(undefined);

function normalizeBridgeUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, ''));
  } catch {
    return null;
  }
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export const BridgeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [bridgeUrl, setBridgeUrlState] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(BRIDGE_URL_STORAGE_KEY);
      if (saved) return saved;
    } catch {
      // Ignore storage errors
    }
    return DEFAULT_BRIDGE_URL;
  });

  const [status, setStatus] = useState<BridgeStatus>('unknown');
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [downloadingClipId, setDownloadingClipId] = useState<string | null>(null);
  const [bridgeToast, setBridgeToast] = useState<{
    text: string;
    tone: 'success' | 'info' | 'error';
  } | null>(null);
  const [offlineFallback, setOfflineFallback] = useState<OfflineClipFallback | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(BRIDGE_URL_STORAGE_KEY, bridgeUrl);
    } catch {
      // Ignore storage errors
    }
  }, [bridgeUrl]);

  const showToast = useCallback((text: string, tone: 'success' | 'info' | 'error' = 'info') => {
    setBridgeToast({ text, tone });
    window.setTimeout(() => {
      setBridgeToast((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  const setBridgeUrl = useCallback((url: string) => {
    setBridgeUrlState(url);
    setStatus('unknown');
    setLastError(null);
  }, []);

  const testConnection = useCallback(async (urlOverride?: string): Promise<boolean> => {
    const candidate = urlOverride ?? bridgeUrl;
    const cleanUrl = normalizeBridgeUrl(candidate);
    if (!cleanUrl) {
      setStatus('offline');
      setLastError('Enter a valid http:// or https:// bridge URL.');
      setLastCheckedAt(new Date().toLocaleTimeString());
      return false;
    }

    setStatus('checking');
    setLastError(null);

    const probe = async (path: string): Promise<Response> => {
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), 3500);
      try {
        return await fetch(`${cleanUrl}${path}`, {
          method: 'GET',
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeout);
      }
    };

    try {
      let res: Response;
      try {
        res = await probe('/health');
        if (res.status === 404 || res.status === 405) {
          res = await probe('/');
        }
      } catch {
        res = await probe('/');
      }

      if (res.ok || (res.status >= 200 && res.status < 500)) {
        setBridgeUrlState(cleanUrl);
        setStatus('connected');
        setLastError(null);
        setLastCheckedAt(new Date().toLocaleTimeString());
        return true;
      }

      setStatus('offline');
      setLastError(`Bridge responded with HTTP ${res.status}.`);
      setLastCheckedAt(new Date().toLocaleTimeString());
      return false;
    } catch {
      setStatus('offline');
      setLastError('Could not reach local MP4 Clipper Bridge. Verify the server is running.');
      setLastCheckedAt(new Date().toLocaleTimeString());
      return false;
    }
  }, [bridgeUrl]);

  const requestClipDownload = useCallback(
    async (pos: Possession, teamCode: string) => {
      if (!pos.video_id || typeof pos.video_start_sec !== 'number') {
        showToast('No YouTube timestamp attached to this possession.', 'info');
        return;
      }

      const startSec = Math.max(0, Number(pos.video_start_sec.toFixed(1)));
      const endSec =
        typeof pos.video_end_sec === 'number' && pos.video_end_sec > startSec
          ? Number(pos.video_end_sec.toFixed(1))
          : Number((startSec + 12).toFixed(1));
      const videoUrl = pos.video_url || buildCanonicalYouTubeUrl(pos.video_id);
      const filename = buildClipFilename(teamCode, pos.id, startSec, endSec);
      const command = buildYtDlpFfmpegCommand({
        videoUrl,
        startSec,
        endSec,
        filename,
      });

      const cleanUrl = normalizeBridgeUrl(bridgeUrl);

      if (status === 'connected' && cleanUrl) {
        setDownloadingClipId(pos.id);
        showToast(`Requesting ${filename} from MP4 Bridge...`, 'info');
        try {
          const res = await fetch(`${cleanUrl}/clip`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              video_url: videoUrl,
              start_sec: startSec,
              end_sec: endSec,
              filename,
            }),
          });

          if (!res.ok) {
            throw new Error(`Bridge returned HTTP ${res.status}`);
          }

          const contentType = res.headers.get('content-type') ?? '';
          if (contentType.includes('application/json')) {
            const payload = (await res.json()) as { download_url?: string; url?: string };
            const dlUrl = payload.download_url ?? payload.url;
            if (dlUrl) {
              const link = document.createElement('a');
              link.href = dlUrl;
              link.download = filename;
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
              showToast(`Downloaded ${filename}`, 'success');
              return;
            }
          }

          const blob = await res.blob();
          const objectUrl = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = objectUrl;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          document.body.removeChild(link);
          window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
          showToast(`Downloaded ${filename}`, 'success');
          return;
        } catch (err) {
          setStatus('offline');
          const copied = await copyTextSafe(command);
          setOfflineFallback({
            possessionId: pos.id,
            filename,
            command,
            copied,
            reason:
              err instanceof Error
                ? `Bridge request failed (${err.message}).`
                : 'Local bridge request failed.',
          });
          return;
        } finally {
          setDownloadingClipId(null);
        }
      }

      // Bridge is offline or untested -> copy exact 1-line yt-dlp + ffmpeg command and show modal
      const copied = await copyTextSafe(command);
      setOfflineFallback({
        possessionId: pos.id,
        filename,
        command,
        copied,
        reason: 'Local MP4 Clipper Bridge is offline.',
      });
      if (copied) {
        showToast('Bridge offline — yt-dlp + ffmpeg command copied to clipboard.', 'info');
      }
    },
    [bridgeUrl, status, showToast]
  );

  const copyOfflineCommand = useCallback(async () => {
    if (!offlineFallback) return;
    const ok = await copyTextSafe(offlineFallback.command);
    setOfflineFallback((prev) => (prev ? { ...prev, copied: ok } : prev));
    if (ok) {
      showToast('Copied yt-dlp + ffmpeg command to clipboard.', 'success');
    }
  }, [offlineFallback, showToast]);

  return (
    <BridgeContext.Provider
      value={{
        bridgeUrl,
        setBridgeUrl,
        status,
        lastCheckedAt,
        lastError,
        isSettingsOpen,
        openSettings: () => setIsSettingsOpen(true),
        closeSettings: () => setIsSettingsOpen(false),
        testConnection,
        downloadingClipId,
        bridgeToast,
        dismissToast: () => setBridgeToast(null),
        offlineFallback,
        dismissOfflineFallback: () => setOfflineFallback(null),
        copyOfflineCommand,
        requestClipDownload,
      }}
    >
      {children}
    </BridgeContext.Provider>
  );
};

export function useBridge(): BridgeContextValue {
  const ctx = useContext(BridgeContext);
  if (!ctx) {
    throw new Error('useBridge must be used within a BridgeProvider');
  }
  return ctx;
}
