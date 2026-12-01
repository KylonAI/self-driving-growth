import assert from "node:assert/strict";
import { test } from "node:test";
import { buildAppRegistration } from "@/lib/app-definition/contracts";
import type { AppAutomationDeclaration, AppDefinition } from "@/lib/app-definition/types";

/**
 * Automations declared in the contract layer.
 *
 * The platform reads a present `automations` key as this version's complete
 * statement of what the App owns, and an absent one as silence — falling back
 * to the App's registration document. Everything here turns on that
 * distinction: get it wrong in the generator and upgrading an App to this
 * contract layer retires Automations it declared through `app register` long
 * before the layer could express them.
 *
 * The rest mirrors the platform's own validation, so a declaration that passes
 * `pnpm validate:push` is one the contract upload accepts. Where the two could
 * differ, this side under-rejects: a false failure here blocks a legitimate
 * push, while a miss only defers the same rejection to the platform.
 */

function definition(automations?: AppAutomationDeclaration[]): AppDefinition {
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
    ...(automations !== undefined ? { automations } : {}),
  };
}

function cron(overrides: Partial<AppAutomationDeclaration> = {}): AppAutomationDeclaration {
  return {
    key: "nightly-sweep",
    name: "Nightly sweep",
    trigger: { kind: "cron", expr: "0 2 * * *" },
    target: { kind: "prompt", message: "Summarize yesterday." },
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Silence vs statement — the compatibility rule the whole rollout rests on
// ---------------------------------------------------------------------------

test("an App that does not mention automations emits no key at all", () => {
  const registration = buildAppRegistration(definition());
  assert.equal(
    "automations" in registration,
    false,
    "an absent field must stay absent through the generator, or upgrading this contract layer would tell the platform the App owns none and retire what app register declared",
  );
  assert.equal(JSON.stringify(registration).includes("automations"), false);
});

test("an App that declares none says so explicitly", () => {
  const registration = buildAppRegistration(definition([]));
  assert.equal("automations" in registration, true);
  assert.deepEqual(registration.automations, []);
});

test("a declared Automation reaches the uploaded contract unchanged", () => {
  const declared = cron({ description: "Runs overnight", delivery: { publish: true } });
  const registration = buildAppRegistration(definition([declared]));
  assert.deepEqual(registration.automations, [declared]);
});

test("the emitted contract survives the JSON round trip the upload performs", () => {
  const registration = buildAppRegistration(definition([cron()]));
  const roundTripped = JSON.parse(JSON.stringify(registration)) as typeof registration;
  assert.deepEqual(roundTripped.automations, registration.automations);
});

// ---------------------------------------------------------------------------
// Key shape
// ---------------------------------------------------------------------------

test("keys must be lowercase, hyphenated and 3-64 characters", () => {
  for (const key of ["", "ab", "Nightly", "nightly_sweep", "-leading", "trailing-", "a".repeat(65)]) {
    assert.throws(
      () => buildAppRegistration(definition([cron({ key })])),
      /automation key .* is invalid/,
      `expected "${key}" to be rejected`,
    );
  }
  for (const key of ["abc", "nightly-sweep", "a1-b2-c3", "a".repeat(64)]) {
    assert.doesNotThrow(
      () => buildAppRegistration(definition([cron({ key })])),
      `expected "${key}" to be accepted`,
    );
  }
});

test("a duplicate key is refused, since key is the identity the platform reconciles on", () => {
  assert.throws(
    () => buildAppRegistration(definition([cron(), cron({ name: "Second" })])),
    /declared more than once/,
  );
});

test("name is required and bounded; description is optional and bounded", () => {
  assert.throws(() => buildAppRegistration(definition([cron({ name: "" })])), /\.name is required/);
  assert.throws(
    () => buildAppRegistration(definition([cron({ name: "n".repeat(121) })])),
    /\.name exceeds 120/,
  );
  assert.throws(
    () => buildAppRegistration(definition([cron({ description: "d".repeat(501) })])),
    /\.description exceeds 500/,
  );
  assert.doesNotThrow(() => buildAppRegistration(definition([cron({ description: null })])));
});

test("at most 25 Automations", () => {
  const many = Array.from({ length: 26 }, (_, index) => cron({ key: `sweep-${index}` }));
  assert.throws(() => buildAppRegistration(definition(many)), /at most 25/);
});

// ---------------------------------------------------------------------------
// Cron minimums — caught at author time rather than as post-deploy drift
// ---------------------------------------------------------------------------

test("a cron below the platform minimum interval is refused", () => {
  for (const expr of [
    "* * * * *",
    "*/5 * * * *",
    "*/9 * * * *",
    "0,5 * * * *",
    "0-30 * * * *",
    // Minutes 0 and 9 in the same hour: nine minutes apart whatever the hour,
    // day and month fields say.
    "0,9 * * * *",
    // Six fields: two firing seconds are at most a minute apart.
    "*/30 * * * * *",
    // The gap across the hour boundary counts: :55 then :00 five minutes later.
    "0,55 * * * *",
    "5,59 * * * *",
    // Six fields, wrapping: seconds fixed, minutes :00 and :58.
    "0 0,58 * * * *",
  ]) {
    assert.throws(
      () => buildAppRegistration(definition([cron({ trigger: { kind: "cron", expr } })])),
      /fires more often than every 10 minutes/,
      `expected "${expr}" to be rejected`,
    );
  }
});

test("a cron at or above the minimum is accepted", () => {
  for (const expr of [
    "0 2 * * *",
    "*/10 * * * *",
    "*/15 * * * *",
    "0,30 * * * *",
    "0 * * * *",
    "30 3 * * 1",
    "0 0 2 * * *",
    "0 */2 * * *",
    // Two runs 55 minutes apart inside ONE hour of the day: the next run is 23
    // hours later, so the hour-boundary gap is not a gap at all here.
    "0,55 3 * * *",
    "0,50 3 * * *",
  ]) {
    assert.doesNotThrow(
      () => buildAppRegistration(definition([cron({ trigger: { kind: "cron", expr } })])),
      `expected "${expr}" to be accepted`,
    );
  }
});

test("cron syntax this reader does not model is left for the platform to judge", () => {
  // `L`/`W`/`#` are croner features. Guessing at them here could reject an
  // expression the platform accepts, which is worse than checking nothing.
  assert.doesNotThrow(() =>
    buildAppRegistration(definition([cron({ trigger: { kind: "cron", expr: "0 2 L * *" } })])),
  );
});

test("the alias forms the platform accepts are not field-counted", () => {
  // Every one of these is slower than the minimum and valid to the platform's
  // parser. Counting fields read them as one-field expressions and rejected
  // them, so a legitimate declaration could not pass validate:push.
  for (const expr of ["@yearly", "@annually", "@monthly", "@weekly", "@daily", "@hourly"]) {
    assert.doesNotThrow(
      () => buildAppRegistration(definition([cron({ trigger: { kind: "cron", expr } })])),
      `expected "${expr}" to be accepted`,
    );
  }
  // `@midnight`, `@minutely`, `@secondly` and `@reboot` are NOT accepted by the
  // platform's parser. They pass here and fail there: an under-rejection, which
  // costs a later error message rather than a blocked valid schedule.
  for (const expr of ["@midnight", "@minutely", "@reboot"]) {
    assert.doesNotThrow(
      () => buildAppRegistration(definition([cron({ trigger: { kind: "cron", expr } })])),
      `expected "${expr}" to be left to the platform`,
    );
  }
});

test("a space-separated cron must have 5 fields, or 6 with leading seconds", () => {
  // The platform rejects each of these too, so catching them early is free.
  for (const expr of ["0 2 * *", "0 2 * * * * *"]) {
    assert.throws(
      () => buildAppRegistration(definition([cron({ trigger: { kind: "cron", expr } })])),
      /must have 5 fields/,
    );
  }
  assert.throws(
    () => buildAppRegistration(definition([cron({ trigger: { kind: "cron", expr: "" } })])),
    /trigger\.expr is required/,
  );
});

test("a POSIX-inverted timezone is refused, because its sign means the opposite", () => {
  assert.throws(
    () =>
      buildAppRegistration(
        definition([
          cron({ trigger: { kind: "cron", expr: "0 2 * * *", timezone: "Etc/GMT+8" } }),
        ]),
      ),
    /POSIX-inverted/,
  );
  assert.doesNotThrow(() =>
    buildAppRegistration(
      definition([
        cron({ trigger: { kind: "cron", expr: "0 2 * * *", timezone: "Asia/Shanghai" } }),
      ]),
    ),
  );
});

// ---------------------------------------------------------------------------
// Record triggers — validated against the manifest shipped beside them
// ---------------------------------------------------------------------------

test("a record trigger must name an entity this contract ships", () => {
  assert.throws(
    () =>
      buildAppRegistration(
        definition([
          cron({
            trigger: { kind: "record_change", entity: "ghosts", events: ["insert"] },
          }),
        ]),
      ),
    /is not an entity in this App's manifest/,
  );
  assert.doesNotThrow(() =>
    buildAppRegistration(
      definition([
        cron({
          trigger: { kind: "record_change", entity: "contacts", events: ["insert", "update"] },
        }),
      ]),
    ),
  );
});

test("record trigger events must be a non-empty subset of insert/update/delete", () => {
  assert.throws(
    () =>
      buildAppRegistration(
        definition([cron({ trigger: { kind: "record_change", entity: "contacts", events: [] } })]),
      ),
    /must be a non-empty array/,
  );
  assert.throws(
    () =>
      buildAppRegistration(
        definition([
          cron({
            trigger: {
              kind: "record_change",
              entity: "contacts",
              events: ["upsert"] as unknown as ["insert"],
            },
          }),
        ]),
      ),
    /expected insert, update or delete/,
  );
});

test("a `when` predicate matches the platform's shape exactly", () => {
  const withWhen = (when: unknown) =>
    definition([
      cron({
        trigger: {
          kind: "record_change",
          entity: "contacts",
          events: ["update"],
          when: when as AppAutomationDeclaration["trigger"] extends { when?: infer W } ? W : never,
        },
      }),
    ]);

  // `where` is the only supported key. `changed` reads plausibly and the
  // platform rejects it, so accepting it here would let a normal App pass
  // validate:push and have its contract upload refused.
  assert.throws(
    () => buildAppRegistration(withWhen({ where: { status: "blocked" }, changed: ["status"] })),
    /unsupported key\(s\) "changed"/,
  );
  assert.throws(() => buildAppRegistration(withWhen({})), /requires "where"/);
  assert.throws(() => buildAppRegistration(withWhen({ where: {} })), /at least one field/);
  assert.throws(() => buildAppRegistration(withWhen({ where: [] })), /where must be an object/);
  assert.throws(
    () => buildAppRegistration(withWhen({ where: { status: [] } })),
    /must not be an empty array/,
  );
  assert.throws(
    () => buildAppRegistration(withWhen({ where: { owner: { id: 1 } } })),
    /accepts only string, number, boolean, null, or an array/,
  );
  assert.throws(
    () => buildAppRegistration(withWhen({ where: { status: [{ id: 1 }] } })),
    /accepts only string, number, boolean or null values/,
  );
  assert.throws(
    () => buildAppRegistration(withWhen({ where: { score: Number.NaN } })),
    /accepts only string, number, boolean, null/,
  );
  assert.throws(
    () =>
      buildAppRegistration(
        withWhen({
          where: Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`f${i}`, "x"])),
        }),
      ),
    /at most 24 fields/,
  );
  assert.throws(
    () =>
      buildAppRegistration(
        withWhen({ where: { status: Array.from({ length: 51 }, (_, i) => `s${i}`) } }),
      ),
    /at most 50 values/,
  );

  // Everything the platform accepts stays accepted: scalars of every kind and
  // membership arrays.
  assert.doesNotThrow(() =>
    buildAppRegistration(
      withWhen({
        where: {
          status: "blocked",
          priority: ["high", "urgent"],
          score: 3,
          archived: false,
          owner: null,
        },
      }),
    ),
  );
});

