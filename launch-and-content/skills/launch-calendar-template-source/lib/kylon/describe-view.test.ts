import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { type KylonViewDescription, registerKylonDescribeView } from "./bridge";

type Listener = () => void;

const originalWindow = globalThis.window;

function installWindow(bridge?: Window["KylonBridge"]) {
  const listeners = new Map<string, Set<Listener>>();
  const fakeWindow = {
    KylonBridge: bridge,
    addEventListener: (type: string, listener: Listener) => {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
    },
    removeEventListener: (type: string, listener: Listener) => {
      listeners.get(type)?.delete(listener);
    },
    dispatch: (type: string) => {
      for (const listener of listeners.get(type) ?? []) listener();
    },
    listenerCount: (type: string) => listeners.get(type)?.size ?? 0,
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: fakeWindow });
  return fakeWindow;
}

function fakeBridge() {
  const handlers = new Set<() => KylonViewDescription | null | undefined>();
  const bridge = {
    onDescribeView: (handler: () => KylonViewDescription | null | undefined) => {
      handlers.add(handler);
      return () => {
        handlers.delete(handler);
      };
    },
  } as unknown as NonNullable<Window["KylonBridge"]>;
  return { bridge, handlers };
}

afterEach(() => {
  Object.defineProperty(globalThis, "window", { configurable: true, value: originalWindow });
});

describe("registerKylonDescribeView", () => {
  test("registers with a bridge that is already present and unsubscribes cleanly", () => {
    const { bridge, handlers } = fakeBridge();
    const win = installWindow(bridge);
    const describe = () => ({ title: "Board" });

    const stop = registerKylonDescribeView(describe);

    assert.equal(handlers.size, 1);
    assert.deepEqual([...handlers][0]?.(), { title: "Board" });
    stop();
    assert.equal(handlers.size, 0);
    assert.equal(win.listenerCount("kylon:bridge-ready"), 0);
  });

  test("waits for kylon:bridge-ready when the bridge loads after the App", () => {
    // The bridge script is loaded by the App document after hydration; a
    // screen that mounts first must still end up registered.
    const win = installWindow(undefined);
    const stop = registerKylonDescribeView(() => ({ title: "Late" }));
    assert.equal(win.listenerCount("kylon:bridge-ready"), 1);

    const { bridge, handlers } = fakeBridge();
    win.KylonBridge = bridge;
    win.dispatch("kylon:bridge-ready");

    assert.equal(handlers.size, 1);
    // A second ready signal must not register the same screen twice.
    win.dispatch("kylon:bridge-ready");
    assert.equal(handlers.size, 1);
    stop();
    assert.equal(handlers.size, 0);
  });

  test("is a no-op outside the Kylon shell", () => {
    const win = installWindow(undefined);
    const stop = registerKylonDescribeView(() => ({ title: "Standalone" }));
    stop();
    assert.equal(win.listenerCount("kylon:bridge-ready"), 0);
  });

  test("hands the shell exactly what the App returns, including a decline", () => {
    const { bridge, handlers } = fakeBridge();
    installWindow(bridge);
    let answer: KylonViewDescription | null = null;
    registerKylonDescribeView(() => answer);

    assert.equal([...handlers][0]?.(), null);
    answer = { selection: [{ id: "el_1", type: "text", label: "Aha" }], revision: "9" };
    assert.deepEqual([...handlers][0]?.(), answer);
  });
});
