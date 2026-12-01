# Data App Template — Usage Guide

Read-only reference for the agent building on this template: do not edit it
for the app, ship it, or delete it. Read it once before writing code; it
replaces exploring the template source file by file.

SPA-style Next.js template for PostgreSQL-backed internal apps that need
custom pages, dashboards, forms, workflow screens, or semantic App APIs beyond
Kylon Data Viewer. Its demo entity (`opportunities`) is the pattern you clone
and rename into the real entities.

For a database-to-custom upgrade, `app template pull data-app --database-app`
prefills the App definition and data mapping, keeping `recordIdField`,
mappings, `readOnly` flags and field `description` text exactly. Treat it as
the data contract and replace the demo with its real entities. A business ID
names a declared field; omit it for the usual implicit `id`.

## Commands

```bash
pnpm install               # once after template pull; rerun after editing package.json and commit pnpm-lock.yaml
pnpm generate:contracts    # after every lib/app-definition/definition.ts change
pnpm validate:push         # required before pushing
pnpm dev                   # local dev server; rarely needed
```

- The build installs with a frozen lockfile: after changing `package.json`,
  run `pnpm install` and commit `pnpm-lock.yaml`, or the push fails with
  `ERR_PNPM_OUTDATED_LOCKFILE`.
- The pre-push hook reuses a passing validation while source, config, env,
  dependencies and generated contracts are unchanged.
- Do not run `pnpm build`/`pnpm start` locally: each push builds the preview,
  and build errors are in the deployment logs.
- Generated contracts stay uncommitted. Without `DATABASE_URL` the demo
  serves fixtures from `data/opportunities.seed.json`.

## Date And Time Boundaries

- `DateOnly` is a canonical `YYYY-MM-DD` calendar date with no time zone; `Instant` is an ISO timestamp with `Z` or an explicit offset.
- Normalize database, API, workspace, form, or file values before they enter the business model. Add source-specific decoding under `lib/time/adapters/`.
- Converting a `Date` or `Instant` to `DateOnly` requires an explicit time zone.
- Extend `lib/time/` with the installed `date-fns` dependency and native `Date`/`Intl`; do not add another date library.
- After changing date behavior or adding an adapter, run `pnpm test:time`.

## Structure

- `app/page.tsx`: dashboard home (`components/dashboard-overview.tsx`).
- `app/opportunities/page.tsx`, `app/calendar/page.tsx`: demo list page (table, filters, dialogs) and date calendar.
- `app/api/opportunities/**`: demo list/get/update/delete routes, for the UI and for agents' semantic workflows.
- `app/layout.tsx`: root layout wiring providers and the shell.
- `components/data-app-shell.tsx`: tab navigation; register new pages here.
- `components/opportunity-*.tsx`: demo-entity UI; replace along with the entity.
- `components/ui/`: reusable UI primitives (index below).
- `lib/opportunities/`: the demo entity module you clone per entity.
- `lib/app-definition/definition.ts`: App metadata, entities, fields, relationships, table mapping and API declarations; the source `pnpm generate:contracts` builds from.
- `lib/query-keys.ts`: TanStack Query key registry; extend per entity.
- `lib/url-state.ts`: App-local hrefs that keep unrelated query and fragment state.
- `db/migrations/`: numbered SQL migrations (schema and seed); rules in the build-app skill.
- `data/opportunities.seed.json`: no-database demo fixtures; drop with the demo.
- `generated/`: output of `pnpm generate:contracts`; never hand-edit.
- Platform plumbing, keep as is: `app/api/manifest`, `app/api/kylon`, `app/api/openapi.json`, `components/providers/`, `components/kylon-auto-refresh.tsx`, `components/visual-viewport-vars.tsx`, `lib/kylon/`, `lib/db.ts` (connection and query helpers only).

## URL Reachability And Presentation Routes

Every page or component an agent may present needs a stable App-local URL:
path segments for identity, query parameters for view state. The demo serves
`/opportunities/:opportunityId?view=full` and the isolated
`/present/opportunities/:opportunityId?view=full` (no App navigation, so a
16:9 capture starts on the content) from one `OpportunityDetail` component;
keep normal and presentation routes on one component.

- Change query state with `buildUrlStateHref` (keeps unrelated keys and the
  fragment, drops nullish values, rejects non-App paths); read it with
  `readUrlState` and an allowlist.
- Navigate with a Next.js `Link` or router push/replace so history and the
  Kylon bridge see the change.
- Never keep a presentable selection, row, modal, tab, filter, or fullscreen
  mode only in React state: what a reload cannot rebuild, Kylon cannot link to
  or capture.

Plan contract and handoff checks (direct open, reload, 720×405 viewport): the
build-app skill's `references/url-reachability.md`.

## Add An Entity (the core workflow)

Each entity is one module under `lib/<entity>/` plus its API routes and pages.
Clone the `opportunities` demo per entity and rename; every file has a fixed
role:

