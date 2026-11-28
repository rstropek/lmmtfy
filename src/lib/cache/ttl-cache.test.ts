import { describe, expect, it, vi } from "vitest";
import { TtlCache } from "./ttl-cache";

describe("TtlCache", () => {
  it("shares a load until the entry expires", async () => {
    let now = 0;
    const cache = new TtlCache<number>(100, 10, () => now);
    const load = vi.fn(async () => now);
    expect(await cache.get("a", load)).toBe(0);
    now = 99;
    expect(await cache.get("a", load)).toBe(0);
    expect(load).toHaveBeenCalledTimes(1);
    now = 100;
    expect(await cache.get("a", load)).toBe(100);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("does not keep failed loads", async () => {
    const cache = new TtlCache<number>(100);
    await expect(
      cache.get("a", () => Promise.reject(new Error("x"))),
    ).rejects.toThrow("x");
    expect(cache.has("a")).toBe(false);
    expect(await cache.get("a", async () => 1)).toBe(1);
  });

  it("deletes by predicate and caps its size", async () => {
    const cache = new TtlCache<number>(100, 2);
    await cache.get("u1\na", async () => 1);
    await cache.get("u2\nb", async () => 2);
    cache.deleteWhere((k) => k.startsWith("u1\n"));
    expect(cache.has("u1\na")).toBe(false);
    expect(cache.has("u2\nb")).toBe(true);
    await cache.get("c", async () => 3);
    await cache.get("d", async () => 4);
    expect(cache.has("u2\nb")).toBe(false);
    expect(cache.has("d")).toBe(true);
  });
});
