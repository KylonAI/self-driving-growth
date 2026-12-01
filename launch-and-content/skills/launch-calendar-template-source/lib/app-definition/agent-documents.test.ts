import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { attachAgentDocumentation } from "@/lib/app-definition/agent-documents";
import { buildAppRegistration } from "@/lib/app-definition/contracts";
import { appDefinition } from "@/lib/app-definition/definition";
import type { AppRegistration } from "@/lib/app-definition/types";
import { discoverPageRoutes } from "@/scripts/discover-page-routes";

function fixture(): AppRegistration {
  return {
    runtime_kind: "custom_app",
    manifest: {
      schema_version: "kylon.app_manifest.v1",
      app: { id: "app_example", name: "Example", version: "1.0.0", base_url: "https://released.example.test" },
      data: { viewer_mode: "disabled", entities: [] },
    },
    openapi: {
      openapi: "3.1.0", info: { title: "Example", version: "1.0.0", description: "Inspect records." },
      paths: { "/api/records": { get: { operationId: "listRecords", summary: "List records", description: "Continue with the documented cursor to retrieve all pages.", responses: { "200": { description: "Records" } } } } },
    },
  };
}

test("existing business definition generates docs without new author fields", () => {
  const before = structuredClone(appDefinition);
  const registration = buildAppRegistration(appDefinition, [{ path: "/records/{id}", parameters: ["id"] }]);
  assert.deepEqual(appDefinition, before);
  assert.ok(registration.agent_docs?.startsWith(`# ${appDefinition.app.name}\n`));
  assert.match(registration.agent_docs!, /\/records\/\{id\}/);
  assert.ok(!registration.agent_docs?.includes("agent-usage.md"));
  assert.ok(!registration.agent_docs?.includes("agent-routes.md"));
  assert.equal(registration.manifest.docs?.llms_url, "/llms.txt");
});

test("API, descriptions and routes change the same deterministic revision", () => {
  const input = fixture();
  const first = attachAgentDocumentation(input, [{ path: "/records", parameters: [] }]);
  const same = attachAgentDocumentation(fixture(), [{ path: "/records", parameters: [] }]);
  assert.deepEqual(first, same);
  assert.equal(first.manifest.docs?.revision, first.openapi?.["x-kylon-docs-revision"]);
  assert.deepEqual(first.openapi?.servers, [{ url: "/" }]);
  assert.match(first.agent_docs!, /Continue with the documented cursor/);
  assert.ok(!first.agent_docs?.includes(input.manifest.app.base_url));
  const changed = fixture();
  (changed.openapi!.paths as Record<string, unknown>)["/api/new"] = { post: { summary: "New operation" } };
  const next = attachAgentDocumentation(changed, [{ path: "/new", parameters: [] }]);
  assert.notEqual(first.manifest.docs?.revision, next.manifest.docs?.revision);
  assert.match(next.agent_docs!, /POST `\/api\/new`/);
  assert.match(next.agent_docs!, /\[\/new\]\(\/new\)/);
  assert.ok(!next.agent_docs?.includes("[/records]"));
  assert.equal(input.manifest.docs, undefined);
});

test("authored ids survive; derived ids do not collide after path sanitization", () => {
  const input = fixture();
  const paths = input.openapi!.paths as Record<string, unknown>;
  paths["/api/a-b"] = { get: {} };
  paths["/api/a_b"] = { get: {} };
  const result = attachAgentDocumentation(input);
  const generated = result.openapi!.paths as Record<string, { get: { operationId: string } }>;
  assert.equal(generated["/api/records"].get.operationId, "listRecords");
  assert.notEqual(generated["/api/a-b"].get.operationId, generated["/api/a_b"].get.operationId);
  paths["/api/duplicate"] = { post: { operationId: "listRecords" } };
  assert.throws(() => attachAgentDocumentation(input), /Duplicate OpenAPI operationId/);
});

