// How long a device stays signed in. Each device picks its own duration without activity (Settings →
// Security), remembered in a cookie for its next sign-in, as on Prisme. Whatever the activity, a session
// never outlives SESSION_MAX_DAYS after its sign-in.

import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { SECURE_COOKIES, SESSION_IDLE_DAYS, SESSION_MAX_DAYS } from "./config.ts";

const DAY = 24 * 60 * 60_000;
const COOKIE = "session-days";

export const DEFAULT_DAYS = Math.min(SESSION_IDLE_DAYS, SESSION_MAX_DAYS);
/** The durations on offer, in days without activity. */
export const DURATIONS = [...new Set([1, 7, 30, 90, DEFAULT_DAYS])].filter((d) => d <= SESSION_MAX_DAYS).sort((a, b) => a - b);

export const isDuration = (v: unknown): v is number => typeof v === "number" && DURATIONS.includes(v);

/** This device's choice. The cookie can be edited: only an offered duration counts. */
export function preferredDays(c: Context): number {
  const days = Number(getCookie(c, COOKIE));
  return isDuration(days) ? days : DEFAULT_DAYS;
}

export function rememberDays(c: Context, days: number) {
  setCookie(c, COOKIE, String(days), { httpOnly: true, secure: SECURE_COOKIES, sameSite: "Lax", path: "/", maxAge: 365 * 24 * 60 * 60 });
}

/** When a session active now ends: after its idle days, or at its maximum age if that's sooner. */
export const sessionExpiry = (createdAt: number, idleDays: number, now = Date.now()) =>
  new Date(Math.min(now + Math.min(idleDays, SESSION_MAX_DAYS) * DAY, createdAt + SESSION_MAX_DAYS * DAY));
