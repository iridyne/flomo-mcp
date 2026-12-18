import path from "node:path";
import { SYNC_FRESH_MS } from "./flomo/memos.js";
import type { FlomoCredentials } from "./flomo/types.js";

/** Memo / token files. Override with FLOMO_DATA_DIR. */
export const DEFAULT_DATA_DIR = "/workspace/cache/flomo-cache";

export type AppConfig = {
  dataDir: string;
  credentials: FlomoCredentials;
  /** 0 disables the in-process interval. Startup still forces one round. */
  syncIntervalMs: number;
};

export type EnvLike = Record<string, string | undefined>;

function stripBearer(raw: string): string {
  return raw.trim().replace(/^Bearer\s+/i, "");
}

function normalizeEpochSec(raw: unknown): number | null {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 1e12 ? Math.floor(n / 1000) : Math.floor(n);
}

type ParsedAuthBlob = {
  accessToken: string | null;
  refreshToken: string | null;
  accessExpiresAt: number | null;
  refreshExpiresAt: number | null;
};

function parseAuthBlob(raw: string | undefined): ParsedAuthBlob | null {
  const text = raw?.trim() ?? "";
  if (!text.startsWith("{")) return null;
  try {
    const obj: unknown = JSON.parse(text);
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
    const rec = obj as Record<string, unknown>;
    const accessRaw = typeof rec.access_token === "string" ? stripBearer(rec.access_token) : "";
    const refreshRaw = typeof rec.refresh_token === "string" ? rec.refresh_token.trim() : "";
    return {
      accessToken: accessRaw || null,
      refreshToken: refreshRaw || null,
      accessExpiresAt: normalizeEpochSec(rec.access_expires_at ?? rec.access_token_expires_at),
      refreshExpiresAt: normalizeEpochSec(rec.refresh_expires_at ?? rec.refresh_token_expires_at),
    };
  } catch {
    return null;
  }
}

export function parseCredentials(
  env: EnvLike,
): FlomoCredentials | { error: string } {
  const authBlob = parseAuthBlob(env.FLOMO_AUTH_JSON);
  const accessBlob = parseAuthBlob(env.FLOMO_ACCESS_TOKEN);
  const refreshBlob = parseAuthBlob(env.FLOMO_REFRESH_TOKEN);

  const accessToken =
    (accessBlob ? accessBlob.accessToken : stripBearer(env.FLOMO_ACCESS_TOKEN ?? "")) ||
    authBlob?.accessToken ||
    refreshBlob?.accessToken ||
    "";
  const refreshToken =
    (refreshBlob ? refreshBlob.refreshToken : env.FLOMO_REFRESH_TOKEN?.trim()) ||
    authBlob?.refreshToken ||
    accessBlob?.refreshToken ||
    "";
  const accessExpiresAt =
    authBlob?.accessExpiresAt ??
    accessBlob?.accessExpiresAt ??
    refreshBlob?.accessExpiresAt ??
    null;
  const refreshExpiresAt =
    authBlob?.refreshExpiresAt ??
    accessBlob?.refreshExpiresAt ??
    refreshBlob?.refreshExpiresAt ??
    null;

  const account = env.FLOMO_ACCOUNT?.trim() ?? "";
  const password = env.FLOMO_PASSWORD ?? "";
  const placeholderAccount = /your_phone_or_email_here/.test(account);
  const placeholderPassword = /your_password_here/.test(password);
  const usablePassword = Boolean(
    account && password && !placeholderAccount && !placeholderPassword,
  );
  if (!accessToken && !refreshToken && !usablePassword) {
    return {
      error: "需要 FLOMO_ACCESS_TOKEN / FLOMO_REFRESH_TOKEN，或 FLOMO_ACCOUNT + FLOMO_PASSWORD。",
    };
  }
  return {
    accessToken: accessToken || null,
    refreshToken: refreshToken || null,
    accessExpiresAt,
    refreshExpiresAt,
    account: usablePassword ? account : null,
    password: usablePassword ? password : null,
  };
}

export function resolveDataDir(raw: string | undefined): string {
  const dir = raw?.trim();
  return path.resolve(dir || DEFAULT_DATA_DIR);
}

/** Unset keeps the fresh-window length. `0` or `off` disables the interval. */
export function parseSyncIntervalMs(
  raw: string | undefined,
): number | { error: string } {
  if (raw == null || raw.trim() === "") return SYNC_FRESH_MS;
  const text = raw.trim();
  if (text === "0" || text.toLowerCase() === "off") return 0;
  if (!/^\d+$/.test(text)) {
    return {
      error: `FLOMO_SYNC_INTERVAL_MS 无效: ${raw}（正整数毫秒，或 0 / off 关闭）`,
    };
  }
  const ms = Number(text);
  if (!Number.isSafeInteger(ms)) {
    return { error: `FLOMO_SYNC_INTERVAL_MS 无效: ${raw}` };
  }
  return ms;
}

export function loadConfig(env: EnvLike = process.env): AppConfig {
  const credentials = parseCredentials(env);
  if ("error" in credentials) {
    process.stderr.write(`${credentials.error}\n`);
    process.exit(1);
  }
  const syncIntervalMs = parseSyncIntervalMs(env.FLOMO_SYNC_INTERVAL_MS);
  if (typeof syncIntervalMs !== "number") {
    process.stderr.write(`${syncIntervalMs.error}\n`);
    process.exit(1);
  }
  return {
    dataDir: resolveDataDir(env.FLOMO_DATA_DIR),
    credentials,
    syncIntervalMs,
  };
}
