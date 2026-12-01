import assert from "node:assert/strict";
import { test } from "node:test";
import {
  APP_ID_PLACEHOLDER,
  BASE_URL_PLACEHOLDER,
  buildAppRegistration,
} from "@/lib/app-definition/contracts";
import type { AppDefinition } from "@/lib/app-definition/types";

// Contract identity resolution: an untouched template must build inside a
// Kylon deployment (which injects the App id and base URL) without any source
// edit, while local generation outside a build still fails loudly on the
// placeholders. The CI runner sets KYLON_TEMPLATE_ALLOW_APP_ID_PLACEHOLDER=1,
// so every case pins the full environment it needs.

const ENV_KEYS = [
  "KYLON_APP_ID",
  "KYLON_APP_BASE_URL",
  "KYLON_TEMPLATE_ALLOW_APP_ID_PLACEHOLDER",
] as const;
type EnvKey = (typeof ENV_KEYS)[number];

function withEnv<T>(overrides: Partial<Record<EnvKey, string>>, fn: () => T): T {
  const saved = ENV_KEYS.map((key) => [key, process.env[key]] as const);
  for (const key of ENV_KEYS) delete process.env[key];
  for (const [key, value] of Object.entries(overrides)) process.env[key] = value;
  try {
    return fn();
  } finally {
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

function definition(app: Partial<AppDefinition["app"]> = {}): AppDefinition {
  return {
    app: {
      id: APP_ID_PLACEHOLDER,
      name: "Test",
      description: "Test",
      version: "1.0.0",
      baseUrl: BASE_URL_PLACEHOLDER,
      ...app,
    },
    dataViewer: { mode: "disabled" },
    entities: [],
  };
}

test("an untouched template takes its App id and base URL from the Kylon build environment", () => {
  const registration = withEnv(
    { KYLON_APP_ID: "app_from_env", KYLON_APP_BASE_URL: "https://app-from-env.kylon.app" },
    () => buildAppRegistration(definition()),
  );
  assert.equal(registration.manifest.app.id, "app_from_env");
  assert.equal(registration.manifest.app.base_url, "https://app-from-env.kylon.app");
});

test("injected values are trimmed and blank values count as absent", () => {
  const registration = withEnv(
    { KYLON_APP_ID: "  app_padded  ", KYLON_APP_BASE_URL: " https://padded.kylon.app " },
    () => buildAppRegistration(definition()),
  );
  assert.equal(registration.manifest.app.id, "app_padded");
  assert.equal(registration.manifest.app.base_url, "https://padded.kylon.app");

  assert.throws(
    () =>
      withEnv({ KYLON_APP_ID: "   ", KYLON_APP_BASE_URL: "https://x.kylon.app" }, () =>
        buildAppRegistration(definition()),
      ),
    /still the template placeholder.*KYLON_APP_ID/,
  );
  assert.throws(
    () =>
      withEnv({ KYLON_APP_ID: "app_x", KYLON_APP_BASE_URL: "   " }, () =>
        buildAppRegistration(definition()),
      ),
    /still the template placeholder.*KYLON_APP_BASE_URL/,
  );
});

test("placeholders fail local generation with guidance for each value", () => {
  assert.throws(() => withEnv({}, () => buildAppRegistration(definition())), /KYLON_APP_ID/);
  assert.throws(
    () => withEnv({}, () => buildAppRegistration(definition({ id: "app_local" }))),
    /KYLON_APP_BASE_URL/,
  );
});

test("the maintenance flag keeps both placeholders for template repository work", () => {
  const registration = withEnv({ KYLON_TEMPLATE_ALLOW_APP_ID_PLACEHOLDER: "1" }, () =>
    buildAppRegistration(definition()),
  );
  assert.equal(registration.manifest.app.id, APP_ID_PLACEHOLDER);
  assert.equal(registration.manifest.app.base_url, BASE_URL_PLACEHOLDER);
  assert.doesNotThrow(() => new URL(registration.manifest.app.base_url));
});

test("an explicit App id must match the injected one", () => {
  assert.throws(
    () =>
      withEnv({ KYLON_APP_ID: "app_b", KYLON_APP_BASE_URL: "https://x.kylon.app" }, () =>
        buildAppRegistration(definition({ id: "app_a" })),
      ),
    /must match the App id provided by Kylon/,
  );
  const registration = withEnv(
    { KYLON_APP_ID: "app_a", KYLON_APP_BASE_URL: "https://x.kylon.app" },
    () => buildAppRegistration(definition({ id: " app_a " })),
  );
  assert.equal(registration.manifest.app.id, "app_a", "the declared id is trimmed before comparing");
});

test("the injected base URL wins over an explicit definition value, with a build-log warning", () => {
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (message?: unknown) => {
    warnings.push(String(message));
  };
  try {
    const registration = withEnv(
      { KYLON_APP_ID: "app_a", KYLON_APP_BASE_URL: "https://current.kylon.app" },
      () => buildAppRegistration(definition({ id: "app_a", baseUrl: "https://stale.example" })),
    );
    assert.equal(registration.manifest.app.base_url, "https://current.kylon.app");
    assert.equal(warnings.length, 1);
    assert.match(warnings[0]!, /https:\/\/stale\.example.*superseded by KYLON_APP_BASE_URL/);

    warnings.length = 0;
    withEnv({ KYLON_APP_ID: "app_a", KYLON_APP_BASE_URL: "https://current.kylon.app" }, () =>
      buildAppRegistration(definition({ id: "app_a" })),
    );
    withEnv({ KYLON_APP_ID: "app_a", KYLON_APP_BASE_URL: "https://current.kylon.app" }, () =>
      buildAppRegistration(definition({ id: "app_a", baseUrl: "https://current.kylon.app" })),
    );
    assert.deepEqual(warnings, [], "the placeholder and an agreeing value do not warn");
  } finally {
    console.warn = originalWarn;
  }
});

test("explicit values still work without a build environment", () => {
  const registration = withEnv({}, () =>
    buildAppRegistration(definition({ id: "app_local", baseUrl: "https://local.example" })),
  );
  assert.equal(registration.manifest.app.id, "app_local");
  assert.equal(registration.manifest.app.base_url, "https://local.example");
});

test("invalid base URLs are rejected whichever side supplies them", () => {
  assert.throws(
    () =>
      withEnv({ KYLON_APP_ID: "app_a", KYLON_APP_BASE_URL: "not a url" }, () =>
        buildAppRegistration(definition({ id: "app_a" })),
      ),
    /KYLON_APP_BASE_URL must be a valid URL/,
  );
  assert.throws(
    () => withEnv({}, () => buildAppRegistration(definition({ id: "app_a", baseUrl: "not a URL" }))),
    /appDefinition\.app\.baseUrl must be a valid URL/,
  );
  assert.throws(
    () => withEnv({}, () => buildAppRegistration(definition({ id: "app_a", baseUrl: "" }))),
    /baseUrl is required/,
  );
});
