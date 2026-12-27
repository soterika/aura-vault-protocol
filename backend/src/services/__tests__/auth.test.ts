import { beforeEach, describe, expect, it, vi } from "vitest";

const { kvStore, setStore, cacheGet, cacheSet, cacheDel, setAdd, setMembers, setDel } = vi.hoisted(() => {
  const kvStore = new Map<string, unknown>();
  const setStore = new Map<string, Set<string>>();
  return {
    kvStore,
    setStore,
    cacheGet: vi.fn(async (ns: string, key: string) => kvStore.get(`${ns}:${key}`) ?? null),
    cacheSet: vi.fn(async (ns: string, key: string, val: unknown) => {
      kvStore.set(`${ns}:${key}`, val);
    }),
    cacheDel: vi.fn(async (ns: string, key: string) => {
      kvStore.delete(`${ns}:${key}`);
    }),
    setAdd: vi.fn(async (ns: string, key: string, member: string) => {
      const k = `${ns}:${key}`;
      if (!setStore.has(k)) setStore.set(k, new Set());
      setStore.get(k)!.add(member);
    }),
    setMembers: vi.fn(async (ns: string, key: string) => Array.from(setStore.get(`${ns}:${key}`) ?? [])),
    setDel: vi.fn(async (ns: string, key: string) => {
      setStore.delete(`${ns}:${key}`);
    }),
  };
});

vi.mock("../../cache.js", () => ({
  cacheGet: (...args: unknown[]) => cacheGet(...args),
  cacheSet: (...args: unknown[]) => cacheSet(...args),
  cacheDel: (...args: unknown[]) => cacheDel(...args),
  cacheGetDel: (...args: unknown[]) => cacheGetDel(...args),
  setAdd: (...args: unknown[]) => setAdd(...args),
  setMembers: (...args: unknown[]) => setMembers(...args),
  setDel: (...args: unknown[]) => setDel(...args),
  NS: { AUTH_REFRESH: "auth:refresh", AUTH_BLACKLIST: "auth:blacklist", AUTH_SESSIONS: "auth:sessions" },
}));

import { generateTokens, refreshAccessToken, revokeAllSessions, validateAccessToken } from "../../auth.js";

describe("auth token lifecycle", () => {
  beforeEach(() => {
    kvStore.clear();
    setStore.clear();
    vi.clearAllMocks();
  });

  it("issues verifiable tokens and stores refresh state", async () => {
    const tokens = await generateTokens("wallet-1", "device-1", "paid");
    expect(tokens.expiresIn).toBe(900);
    expect(await validateAccessToken(tokens.accessToken)).toMatchObject({ sub: "wallet-1", deviceId: "device-1", tier: "paid" });
    expect(cacheSet).toHaveBeenCalledWith("auth:refresh", tokens.refreshToken, expect.objectContaining({ userId: "wallet-1" }), 2_592_000);
    expect(setAdd).toHaveBeenCalledOnce();
  });

  it("rejects revoked access tokens, refresh tokens as access tokens, and unknown refresh tokens", async () => {
    const tokens = await generateTokens("wallet-1", "device-1", "paid");
    expect(await validateAccessToken(tokens.refreshToken)).toBeNull();

    cacheGet.mockResolvedValueOnce(true);
    expect(await validateAccessToken("revoked-token")).toBeNull();
    cacheGet.mockResolvedValueOnce(null);
    expect(await refreshAccessToken("unknown-refresh-token")).toBeNull();
  });

  it("enforces revokeAllSessions against active access and refresh tokens while allowing new pairs", async () => {
    const pair1 = await generateTokens("wallet-1", "device-1", "paid");
    const pair2 = await generateTokens("wallet-1", "device-2", "paid");

    await revokeAllSessions("wallet-1");

    expect(await validateAccessToken(pair1.accessToken)).toBeNull();
    expect(await validateAccessToken(pair2.accessToken)).toBeNull();
    expect(await refreshAccessToken(pair1.refreshToken)).toBeNull();
    expect(await refreshAccessToken(pair2.refreshToken)).toBeNull();

    const pair3 = await generateTokens("wallet-1", "device-3", "paid");
    expect(await validateAccessToken(pair3.accessToken)).toMatchObject({ sub: "wallet-1", deviceId: "device-3" });
    const refreshed = await refreshAccessToken(pair3.refreshToken);
    expect(refreshed).not.toBeNull();
    expect(await validateAccessToken(refreshed!.accessToken)).toMatchObject({ sub: "wallet-1", deviceId: "device-3" });
  });
});
