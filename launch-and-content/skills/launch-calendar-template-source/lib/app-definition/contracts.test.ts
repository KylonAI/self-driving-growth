import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildAppRegistration,
  buildOpenApiDocument,
  validateContractParity,
} from "@/lib/app-definition/contracts";
import type { AppDataModel, AppDefinition, AppManifest } from "@/lib/app-definition/types";

function manifest(mode: "required" | "disabled", entityIds: string[]): AppManifest {
  return {
    schema_version: "kylon.app_manifest.v1",
    app: {
      id: "app_123",
      name: "Test",
      version: "1.0.0",
      base_url: "https://example.test",
    },
    data: {
      viewer_mode: mode,
      entities: entityIds.map((id) => ({
        id,
        label: id,
        record_id_field: "id",
        title_field: "name",
        fields: [
          { id: "id", label: "ID", type: "text" },
          { id: "name", label: "Name", type: "text" },
          { id: "display_only", label: "Display only", type: "text" },
        ],
        relationships: [],
      })),
    },
  };
}

function definition(): AppDefinition {
  return {
    app: {
      id: "app_123",
      name: "Test",
      description: "Test",
      version: "1.0.0",
      baseUrl: "https://example.test",
    },
    dataViewer: { mode: "required" },
    entities: [
      {
        id: "contacts",
        label: "Contact",
        pluralLabel: "Contacts",
        description: "Contacts",
        titleField: "name",
        table: "contacts",
        fields: [{ key: "name", label: "Name", type: "text" }],
        relationships: [],
      },
    ],
  };
}

test("field descriptions survive registration and OpenAPI without changing their text", () => {
  const input = definition();
  const descriptions = ["  中文说明\nsecond line ", "", "  ", undefined];
  input.entities[0]!.fields = descriptions.map((description, index) => ({
    key: index === 0 ? "name" : `field_${index}`,
    label: `Field ${index}`,
    type: "text",
    ...(description !== undefined ? { description } : {}),
  }));
  const registration = buildAppRegistration(input);
  const fields = registration.manifest.data.entities[0]!.fields;
  assert.deepEqual(fields.slice(1).map(field => Reflect.get(field, "description")), descriptions);
  assert.equal(Object.hasOwn(fields.at(-1)!, "description"), false);
  const schemas = (buildOpenApiDocument(input) as unknown as {
    components: { schemas: Record<string, { properties: Record<string, { description?: string }> }> };
  }).components.schemas;
  assert.equal(schemas.contactsRecordData.properties.name.description, descriptions[0]);
});

test("registration rejects non-string field descriptions", () => {
  for (const description of [null, 7, {}, []]) {
    const input = definition();
    Object.assign(input.entities[0]!.fields[0]!, { description });
    assert.throws(() => buildAppRegistration(input), /description must be a string/);
  }
});

function model(entityIds: string[], fieldIds = ["id", "name"]): AppDataModel {
  return {
    schema_version: "kylon.app_data_model.v1",
    entities: entityIds.map((id) => ({
      id,
      table: id,
      fields: fieldIds.map((fieldId) => ({ id: fieldId, column: fieldId })),
    })),
  };
}

test("required mode enforces entities, model, and exact entity ids", () => {
  assert.throws(() => validateContractParity(manifest("required", []), null), /required/);
  assert.throws(
    () => validateContractParity(manifest("required", ["contacts"]), model(["companies"])),
    /entity ids/,
  );
});

test("disabled mode rejects entities or a data model", () => {
  assert.throws(
    () => validateContractParity(manifest("disabled", ["contacts"]), null),
    /disabled/,
  );
  assert.throws(() => validateContractParity(manifest("disabled", []), model([])), /disabled/);
});

test("model fields must exist in manifest while manifest-only fields are allowed", () => {
  assert.doesNotThrow(() =>
    validateContractParity(manifest("required", ["contacts"]), model(["contacts"])),
  );
  assert.throws(
    () =>
      validateContractParity(
        manifest("required", ["contacts"]),
        model(["contacts"], ["id", "unknown"]),
      ),
    /missing from manifest/,
  );
});

test("registration preserves the real App id", () => {
  assert.equal(buildAppRegistration(definition()).manifest.app.id, "app_123");
});