test("an unknown trigger kind names what is supported", () => {
  assert.throws(
    () =>
      buildAppRegistration(
        definition([cron({ trigger: { kind: "webhook" } as unknown as AppAutomationDeclaration["trigger"] })]),
      ),
    /trigger\.kind must be "cron" or "record_change"/,
  );
});

// ---------------------------------------------------------------------------
// Targets
// ---------------------------------------------------------------------------

test("a code target must import the workflow SDK", () => {
  assert.throws(
    () =>
      buildAppRegistration(
        definition([cron({ target: { kind: "code", source: "console.log('hi');" } })]),
      ),
    /must import @kylon\/workflow-sdk/,
  );
  assert.doesNotThrow(() =>
    buildAppRegistration(
      definition([
        cron({
          target: {
            kind: "code",
            source: 'import { sendMessage } from "@kylon/workflow-sdk";\nawait sendMessage("done");',
          },
        }),
      ]),
    ),
  );
});

test("the SDK import is detected the way the platform detects it", () => {
  const codeTarget = (source: string) =>
    definition([cron({ target: { kind: "code", source } })]);

  // Mentioning the package is not importing it. The platform reads this as a
  // prompt and then refuses the declaration, so accepting it here would move a
  // certain failure to a published App's drift report.
  for (const source of [
    'console.log("@kylon/workflow-sdk");',
    '// import { sendMessage } from "@kylon/workflow-sdk";',
    'const doc = `see @kylon/workflow-sdk`;',
    'import { x } from "@kylon/workflow-sdk/extra";',
  ]) {
    assert.throws(
      () => buildAppRegistration(codeTarget(source)),
      /must import @kylon\/workflow-sdk/,
      `expected "${source}" to be rejected`,
    );
  }

  // Every specifier position the platform accepts, and both accepted aliases.
  // (`export ... from "<sdk>"` is a specifier position too, but a program whose
  // only statement is a re-export does no work at top level, which the platform
  // refuses on a separate check this validator does not mirror — so it is not
  // asserted here either way.)
  for (const source of [
    'import { sendMessage } from "@kylon/workflow-sdk";\nawait sendMessage("x");',
    'import "@kylon/workflow-sdk";\nconsole.log(1);',
    'const sdk = await import("@kylon/workflow-sdk");\nconsole.log(sdk);',
    'const sdk = require("@kylon/workflow-sdk");\nconsole.log(sdk);',
    'import sdk = require("@kylon/workflow-sdk");\nconsole.log(sdk);',
    // The compatibility alias the platform still accepts; rejecting it here
    // would be exactly the over-rejection this validator promises not to do.
    'import { sendMessage } from "@p2/workflow-sdk";\nawait sendMessage("x");',
  ]) {
    assert.doesNotThrow(
      () => buildAppRegistration(codeTarget(source)),
      `expected "${source}" to be accepted`,
    );
  }
});

