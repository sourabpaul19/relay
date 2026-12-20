// Tiny expect() over node:assert, so tests run on Node's built-in runner with no native deps.
import assert from "node:assert/strict";

export function expect<T>(actual: T) {
  return {
    toBe: (expected: T) => assert.equal(actual, expected),
    toEqual: (expected: unknown) => assert.deepEqual(actual, expected),
    toContain: (part: string) => assert.ok(String(actual).includes(part), `expected "${actual}" to contain "${part}"`),
    toMatchObject: (subset: Record<string, unknown>) => {
      for (const [k, v] of Object.entries(subset)) assert.deepEqual((actual as Record<string, unknown>)[k], v, `field ${k}`);
    },
  };
}
