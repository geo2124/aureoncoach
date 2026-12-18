// Deterministic YouTube URL parsing, time formatting, and IFrame Player API loader

export interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  setPlaybackRate: (suggestedRate: number) => void;
  getPlaybackRate: () => number;
  loadVideoById: (
    videoIdOrConfig:
      | string
      | {
          videoId: string;
          startSeconds?: number;
          endSeconds?: number;
        }
  ) => void;
  cueVideoById: (
    videoIdOrConfig:
      | string
      | {
          videoId: string;
          startSeconds?: number;
          endSeconds?: number;
        }
  ) => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  destroy: () => void;
}

export interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      videoId?: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { target: YTPlayerInstance; data: number }) => void;
        onPlaybackRateChange?: (event: { target: YTPlayerInstance; data: number }) => void;
        onError?: (event: { target: YTPlayerInstance; data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: -1;
    ENDED: 0;
    PLAYING: 1;
    PAUSED: 2;
    BUFFERING: 3;
    CUED: 5;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

/**
 * Extracts a valid 11-character YouTube video_id from standard watch URLs,
 * shortened youtu.be URLs, live stream URLs, embed URLs, shorts URLs, or bare IDs.
 */
export function extractYouTubeVideoId(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (YOUTUBE_ID_REGEX.test(trimmed)) {
    return trimmed;
  }

  let normalized = trimmed;
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  try {
    const url = new URL(normalized);
    const host = url.hostname.replace(/^www\./i, '').toLowerCase();

    // Short URL: youtu.be/VIDEO_ID
    if (host === 'youtu.be') {
      const seg = url.pathname.split('/').filter(Boolean)[0] ?? '';
      return YOUTUBE_ID_REGEX.test(seg) ? seg : null;
    }

    if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      // Standard watch URL: youtube.com/watch?v=VIDEO_ID
      const vParam = url.searchParams.get('v');
      if (vParam && YOUTUBE_ID_REGEX.test(vParam)) {
        return vParam;
      }

      // Live, embed, shorts, or /v/ URLs
      const segments = url.pathname.split('/').filter(Boolean);
      if (
        segments.length >= 2 &&
        ['live', 'embed', 'shorts', 'v'].includes(segments[0].toLowerCase())
      ) {
        const candidate = segments[1];
        if (YOUTUBE_ID_REGEX.test(candidate)) {
          return candidate;
        }
      }
    }
  } catch {
    // Fall through to regex fallback below
  }

  // Fallback regex for messy pasted strings containing a YouTube URL
  const fallbackMatch = trimmed.match(
    /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|live\/|embed\/|shorts\/))([a-zA-Z0-9_-]{11})/
  );
  return fallbackMatch?.[1] ?? null;
}

export function buildCanonicalYouTubeUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function formatVideoTimestamp(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '00:00';
  const whole = Math.floor(totalSeconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const seconds = whole % 60;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatFfmpegTime(totalSeconds: number): string {
  const safe = Number.isFinite(totalSeconds) && totalSeconds >= 0 ? totalSeconds : 0;
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function hasVideoTimestamp(pos: {
  video_id?: string;
  video_start_sec?: number;
  video_end_sec?: number;
}): pos is { video_id: string; video_start_sec: number; video_end_sec?: number } {
  return (
    typeof pos.video_id === 'string' &&
    pos.video_id.length > 0 &&
    typeof pos.video_start_sec === 'number' &&
    Number.isFinite(pos.video_start_sec)
  );
}

export function sanitizeClipFilename(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_').slice(0, 96);
  const base = cleaned || 'aureon_clip';
  return base.toLowerCase().endsWith('.mp4') ? base : `${base}.mp4`;
}

export function buildClipFilename(teamCode: string, possessionId: string, startSec: number, endSec: number): string {
  const s = Math.max(0, Math.floor(startSec));
  const e = Math.max(s + 1, Math.ceil(endSec));
  return sanitizeClipFilename(`${teamCode}_${possessionId}_${s}s-${e}s.mp4`);
}

function escapeShellSingleQuote(val: string): string {
  return `'${val.replace(/'/g, `'\\''`)}'`;
}

/**
 * Generates an exact 1-line yt-dlp + ffmpeg clip extraction command with strict shell escaping.
 */
export function buildYtDlpFfmpegCommand(params: {
  videoUrl: string;
  startSec: number;
  endSec: number;
  filename: string;
}): string {
  const safeStart = formatFfmpegTime(Math.max(0, params.startSec));
  const safeEnd = formatFfmpegTime(Math.max(params.startSec + 1, params.endSec));
  const safeFilename = sanitizeClipFilename(params.filename);
  const safeUrl = escapeShellSingleQuote(params.videoUrl);
  return `ffmpeg -ss ${safeStart} -to ${safeEnd} -i "$(yt-dlp -f 'best[ext=mp4]/best' -g ${safeUrl})" -c copy ${escapeShellSingleQuote(safeFilename)}`;
}

let ytApiLoadPromise: Promise<YTNamespace> | null = null;

export function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('YouTube IFrame API requires a browser environment.'));
  }

  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }

  if (ytApiLoadPromise) {
    return ytApiLoadPromise;
  }

  ytApiLoadPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existingReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof existingReady === 'function') {
        existingReady();
      }
      if (window.YT && typeof window.YT.Player === 'function') {
        resolve(window.YT);
      } else {
        reject(new Error('YouTube IFrame API initialized without Player constructor.'));
      }
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://www.youtube.com/iframe_api"]'
    );
    if (!existingScript) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => {
        ytApiLoadPromise = null;
        reject(new Error('Failed to load YouTube IFrame Player API script.'));
      };
      document.head.appendChild(tag);
    }

    // Safety poll in case the script already finished loading before callback attached
    const poll = window.setInterval(() => {
      if (window.YT && typeof window.YT.Player === 'function') {
        window.clearInterval(poll);
        resolve(window.YT);
      }
    }, 150);

    window.setTimeout(() => {
      window.clearInterval(poll);
    }, 15000);
  });

  return ytApiLoadPromise;
}