test("JSON fields generate an arbitrary JSON OpenAPI schema", () => {
  const jsonDefinition = definition();
  jsonDefinition.entities[0]!.fields.push({
    key: "metadata",
    label: "Metadata",
    type: "json",
  });

  const registration = buildAppRegistration(jsonDefinition);
  assert.equal(
    registration.manifest.data.entities[0]!.fields.find((field) => field.id === "metadata")?.type,
    "json",
  );

  const openapi = buildOpenApiDocument(jsonDefinition) as {
    components: {
      schemas: Record<string, { properties?: Record<string, unknown> }>;
    };
  };
  assert.deepEqual(openapi.components.schemas.contactsRecordData?.properties?.metadata, {
    oneOf: [
      { type: "object", additionalProperties: true },
      { type: "array", items: {} },
      { type: "string" },
      { type: "number" },
      { type: "boolean" },
      { type: "null" },
    ],
  });
});

test("JSON fields cannot be sortable or title fields", () => {
  const sortable = definition();
  sortable.entities[0]!.fields.push({
    key: "metadata",
    label: "Metadata",
    type: "json",
    sortable: true,
  });
  assert.throws(() => buildAppRegistration(sortable), /JSON fields cannot be sortable/);

  const title = definition();
  title.entities[0]!.fields.push({
    key: "metadata",
    label: "Metadata",
    type: "json",
  });
  title.entities[0]!.titleField = "metadata";
  assert.throws(() => buildAppRegistration(title), /titleField cannot use a JSON field/);
});

test("registration rejects upload contracts that the platform cannot accept", () => {
  const missingBaseUrl = definition();
  missingBaseUrl.app.baseUrl = "";
  assert.throws(() => buildAppRegistration(missingBaseUrl), /baseUrl is required/);

  const invalidBaseUrl = definition();
  invalidBaseUrl.app.baseUrl = "not a URL";
  assert.throws(() => buildAppRegistration(invalidBaseUrl), /baseUrl must be a valid URL/);

  const missingGet = definition();
  missingGet.entities[0]!.api = {
    list: "/api/contacts",
  } as AppDefinition["entities"][number]["api"];
  assert.throws(() => buildAppRegistration(missingGet), /api\.get is required/);

  const invalidRuntimeKind = definition();
  (invalidRuntimeKind as unknown as { runtimeKind: string }).runtimeKind = "database_app";
  assert.throws(() => buildAppRegistration(invalidRuntimeKind), /runtimeKind must be custom_app/);
});

test("database upgrades preserve business identity, read-only boundaries and column mappings", () => {
  const input = definition();
  Object.assign(input.entities[0]!, { recordIdField: "contact_id", idColumn: "contact_key", readOnly: true });
  input.entities[0]!.fields.unshift({ key: "contact_id", label: "Contact number", type: "text", column: "contact_key", required: true });
  Object.assign(input.entities[0]!.fields[1]!, { readOnly: true, sortable: false });
  const registration = buildAppRegistration(input);
  const entity = registration.manifest.data.entities[0]!;
  assert.equal(entity.record_id_field, "contact_id");
  assert.equal((entity as unknown as { read_only: boolean }).read_only, true);
  assert.deepEqual(entity.fields.map(field => field.id), ["contact_id", "name"]);
  assert.equal((entity.fields[1] as unknown as { read_only: boolean }).read_only, true);
  assert.equal(entity.fields[1]!.sortable, false);
  assert.equal(registration.data_model!.entities[0]!.id_column, "contact_key");
  assert.deepEqual(registration.data_model!.entities[0]!.fields, [
    { id: "contact_id", column: "contact_key" }, { id: "name", column: "name" },
  ]);
  const doc = buildOpenApiDocument(input) as unknown as { components: { schemas: Record<string, { properties: Record<string, unknown> }> } };
  assert.ok("contact_id" in doc.components.schemas.contactsRecordData.properties);
  assert.ok(!("id" in doc.components.schemas.contactsRecordData.properties));
});

test("explicit standard id metadata is preserved without duplicating the implicit id", () => {
  const input = definition();
  input.entities[0]!.fields.unshift({ key: "id", label: "Contact ID", type: "text", system: true, sortable: false });
  const entity = buildAppRegistration(input).manifest.data.entities[0]!;
  assert.equal(entity.fields.filter(field => field.id === "id").length, 1);
  assert.equal(entity.fields[0]!.label, "Contact ID");
  assert.equal(entity.fields[0]!.sortable, false);
});
