import assert from "node:assert/strict";
import { test } from "node:test";
import type { DataColumn, DataRow } from "@/components/ui/data-types";
import {
  columnFilterOptionIds,
  isColumnFilterable,
  isColumnSortable,
  rowMatchesColumnFilters,
} from "@/components/ui/data-table/data-table-utils";
import type { WorkspaceMemberProfileMap } from "@/lib/kylon/workspace-member-profiles";

function column(overrides: Partial<DataColumn> & Pick<DataColumn, "type">): DataColumn {
  return { key: "field", label: "Field", ...overrides };
}

// Every ordinary field type sorts without the column config saying anything.
// This is the whole point of the default: an agent that writes a plain column
// gets a sortable header, and forgetting a flag can no longer silently ship a
// table nobody can order.
const ORDERABLE_TYPES: DataColumn["type"][] = [
  "text",
  "number",
  "currency",
  "percent",
  "select",
  "multi_select",
  "date",
  "user",
  "multi_user",
  "checkbox",
  "url",
  "email",
  "attachment",
  "relation",
];

test("every orderable field type is sortable without an explicit flag", () => {
  for (const type of ORDERABLE_TYPES) {
    assert.equal(isColumnSortable(column({ type })), true, `${type} should default to sortable`);
  }
});

test("json is never sortable, even when the column asks for it", () => {
  // contracts.ts throws "JSON fields cannot be sortable" on the definition
  // side. If the table disagreed, a column could render a sort menu whose
  // equivalent manifest field fails `pnpm generate:contracts`.
  assert.equal(isColumnSortable(column({ type: "json" })), false);
  assert.equal(isColumnSortable(column({ type: "json", sortable: true })), false);
});

test("sortable: false opts a column out; sortable: true is a no-op on orderable types", () => {
  assert.equal(isColumnSortable(column({ type: "text", sortable: false })), false);
  assert.equal(isColumnSortable(column({ type: "text", sortable: true })), true);
  // Explicitly undefined must read as "not specified", not as "off" — the demo
  // configs spread optional flags conditionally, so undefined reaches here.
  assert.equal(isColumnSortable(column({ type: "text", sortable: undefined })), true);
});

test("sortability is independent of filterability", () => {
  // A column opting out of the filter menu keeps its sort entry and vice
  // versa; the header shows a combined menu, so conflating them would silently
  // drop one control when the other is disabled.
  const filterOptedOut = column({
    type: "select",
    filterable: false,
    config: { options: [{ id: "a", label: "A" }] },
  });
  assert.equal(isColumnFilterable(filterOptedOut), false);
  assert.equal(isColumnSortable(filterOptedOut), true);

  const sortOptedOut = column({
    type: "select",
    sortable: false,
    config: { options: [{ id: "a", label: "A" }] },
  });
  assert.equal(isColumnSortable(sortOptedOut), false);
  assert.equal(isColumnFilterable(sortOptedOut), true);
});

test("user columns filter like select columns, offering configured users first", () => {
  const configured = column({
    type: "multi_user",
    config: { user_source: "app", users: [{ id: "u1", name: "Ada" }, { id: "u2", name: "Lin" }] },
  });
  assert.equal(isColumnFilterable(configured), true);
  assert.deepEqual(columnFilterOptionIds(configured), ["u1", "u2"]);
  assert.equal(isColumnFilterable({ ...configured, filterable: false }), false);
});

test("a user column without configured users offers the workspace members", () => {
  const members: WorkspaceMemberProfileMap = new Map([["m1", { userId: "m1", name: "Mei" }]]);
  const workspaceColumn = column({ type: "user" });
  assert.equal(isColumnFilterable(workspaceColumn), false, "nothing to offer before members load");
  assert.equal(isColumnFilterable(workspaceColumn, members), true);
  assert.deepEqual(columnFilterOptionIds(workspaceColumn, members), ["m1"]);
});

test("client-side user filters match single and multi user values by id", () => {
  const owner = column({ key: "owner", type: "multi_user", config: { users: [{ id: "u1", name: "Ada" }] } });
  const lead = column({ key: "lead", type: "user", config: { users: [{ id: "u1", name: "Ada" }] } });
  const row = (values: Record<string, unknown>) => ({ id: "r", values }) as DataRow;
  assert.equal(rowMatchesColumnFilters(row({ owner: ["u2", "u1"] }), [{ column: "owner", values: ["u1"] }], [owner]), true);
  assert.equal(rowMatchesColumnFilters(row({ owner: ["u2"] }), [{ column: "owner", values: ["u1"] }], [owner]), false);
  assert.equal(rowMatchesColumnFilters(row({ lead: { id: "u1", name: "Ada" } }), [{ column: "lead", values: ["u1"] }], [lead]), true);
});
