import { expect, it } from "vitest";
import { createLimiter } from "./concurrency";

it("runs at most `max` jobs at once, in order", async () => {
  const run = createLimiter(2);
  let active = 0;
  let peak = 0;
  const order: number[] = [];
  const job = (n: number) => async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    order.push(n);
    active--;
    if (n === 2) throw new Error("boom");
    return n;
  };
  const results = await Promise.allSettled(
    [1, 2, 3, 4, 5].map((n) => run(job(n))),
  );
  expect(peak).toBe(2);
  expect(order).toEqual([1, 2, 3, 4, 5]);
  expect(results.map((r) => r.status)).toEqual([
    "fulfilled",
    "rejected",
    "fulfilled",
    "fulfilled",
    "fulfilled",
  ]);
});
