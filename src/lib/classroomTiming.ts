import { supabase } from "@/integrations/supabase/client";

/**
 * Authoritative classroom timing utilities.
 * All countdown calculations derive remaining time from persistent server/session
 * timestamps rather than local component intervals or browser storage.
 */

let cachedServerOffsetMs = 0;
let lastSyncAtMs = 0;
const SERVER_SYNC_TTL_MS = 5 * 60 * 1000;

/**
 * Synchronizes client clock offset against Supabase Postgres `now()` via `get_server_time` RPC,
 * falling back to HTTP `Date` header from the Supabase REST endpoint if the RPC is unavailable.
 */
export async function syncServerTimeOffset(force = false): Promise<number> {
  const now = Date.now();
  if (!force && lastSyncAtMs > 0 && now - lastSyncAtMs < SERVER_SYNC_TTL_MS) {
    return cachedServerOffsetMs;
  }

  try {
    const t0 = Date.now();
    const { data, error } = await supabase.rpc("get_server_time" as any);
    const t1 = Date.now();
    if (!error && data) {
      const serverMs = new Date(data as string).getTime();
      if (!Number.isNaN(serverMs)) {
        const midpoint = (t0 + t1) / 2;
        cachedServerOffsetMs = Math.round(serverMs - midpoint);
        lastSyncAtMs = t1;
        return cachedServerOffsetMs;
      }
    }
  } catch {
    // Fallback below
  }

  // Fallback: read HTTP Date header from Supabase REST root
  try {
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (supabaseUrl && anonKey) {
      const t0 = Date.now();
      const res = await fetch(`${supabaseUrl}/rest/v1/`, {
        method: "HEAD",
        headers: { apikey: anonKey },
      });
      const t1 = Date.now();
      const dateHeader = res.headers.get("date");
      if (dateHeader) {
        const serverMs = new Date(dateHeader).getTime();
        if (!Number.isNaN(serverMs)) {
          const midpoint = (t0 + t1) / 2;
          cachedServerOffsetMs = Math.round(serverMs - midpoint);
          lastSyncAtMs = t1;
          return cachedServerOffsetMs;
        }
      }
    }
  } catch {
    // Keep last known or 0 offset
  }

  return cachedServerOffsetMs;
}

/**
 * Returns the current timestamp synchronized with server time.
 */
export function getSyncedNowMs(offsetMs: number = cachedServerOffsetMs): number {
  return Date.now() + offsetMs;
}

export type SessionPhase = "upcoming" | "active" | "ended" | "cancelled";

export interface SessionCountdownState {
  phase: SessionPhase;
  /** Seconds until session starts (when phase === "upcoming") or remaining until session ends (when phase === "active") */
  seconds: number;
  startMs: number;
  endMs: number;
}

/**
 * Resolves authoritative start/end timestamps and computes the current phase & remaining seconds.
 * Never resets on page refresh because it depends strictly on persistent DB timestamps.
 */
export function computeSessionCountdown(params: {
  scheduledStart: string;
  scheduledEnd?: string | null;
  durationMinutes?: number | null;
  status?: string | null;
  endedAt?: string | null;
  serverOffsetMs?: number;
}): SessionCountdownState {
  const {
    scheduledStart,
    scheduledEnd,
    durationMinutes,
    status,
    endedAt,
    serverOffsetMs = cachedServerOffsetMs,
  } = params;

  const startMs = new Date(scheduledStart).getTime();
  const safeDurationMins = typeof durationMinutes === "number" && durationMinutes > 0 ? durationMinutes : 60;
  const parsedEndMs = scheduledEnd ? new Date(scheduledEnd).getTime() : NaN;
  const endMs = !Number.isNaN(parsedEndMs)
    ? parsedEndMs
    : startMs + safeDurationMins * 60_000;

  if (status === "cancelled") {
    return { phase: "cancelled", seconds: 0, startMs, endMs };
  }

  if (status === "ended" || status === "completed" || Boolean(endedAt)) {
    return { phase: "ended", seconds: 0, startMs, endMs };
  }

  const nowMs = getSyncedNowMs(serverOffsetMs);

  if (nowMs >= endMs) {
    return { phase: "ended", seconds: 0, startMs, endMs };
  }

  // If session was explicitly marked live/in_progress early, count down to authoritative endMs
  if (nowMs < startMs && status !== "live" && status !== "in_progress") {
    const untilStartSecs = Math.max(0, Math.ceil((startMs - nowMs) / 1000));
    return { phase: "upcoming", seconds: untilStartSecs, startMs, endMs };
  }

  const remainingSecs = Math.max(0, Math.ceil((endMs - nowMs) / 1000));
  return { phase: "active", seconds: remainingSecs, startMs, endMs };
}

export const DURATION_PRESET_MINUTES = [30, 45, 60, 90] as const;
export const VIRTUAL_CLASS_JOIN_WINDOW_MINUTES = 5;
export const TUTOR_ROOM_JOIN_WINDOW_MINUTES = 8;

export type JoinAccessReason =
  | "instant"
  | "live"
  | "window_open"
  | "host_bypass"
  | "too_early"
  | "ended"
  | "cancelled";

