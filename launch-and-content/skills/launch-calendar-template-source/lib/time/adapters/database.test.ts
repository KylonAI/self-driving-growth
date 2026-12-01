import assert from "node:assert/strict";
import test from "node:test";
import { decodeDatabaseDateOnly, decodeDatabaseInstant } from "./database";

test("normalizes database values before they enter a data-app record", () => {
  assert.deepEqual(decodeDatabaseDateOnly(new Date("2026-08-05T00:30:00Z"), "America/Los_Angeles"), {
    ok: true,
    value: "2026-08-04",
  });
  assert.deepEqual(decodeDatabaseDateOnly("2026-08-05", "UTC"), {
    ok: true,
    value: "2026-08-05",
  });
  assert.deepEqual(decodeDatabaseInstant(new Date("2026-08-05T00:30:00Z")), {
    ok: true,
    value: "2026-08-05T00:30:00.000Z",
  });
});