test("a prompt target needs a message, and an unknown kind is refused", () => {
  assert.throws(
    () => buildAppRegistration(definition([cron({ target: { kind: "prompt", message: "" } })])),
    /target\.message is required/,
  );
  assert.throws(
    () =>
      buildAppRegistration(
        definition([
          cron({ target: { kind: "sql" } as unknown as AppAutomationDeclaration["target"] }),
        ]),
      ),
    /target\.kind must be "prompt" or "code"/,
  );
});

test("delivery.publish must be a boolean when present", () => {
  assert.throws(
    () =>
      buildAppRegistration(
        definition([
          cron({ delivery: { publish: "yes" as unknown as boolean } }),
        ]),
      ),
    /delivery\.publish must be a boolean/,
  );
});

// ---------------------------------------------------------------------------
// No regression in the rest of the contract
// ---------------------------------------------------------------------------

test("declaring Automations does not disturb the manifest, data model or openapi", () => {
  const without = buildAppRegistration(definition());
  const with_ = buildAppRegistration(definition([cron()]));
  assert.deepEqual(with_.manifest, without.manifest);
  assert.deepEqual(with_.data_model, without.data_model);
  assert.deepEqual(with_.openapi, without.openapi);
  assert.equal(with_.runtime_kind, without.runtime_kind);
});

test("a bad declaration fails the build rather than shipping a partial contract", () => {
  // `validate:push` runs this; the author sees the key named, in their own
  // terminal, instead of discovering drift on a published App.
  assert.throws(
    () => buildAppRegistration(definition([cron({ key: "Nightly Sweep" })])),
    /automation key "Nightly Sweep" is invalid/,
  );
});
