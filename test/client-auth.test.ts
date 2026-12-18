import { afterEach, describe, expect, it, vi } from 'vitest';
import { FlomoAuthError } from '../src/errors.js';
import { decodeJwtExp, FlomoClient } from '../src/flomo/client.js';
import type { Store } from '../src/flomo/store.js';
import { emptyMemoCache, type MemoCache, type TokenRecord } from '../src/flomo/types.js';

class TokenMemoryStore implements Store {
  readonly syncScope = 'auth-test';
  token: TokenRecord | null;
  memos: MemoCache = emptyMemoCache();
  cleared = 0;

  constructor(initial: TokenRecord | null = null) {
    this.token = initial;
  }

  async loadToken(): Promise<TokenRecord | null> {
    return this.token ? structuredClone(this.token) : null;
  }
  async saveToken(record: TokenRecord): Promise<void> {
    this.token = structuredClone(record);
  }
  async clearToken(): Promise<void> {
    this.cleared += 1;
    this.token = null;
  }
  async loadMemos(): Promise<MemoCache> {
    return structuredClone(this.memos);
  }
  async saveMemos(cache: MemoCache): Promise<void> {
    this.memos = structuredClone(cache);
  }
  async tryBeginSync(): Promise<boolean> {
    return true;
  }
  async endSync(): Promise<void> {}
}

function makeJwt(exp: number): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'at+jwt' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify({ sub: '1', exp })).toString('base64url');
  return `${header}.${payload}.sig`;
}

describe('decodeJwtExp', () => {
  it('解析 JWT 的 exp 字段，非 JWT 返回 null', () => {
    expect(decodeJwtExp(makeJwt(1800000000))).toBe(1800000000);
    expect(decodeJwtExp('opaque|token')).toBeNull();
  });
});

describe('FlomoClient refresh_token 续期', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('access_token 即将过期时主动走 /api/v2/auth/refresh 并保存新双 token', async () => {
    const expiredJwt = makeJwt(Math.floor(Date.now() / 1000) - 60);
    const freshJwt = makeJwt(Math.floor(Date.now() / 1000) + 1800);
    const store = new TokenMemoryStore({
      access_token: expiredJwt,
      refresh_token: 'rt-old',
      user: { id: '42', name: 'tester', email: null },
      saved_at: '2026-12-18T00:00:00.000Z',
    });

    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      calls.push(url);
      if (url.includes('/api/v2/auth/refresh')) {
        return new Response(JSON.stringify({
          code: 0,
          data: {
            auth: {
              access_token: freshJwt,
              refresh_token: 'rt-rotated',
              access_expires_at: Math.floor(Date.now() / 1000) + 1800,
              refresh_expires_at: Math.floor(Date.now() / 1000) + 86400 * 30,
            },
          },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({ code: 0, data: { ok: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }));

    const client = new FlomoClient(store, {
      accessToken: null,
      refreshToken: 'rt-old',
      account: null,
      password: null,
    });
    const data = await client.apiCall('GET', 'https://flomoapp.com/api/v1/user/me');
    expect(data).toEqual({ ok: true });
    expect(calls[0]).toBe('https://flomoapp.com/api/v2/auth/refresh');
    expect(calls[1]).toContain('https://flomoapp.com/api/v1/user/me');
    expect(store.token?.access_token).toBe(freshJwt);
    expect(store.token?.refresh_token).toBe('rt-rotated');
    expect(store.token?.user.id).toBe('42');
  });

  it('业务接口返回 code=-10 时自动用 refresh_token 刷新并重试', async () => {
    const validLookJwt = makeJwt(Math.floor(Date.now() / 1000) + 900);
    const rotatedJwt = makeJwt(Math.floor(Date.now() / 1000) + 1800);
    const store = new TokenMemoryStore({
      access_token: validLookJwt,
      refresh_token: 'rt-1',
      user: { id: null, name: null, email: null },
      saved_at: '2026-12-18T00:00:00.000Z',
    });

    let apiAttempt = 0;
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input);
      if (url.includes('/api/v2/auth/refresh')) {
        return new Response(JSON.stringify({
          code: 0,
          data: { auth: { access_token: rotatedJwt, refresh_token: 'rt-2' } },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      apiAttempt += 1;
      if (apiAttempt === 1) {
        return new Response(JSON.stringify({ code: -10, message: 'token invalid' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ code: 0, data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }));

    const client = new FlomoClient(store, {
      accessToken: null,
      refreshToken: 'rt-1',
      account: null,
      password: null,
    });
    const out = await client.apiCall('GET', 'https://flomoapp.com/api/v1/memo/updated/');
    expect(out).toEqual([]);
    expect(apiAttempt).toBe(2);
    expect(store.token?.refresh_token).toBe('rt-2');
  });

  it('refresh_token 失效时清理旧 token 并抛出 FlomoAuthError', async () => {
    const store = new TokenMemoryStore({
      access_token: makeJwt(Math.floor(Date.now() / 1000) - 60),
      refresh_token: 'rt-dead',
      user: { id: null, name: null, email: null },
      saved_at: '2026-12-18T00:00:00.000Z',
    });

    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      code: -10,
      message: 'refresh token expired',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })));

    const client = new FlomoClient(store, {
      accessToken: null,
      refreshToken: 'rt-dead',
      account: null,
      password: null,
    });
    await expect(client.apiCall('GET', 'https://flomoapp.com/api/v1/user/me')).rejects.toBeInstanceOf(FlomoAuthError);
    expect(store.cleared).toBe(1);
  });
});