test("broken local references fail but valid references through arrays work", () => {
  const input = fixture();
  input.openapi!.components = { schemas: { Response: { oneOf: [{ type: "string" }] }, Alias: { $ref: "#/components/schemas/Response/oneOf/0" } } };
  assert.doesNotThrow(() => attachAgentDocumentation(input));
  input.openapi!.components = { schemas: { Missing: { $ref: "#/components/schemas/Absent" } } };
  assert.throws(() => attachAgentDocumentation(input), /Unresolved OpenAPI reference/);
});

test("existing definitions preserve ordinary $ref properties in example and schema data", () => {
  const definition = structuredClone(appDefinition);
  const payload = { $ref: "#/business/records/123", nested: [{ $ref: "#/business/records/456" }] };
  const schema = {
    type: "object", additionalProperties: true,
    properties: { $ref: { type: "string" } },
    example: payload, examples: [payload], default: payload, enum: [payload], const: payload,
    "x-business-data": payload,
  };
  const content = {
    "application/json": { schema, example: payload },
    "application/vnd.reference+json": { schema, examples: { record: { value: payload } } },
  };
  const operation = {
    operationId: "inspectReference",
    parameters: [
      { name: "record", in: "query", schema, example: payload },
      { name: "records", in: "query", schema, examples: { record: { value: payload } } },
    ],
    requestBody: { content },
    responses: { "200": {
      description: "Reference record",
      headers: {
        "X-Record": { schema, example: payload },
        "X-Records": { schema, examples: { record: { value: payload } } },
      },
      content,
      links: { record: { operationId: "inspectReference", parameters: { record: payload }, requestBody: payload } },
    } },
    "x-business-data": payload,
  };
  definition.openapi = {
    ...definition.openapi,
    paths: { ...definition.openapi?.paths, "/api/reference-compatibility": { get: operation } },
    schemas: { ...definition.openapi?.schemas, ReferenceData: schema },
  };
  const before = structuredClone(definition);
  const registration = buildAppRegistration(definition);
  assert.deepEqual(definition, before);
  const paths = registration.openapi!.paths as Record<string, { get: typeof operation }>;
  assert.deepEqual(paths["/api/reference-compatibility"].get, operation);
  const components = registration.openapi!.components as { schemas: Record<string, unknown> };
  assert.deepEqual(components.schemas.ReferenceData, schema);
});

test("example values are data while examples map entries still validate references", () => {
  const input = fixture();
  input.openapi!.components = {
    examples: { Record: { value: { $ref: "#/business/records/123" } } },
  };
  input.openapi!.paths = {
    "/api/reference": { get: { responses: { "200": {
      description: "Record", content: { "application/json": {
        examples: { record: { $ref: "#/components/examples/Record" } },
      } },
    } } } },
  };
  assert.doesNotThrow(() => attachAgentDocumentation(input));
  (input.openapi!.components as { examples: Record<string, unknown> }).examples.Record = { $ref: "#/components/examples/Absent" };
  assert.throws(() => attachAgentDocumentation(input), /Unresolved OpenAPI reference/);
});

test("schema-valued keywords validate references even when property names look like data keywords", () => {
  const schemaLocations = [
    { properties: { example: { $ref: "#/missing" } } },
    { properties: { enum: { $ref: "#/missing" } } },
    { $defs: { default: { $ref: "#/missing" } } },
    { patternProperties: { examples: { $ref: "#/missing" } } },
    { dependentSchemas: { record: { $ref: "#/missing" } } },
    { allOf: [{ $ref: "#/missing" }] },
    { prefixItems: [{ $ref: "#/missing" }] },
    { items: { $ref: "#/missing" } },
    { additionalProperties: { $ref: "#/missing" } },
    { if: { $ref: "#/missing" } },
  ];
  for (const schema of schemaLocations) {
    const input = fixture();
    input.openapi!.components = { schemas: { Record: schema } };
    assert.throws(() => attachAgentDocumentation(input), /Unresolved OpenAPI reference/, JSON.stringify(schema));
  }
});

