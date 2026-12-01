import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { requireWorkspaceMember, workspaceMembersResponse } from "./app-auth";
import { middleware } from "../../middleware";

const originalFetch = globalThis.fetch;
const keys = ["KYLON_API_BASE", "P2_API_BASE", "KYLON_WORKSPACE_ID", "WORKSPACE_ID", "KYLON_API_TOKEN", "PURECLAW_API_TOKEN"] as const;
let saved: Array<string | undefined>;
let calls: Array<{ url: string; init?: RequestInit }>;
const request = (headers: Record<string, string> = {}, path = "/api/openapi.json", method = "GET") =>
  new Request(`https://app.example${path}`, { method, headers });
const human = { userId: "human", userName: "Human", userEmail: "member@example.test", memberType: "human", role: "member" };
const agent = { userId: "agent", userName: "Agent", memberType: "agent", role: "member" };
beforeEach(() => {
  saved = keys.map(key => process.env[key]);
  keys.forEach(key => delete process.env[key]);
  process.env.KYLON_API_BASE = "https://platform.example/api/";
  process.env.KYLON_WORKSPACE_ID = "workspace";
  process.env.PURECLAW_API_TOKEN = "server-runtime-key";
  calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return Response.json({ members: [human, agent] });
  };
});
afterEach(() => { globalThis.fetch = originalFetch; keys.forEach((key, i) => {
  if (saved[i] === undefined) delete process.env[key]; else process.env[key] = saved[i];
}); });

test("missing and anonymous platform identities cannot use runtime credentials", async () => {
  const identities: Array<Record<string, string>> = [{}, { "x-p2-user-id": "anonymous" }, { "x-p2-user-id": "" },
    { cookie: "p2-app-app=raw-cookie", authorization: "Bearer raw-key", "x-kylon-caller-token": "raw-proof", "x-p2-on-behalf-of": "human" }];
  for (const headers of identities) {
    assert.equal((await requireWorkspaceMember(request(headers)))?.status, 401);
    const response = await workspaceMembersResponse(request(headers));
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { members: [] });
  }
  assert.equal(calls.length, 0);
});
test("platform-authenticated Human Cookie and Agent API-key members both succeed", async () => {
  for (const [id, credential] of [["human", { cookie: "p2-app-app=human-cookie" }], ["agent", { authorization: "Bearer agent-key" }]] as const) {
    const req = request({ ...credential, "x-p2-user-id": id });
    assert.equal(await requireWorkspaceMember(req), null);
    const response = await workspaceMembersResponse(req);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).members[0].email, human.userEmail);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
  for (const call of calls) {
    assert.equal(call.url, "https://platform.example/api/workspaces/workspace/members");
    assert.deepEqual(Object.fromEntries(new Headers(call.init?.headers)), { accept: "application/json", "x-api-key": "server-runtime-key" });
    assert.equal(call.init?.cache, "no-store");
    assert.equal(call.init?.redirect, "error");
    assert.ok(call.init?.signal);
  }
});
test("outsiders and removed members are denied even with a valid platform identity", async () => {
  for (const id of ["outsider", "removed-human", "removed-agent"]) {
    const req = request({ "x-p2-user-id": id, "x-p2-on-behalf-of": "human" });
    const response = await workspaceMembersResponse(req);
    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { members: [] });
    assert.equal((await requireWorkspaceMember(req))?.status, 403);
  }
});
test("membership is checked before private Agent profiles are removed", async () => {
  globalThis.fetch = async () => Response.json({ members: [human, { ...agent, role: "private" }] });
  const response = await workspaceMembersResponse(request({ "x-p2-user-id": "agent" }));
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).members.map((member: { userId: string }) => member.userId), ["human"]);
});
test("backend refusal, malformed directories and outages expose no members", async () => {
  for (const status of [401, 403, 429, 500]) {
    globalThis.fetch = async () => new Response(null, { status });
    const response = await workspaceMembersResponse(request({ "x-p2-user-id": "human" }));
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { members: [] });
  }
  for (const body of [{}, { members: null }, { members: "human" }]) {
    globalThis.fetch = async () => Response.json(body);
    assert.equal((await workspaceMembersResponse(request({ "x-p2-user-id": "human" }))).status, 503);
  }
  globalThis.fetch = async () => { throw new Error("timeout"); };
  assert.equal((await requireWorkspaceMember(request({ "x-p2-user-id": "human" })))?.status, 503);
});
test("missing configuration fails closed and legacy environment aliases remain supported", async () => {
  delete process.env.KYLON_WORKSPACE_ID;
  assert.equal((await requireWorkspaceMember(request({ "x-p2-user-id": "human" })))?.status, 503);
  assert.equal(calls.length, 0);
  process.env.WORKSPACE_ID = "workspace";
  delete process.env.KYLON_API_BASE;
  process.env.P2_API_BASE = "https://platform.example/api/";
  assert.equal(await requireWorkspaceMember(request({ "x-p2-user-id": "human" })), null);
});
test("documents require an authenticated App caller; business APIs keep App visibility", async () => {
  assert.equal((await middleware(request()))?.status, 401);
  assert.equal((await middleware(request({}, "/llms.txt")))?.status, 401);
  assert.equal((await middleware(request({}, "/api/openapi.json/")))?.status, 401);
  assert.equal((await middleware(request({}, "/api/%6fpenapi.json")))?.status, 401);
  assert.equal(await middleware(request({ "x-p2-user-id": "human" })), undefined);
  assert.equal(await middleware(request({ "x-p2-user-id": "agent" })), undefined);
  assert.equal(await middleware(request({}, "/api/tasks", "POST")), undefined);
  assert.equal(await middleware(request({}, "/api/opportunities")), undefined);
  assert.equal(await middleware(request({}, "/")), undefined);
  assert.equal(await middleware(request({}, "/api/client-errors", "POST")), undefined);
  assert.equal(calls.length, 0);
});