1. `lib/<entity>/types.ts` — record/data interfaces, field unions, list-control types.
2. `lib/<entity>/metadata.ts` — select options, owner/user lists, option label helpers.
3. `lib/<entity>/server.ts` — SQL list/get/update/delete, WHERE/ORDER builders, row↔record mapping, `to<Entity>Response` envelope. Keep selecting and forwarding `created_at`/`updated_at` (`createdAt`/`updatedAt` on the client): time-axis charts need them.
4. `lib/<entity>/client.ts` — TanStack Query hooks and field-value mapping.
5. `lib/<entity>/table-config.ts` — Data table column definitions.
6. `app/api/<entity>/**` — route handlers delegating to `server.ts`.
7. `app/<entity>/page.tsx` — list page; register the tab in `components/data-app-shell.tsx`.
8. `lib/app-definition/definition.ts` — declare the entity (fields, table mapping, relationships, `api.*` paths), then `pnpm generate:contracts`.
9. `db/migrations/` — the entity's `CREATE TABLE` (and intentional seed rows) as a new numbered file.

Replace the whole demo set (`lib/opportunities/`, `app/opportunities/`, `app/api/opportunities/`, `components/opportunity-*.tsx`, `data/opportunities.seed.json`, demo migrations) with the real entities and the confirmed pages and workflows.

## Definition Contracts (read before writing definition.ts)

`lib/app-definition/types.ts` is the single authoritative contract for
`definition.ts`. Read that one file before writing or editing a definition —
do not infer shapes from prose or memory. What most often fails typecheck:

- `EntityDefinition` = manifest fields (`id`, `label`, `pluralLabel`,
  `description`, `titleField`, `fields`, `relationships`) plus DB mapping
  (`table`, optional `idColumn`/`createdAtColumn`/`updatedAtColumn`, `api`).
- Every field `type` must come from the `FieldType` union; select options are
  `{ id, label, color? }` objects under `config.options`.
- `relationships` entries are `RelationshipManifest`:
  `{ type: "has_one" | "has_many" | "belongs_to" | "many_to_many", entityId, foreignKey?, label? }`
  — note camelCase `entityId`/`foreignKey`.

Minimal complete entity for reference:

```ts
{
  id: "clients",
  label: "Client",
  pluralLabel: "Clients",
  description: "Companies we sell to.",
  titleField: "name",
  table: "clients",
  fields: [
    { id: "name", label: "Name", type: "text", required: true },
    {
      id: "status",
      label: "Status",
      type: "select",
      config: {
        options: [
          { id: "active", label: "Active", color: "green" },
          { id: "churned", label: "Churned" },
        ],
      },
    },
    { id: "owner", label: "Owner", type: "user" },
  ],
  relationships: [{ type: "has_many", entityId: "deals", foreignKey: "client_id" }],
  api: {
    list: "/api/clients",
    get: "/api/clients/{client_id}",
    update: "/api/clients/{client_id}",
    delete: "/api/clients/{client_id}",
  },
}
```

Declare table columns as `[...] satisfies DataColumn<YourRecord>[]`
(`components/ui/data-types.ts`) so a mismatch fails at the declaration.

## SQL Dialect (PostgreSQL)

Migrations and query SQL are PostgreSQL; MySQL habits are the usual failure:

- No enum types: inline `ENUM(...)` fails with `type "enum" does not exist`;
  skip `CREATE TYPE ... AS ENUM` too. Use `VARCHAR`/`TEXT` with a `CHECK`: `status VARCHAR(20) NOT NULL DEFAULT 'todo' CHECK (status IN ('todo','done'))`.
- No backtick identifiers and no `AUTO_INCREMENT`. Double-quote identifiers
  only when required; numeric keys use `GENERATED ALWAYS AS IDENTITY` (the
  demo uses app-generated string ids).
- Timestamps are `TIMESTAMPTZ` with `DEFAULT now()`.
- Server query code keeps `?` placeholders (`lib/db.ts` converts them to
  `$1, $2, ...`); migration files use no placeholders.

## UI Component Index

All under `components/ui/`. Before using a component for the first time, read
the props interface at the top of its file (one targeted read) — do not guess
props and fix them after typecheck.

- `data-table/` — the table engine (interaction model below); `data-types.ts` — field value/type aliases shared by table and field components.
- `field.tsx`, `field-list.tsx`, `field-list-layout.ts` — record detail field grid; `field-value.tsx`, `field-value-popover.tsx`, `field-values/` — per-type view/edit renderers.
- `drilldown-dialog.tsx` — chart→records drilldown; `metrics.tsx` — summary metric cards; `chart.tsx` — themed Recharts wrapper.
- `calendar.tsx`, `calendar-view.tsx`, `calendar-utils.ts` — date picker and month/week event calendar.
- `combobox.tsx` — searchable relation/user picker; `overflow-list.tsx` — "+N" chip overflow; `file-preview.tsx` — image/pdf preview.
- shadcn-style overlays: `alert-dialog`, `dialog`, `sheet`, `popover`, `hover-card`, `tooltip`, `context-menu`, `dropdown-menu`.
- Forms: `button`, `input`, `input-group`, `textarea`, `select`, `checkbox`, `radio-group`, `switch`, `slider`, `toggle`, `toggle-group`, `label`, `use-responsive-input.ts`.
- Layout and display: `card`, `tabs`, `accordion`, `separator`, `scroll-area`, `skeleton`, `badge`, `avatar`, `alert`, `item`, `kbd`, `sonner` (toasts).