export interface JoinAccessEvaluation {
  canJoin: boolean;
  reason: JoinAccessReason;
  msUntilWindowOpens: number;
  msUntilStart: number;
  unlocksAtMs: number;
  startMs: number;
  endMs: number;
}

/**
 * Evaluates whether a user may enter a scheduled or instant classroom session.
 * - Live Virtual Class participants: allowed starting 5 minutes before scheduled_start (unless instant/live).
 * - Tutor Marketplace student & tutor: allowed starting 8 minutes before scheduled_start (unless instant/in_progress).
 */
export function evaluateJoinAccess(params: {
  scheduledStart: string;
  scheduledEnd?: string | null;
  durationMinutes?: number | null;
  status?: string | null;
  endedAt?: string | null;
  isInstant?: boolean | null;
  isHostBypass?: boolean;
  joinWindowMinutes: number;
  serverOffsetMs?: number;
}): JoinAccessEvaluation {
  const {
    scheduledStart,
    scheduledEnd,
    durationMinutes,
    status,
    endedAt,
    isInstant,
    isHostBypass = false,
    joinWindowMinutes,
    serverOffsetMs = cachedServerOffsetMs,
  } = params;

  const startMs = new Date(scheduledStart).getTime();
  const safeDurationMins = typeof durationMinutes === "number" && durationMinutes > 0 ? durationMinutes : 60;
  const parsedEndMs = scheduledEnd ? new Date(scheduledEnd).getTime() : NaN;
  const endMs = !Number.isNaN(parsedEndMs) ? parsedEndMs : startMs + safeDurationMins * 60_000;
  const unlocksAtMs = startMs - joinWindowMinutes * 60_000;
  const nowMs = getSyncedNowMs(serverOffsetMs);

  if (status === "cancelled") {
    return {
      canJoin: false,
      reason: "cancelled",
      msUntilWindowOpens: 0,
      msUntilStart: 0,
      unlocksAtMs,
      startMs,
      endMs,
    };
  }

  if (status === "ended" || status === "completed" || Boolean(endedAt) || nowMs >= endMs) {
    return {
      canJoin: false,
      reason: "ended",
      msUntilWindowOpens: 0,
      msUntilStart: 0,
      unlocksAtMs,
      startMs,
      endMs,
    };
  }

  if (isInstant) {
    return {
      canJoin: true,
      reason: "instant",
      msUntilWindowOpens: 0,
      msUntilStart: 0,
      unlocksAtMs: nowMs,
      startMs,
      endMs,
    };
  }

  if (status === "live" || status === "in_progress") {
    return {
      canJoin: true,
      reason: "live",
      msUntilWindowOpens: 0,
      msUntilStart: Math.max(0, startMs - nowMs),
      unlocksAtMs,
      startMs,
      endMs,
    };
  }

  if (isHostBypass) {
    return {
      canJoin: true,
      reason: "host_bypass",
      msUntilWindowOpens: Math.max(0, unlocksAtMs - nowMs),
      msUntilStart: Math.max(0, startMs - nowMs),
      unlocksAtMs,
      startMs,
      endMs,
    };
  }

  if (nowMs >= unlocksAtMs) {
    return {
      canJoin: true,
      reason: "window_open",
      msUntilWindowOpens: 0,
      msUntilStart: Math.max(0, startMs - nowMs),
      unlocksAtMs,
      startMs,
      endMs,
    };
  }

  return {
    canJoin: false,
    reason: "too_early",
    msUntilWindowOpens: Math.max(0, unlocksAtMs - nowMs),
    msUntilStart: Math.max(0, startMs - nowMs),
    unlocksAtMs,
    startMs,
    endMs,
  };
}

/**
 * Sends a deduplicated in-app reminder notification and optional browser Notification
 * when a scheduled virtual class or tutoring session is approaching its join window.
 */
export async function sendSessionReminderNotification(params: {
  userId: string;
  sessionKey: string;
  title: string;
  message: string;
  actionUrl: string;
}): Promise<void> {
  const storageKey = `stem_reminder_sent_${params.sessionKey}`;
  try {
    if (typeof window !== "undefined" && sessionStorage.getItem(storageKey) === "1") {
      return;
    }
    if (typeof window !== "undefined") {
      sessionStorage.setItem(storageKey, "1");
    }
  } catch {
    // Ignore storage issues
  }

  try {
    await supabase.from("notifications").insert({
      user_id: params.userId,
      type: "session_reminder",
      title: params.title,
      message: params.message,
      action_url: params.actionUrl,
      read: false,
    });
  } catch {
    // Non-fatal if notifications insert is unavailable
  }

  if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
    try {
      new Notification(params.title, { body: params.message });
    } catch {
      // Ignore browser notification restrictions
    }
  }
}

/**
 * Formats seconds as HH:MM:SS when >= 1 hour, otherwise MM:SS.
 */
export function formatCountdownDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs.toString().padStart(2, "0")}:${mins.toString().padStart(2, "0")}:${secs
      .toString()
      .padStart(2, "0")}`;
  }
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
}