test("OpenAPI reference slots remain checked without traversing arbitrary extension data", () => {
  const missing = { $ref: "#/missing" };
  const documents = [
    { paths: { "/api/reference": missing } },
    { paths: { "/api/reference": { parameters: [missing] } } },
    { paths: { "/api/reference": { post: { requestBody: missing } } } },
    { paths: { "/api/reference": { get: { responses: { "200": missing } } } } },
    { paths: { "/api/reference": { get: { callbacks: { record: { "{$request.body#/url}": missing } } } } } },
    { webhooks: { record: missing } },
    ...["schemas", "responses", "parameters", "headers", "requestBodies", "examples", "links", "callbacks", "securitySchemes", "pathItems"]
      .map((name) => ({ components: { [name]: { Record: missing } } })),
    { components: { responses: { Record: { headers: { Record: missing } } } } },
    { components: { responses: { Record: { links: { Record: missing } } } } },
    { components: { parameters: { Record: { examples: { Record: missing } } } } },
    { components: { headers: { Record: { examples: { Record: missing } } } } },
    { components: { requestBodies: { Record: { content: { "application/json": { examples: { Record: missing } } } } } } },
    { components: { requestBodies: { Record: { content: { "multipart/form-data": { encoding: { record: { headers: { Record: missing } } } } } } } } },
  ];
  for (const document of documents) {
    const input = fixture();
    Object.assign(input.openapi!, document);
    assert.throws(() => attachAgentDocumentation(input), /Unresolved OpenAPI reference/, JSON.stringify(document));
  }
  const input = fixture();
  input.openapi!["x-business-data"] = { schema: missing, examples: { record: missing } };
  input.openapi!.paths = { "x-business-data": { get: { responses: { "200": missing } } } };
  assert.doesNotThrow(() => attachAgentDocumentation(input));
});

test("routes come from current source, including groups and catchalls", async () => {
  const root = await mkdtemp(join(tmpdir(), "kylon-doc-routes-"));
  try {
    for (const path of ["app/page.tsx", "app/(group)/records/[id]/page.tsx", "app/docs/[...slug]/page.mdx", "app/help/[[...topic]]/page.tsx", "app/@modal/hidden/page.tsx", "app/(.)record/page.tsx", "app/_private/secret/page.tsx", "app/api/list/route.ts", ".next/old/page.tsx", "src/app/ignored/page.tsx"]) {
      const file = join(root, path);
      await mkdir(join(file, ".."), { recursive: true });
      await writeFile(file, "export default function Page() { return null; }");
    }
    assert.deepEqual(await discoverPageRoutes(root), [
      { path: "/", parameters: [] },
      { path: "/docs/{slug...}", parameters: ["slug"] },
      { path: "/help/{topic...?}", parameters: ["topic"] },
      { path: "/records/{id}", parameters: ["id"] },
    ]);
    await rm(join(root, "app/(group)/records"), { recursive: true });
    assert.ok(!(await discoverPageRoutes(root)).some((route) => route.path.includes("records")));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("HTTP document handlers expose matching revisions and private cache policy", async () => {
  // A fresh checkout has no generated files. Exercise generation before loading
  // the production handlers rather than relying on a previous validation run.
  execFileSync(process.execPath, ["--import", "tsx", "scripts/generate-contracts.ts"], {
    env: { ...process.env, KYLON_TEMPLATE_ALLOW_APP_ID_PLACEHOLDER: "1" },
    stdio: "pipe",
  });
  const { GET: getLlms } = await import("@/app/llms.txt/route");
  const { GET: getOpenapi } = await import("@/app/api/openapi.json/route");
  const llms = getLlms();
  const openapi = getOpenapi();
  const revision = llms.headers.get("x-app-docs-revision");
  assert.match(revision!, /^[a-f0-9]{64}$/);
  assert.equal(revision, openapi.headers.get("x-app-docs-revision"));
  assert.match(llms.headers.get("content-type")!, /text\/plain; charset=utf-8/);
  assert.equal(llms.headers.get("cache-control"), "private, no-cache");
  assert.match(llms.headers.get("vary")!, /Authorization, Cookie/);
  assert.match(await llms.text(), new RegExp(revision!));
  assert.equal((await openapi.json())["x-kylon-docs-revision"], revision);
});
