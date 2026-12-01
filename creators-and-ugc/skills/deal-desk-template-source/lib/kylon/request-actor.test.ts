import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { delegatedActor, describeRequestActor, requestActor } from "./request-actor";

const request = (headers: Record<string, string>) =>
  new Request("https://app.example/api/boards/b1", { headers });

describe("requestActor", () => {
  test("a person's own request is authorized as themself", () => {
    assert.deepEqual(requestActor(request({ "x-p2-user-id": "user_1" })), {
      actorId: "user_1",
      callerId: "user_1",
      delegated: false,
    });
  });

  test("an Agent acting for a person is authorized as the person and logged as the Agent", () => {
    const actor = requestActor(
      request({ "x-p2-user-id": "agent_1", "x-p2-on-behalf-of": "user_1" }),
    );
    assert.deepEqual(actor, { actorId: "user_1", callerId: "agent_1", delegated: true });
    assert.equal(delegatedActor(request({ "x-p2-user-id": "agent_1", "x-p2-on-behalf-of": "user_1" })), "user_1");
    assert.equal(describeRequestActor(actor), "user_1 via agent_1");
  });

  test("an Agent calling as itself stays itself", () => {
    const actor = requestActor(request({ "x-p2-user-id": "agent_1" }));
    assert.deepEqual(actor, { actorId: "agent_1", callerId: "agent_1", delegated: false });
    assert.equal(describeRequestActor(actor), "agent_1");
  });

  test("anonymous stays anonymous, whatever else the request carries", () => {
    // Kylon strips an inbound on-behalf-of header, but App code must not lean
    // on that alone: a person can only be named beside a real caller.
    const cases: Record<string, string>[] = [
      {},
      { "x-p2-user-id": "anonymous" },
      { "x-p2-on-behalf-of": "user_1" },
      { "x-p2-user-id": "anonymous", "x-p2-on-behalf-of": "user_1" },
    ];
    for (const headers of cases) {
      const actor = requestActor(request(headers));
      assert.deepEqual(actor, { actorId: null, callerId: null, delegated: false }, JSON.stringify(headers));
      assert.equal(describeRequestActor(actor), "anonymous");
    }
  });

  test("a self-referential claim is not a delegation", () => {
    assert.deepEqual(
      requestActor(request({ "x-p2-user-id": "user_1", "x-p2-on-behalf-of": "user_1" })),
      { actorId: "user_1", callerId: "user_1", delegated: false },
    );
  });
});