## Data Table Interaction Model

`DataTable` is read-only by default: cells have no click interaction and
clicking a row triggers the first title action.

- `editable` turns on click-to-edit cells (`onCellCommit`); the title cell
  still triggers the title action unless `titleEditsOnClick` is set. The demo
  is read-only; enable editing only when the app calls for it.
- `titleAction`/`titleActions`: pass exactly one action chosen with
  `useIsKylonShell()` — "Discuss in thread" in the Kylon shell, "Open in
  dialog" in a plain browser (see `app/opportunities/page.tsx`).
- Controlled `sort`/`onSortChange` and `columnFilters`/`onColumnFiltersChange`
  map to the list API's `sorts`/`filters` params so they apply to the whole
  data set (the demo maps keys through `opportunityApiFieldId`). Omit them,
  optionally with `defaultSort`/`defaultColumnFilters`, to sort and filter
  loaded rows on the client.
- Every column sorts unless it is `json` or sets `sortable: false`; do not
  write `sortable: true`. With server-side sort, extend the list API's allowed
  sort fields in the change that adds a column, or its header click fails.
- Header filters appear on `select`/`multi_select` columns with options and on
  `user`/`multi_user` columns with people (`config.users`, else workspace
  members); `filterable: false` opts out. In controlled mode send header
  filters as `in`: a `multi_user` column matches only by overlap, so `eq`
  with one person returns nothing.
- Rows are virtualized and page in through `hasMoreRows`/`onLoadMoreRows`
  (wired to `useInfiniteOpportunities`); keep both when cloning the entity.

## Automations (scheduled and record-triggered work)

`definition.ts` can declare the Automations the App owns. Publishing a commit
creates, updates, or retires them in the App's Room to match it, and a
rollback converges to what the earlier commit declared.

```ts
export const appDefinition: AppDefinition = {
  // ...app, dataViewer, entities
  automations: [
    {
      key: "nightly-sweep",
      name: "Nightly sweep",
      trigger: { kind: "cron", expr: "0 2 * * *", timezone: "Asia/Shanghai" },
      target: { kind: "prompt", message: "Close overdue invoices." },
      delivery: { publish: true },
    },
    {
      key: "on-blocked",
      name: "Escalate blocked work",
      trigger: {
        kind: "record_change",
        entity: "opportunities",
        events: ["update"],
        when: { where: { status: "blocked" } },
      },
      target: { kind: "prompt", message: "Summarize what is blocked and who owns it." },
    },
  ],
};
```

- **Omitting `automations` falls back to the App's registration document**
  (what `app register` declared), so adopting this contract without declaring
  anything keeps existing Automations. Once source declares them, removing the
  field retires them on the next publish. `automations: []` retires all.
- **`key` is the identity.** Renaming `name` keeps run history, credit budget
  and paused state; a new `key` retires the old one and creates a new, paused
  one. To move a registration-declared Automation into source, copy its exact
  key from `app automations <app_id>`.
- **New Automations start paused**; a person resumes them from the Room.
- **Cron fires at most every 10 minutes in production**; `pnpm validate:push`
  rejects an expression that certainly fires faster. 5- and 6-field (leading
  seconds) expressions and `@hourly`, `@daily`, `@weekly`, `@monthly`,
  `@yearly`/`@annually` work; `@midnight`, `@minutely`, `@reboot` do not.
- **A record trigger's `entity` must be an entity this contract ships**;
  `when` narrows which changes wake it.
- **A `code` target must import `@kylon/workflow-sdk`**, or it is refused.
- **The definition owns it.** Editing or deleting a declared Automation from
  the Room is refused; pause, resume, manual trigger and credit budget stay
  there.

## Platform Topics

Platform-wide contracts live in the `build-app` skill. Read the reference when
the app touches the topic; do not reverse-engineer them from template code:

- Workspace members and `user`/`multi_user` fields → `references/workspace-data.md`.
- Entity/field/relation registration and Data Viewer behavior → `references/data-definition-contracts.md`.
- UI conventions → `references/ui-guidelines.md`. For registered data, Data Viewer stays in the Kylon App header's More menu.
- `db/migrations` rules, the App id placeholder, registration gates and the develop→push→publish loop → the skill body.
- **Do not block iframe embedding.** Never add `X-Frame-Options: DENY` or CSP `frame-ancestors 'none'` — Kylon previews run in an iframe.

You have now seen the whole template. Start building — do not read template
source files to "understand the project" beyond the targeted reads above.
