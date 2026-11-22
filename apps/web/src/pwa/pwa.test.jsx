import { act, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerServiceWorker, resetPwaState } from "./pwa";
import { UpdatePrompt } from "./UpdatePrompt";

function fakeSw({ controller = {}, waiting = null } = {}) {
  const listeners = {};
  const reg = {
    waiting,
    installing: null,
    listeners: {},
    addEventListener: (n, cb) => (reg.listeners[n] = cb),
  };
  const sw = {
    controller,
    register: vi.fn(async () => reg),
    addEventListener: (n, cb) => (listeners[n] = cb),
    listeners,
  };
  Object.defineProperty(navigator, "serviceWorker", {
    value: sw,
    configurable: true,
  });
  return { sw, reg };
}

afterEach(() => {
  resetPwaState();
  delete navigator.serviceWorker;
});

describe("service worker registration", () => {
  it("does nothing outside production", async () => {
    const { sw } = fakeSw();
    expect(await registerServiceWorker({ enabled: false })).toBeNull();
    expect(sw.register).not.toHaveBeenCalled();
  });

  it("registers /sw.js, and a failed registration never breaks the app", async () => {
    const { sw } = fakeSw();
    await registerServiceWorker({ enabled: true });
    expect(sw.register).toHaveBeenCalledWith("/sw.js");
    sw.register.mockRejectedValueOnce(new Error("blocked"));
    expect(await registerServiceWorker({ enabled: true })).toBeNull();
  });

  it("an update that finishes downloading shows the Update prompt; Update tells the worker to take over", async () => {
    const { reg } = fakeSw({ controller: {} });
    render(<UpdatePrompt />);
    expect(screen.queryByText(/new version/i)).toBeNull();
    await registerServiceWorker({ enabled: true });
    const next = {
      state: "installing",
      postMessage: vi.fn(),
      addEventListener: (_n, cb) => (next.cb = cb),
    };
    reg.installing = next;
    act(() => reg.listeners.updatefound());
    next.state = "installed";
    act(() => next.cb());
    expect(
      await screen.findByText(/new version of the app is ready/i),
    ).toBeInTheDocument();
    const reload = vi.fn();
    Object.defineProperty(window, "location", {
      value: { ...window.location, reload },
      configurable: true,
    });
    fireEvent.click(screen.getByRole("button", { name: "Update" }));
    expect(next.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    navigator.serviceWorker.listeners.controllerchange();
    expect(reload).toHaveBeenCalled();
  });

  it("the very first install (no controller yet) does not ask to update", async () => {
    const { reg } = fakeSw({ controller: null });
    render(<UpdatePrompt />);
    await registerServiceWorker({ enabled: true });
    const next = {
      state: "installing",
      addEventListener: (_n, cb) => (next.cb = cb),
    };
    reg.installing = next;
    reg.listeners.updatefound();
    next.state = "installed";
    next.cb();
    expect(screen.queryByText(/new version/i)).toBeNull();
  });

  it("Later hides the prompt", async () => {
    const { reg } = fakeSw({ controller: {} });
    render(<UpdatePrompt />);
    await registerServiceWorker({ enabled: true });
    const next = {
      state: "installing",
      addEventListener: (_n, cb) => (next.cb = cb),
    };
    reg.installing = next;
    act(() => reg.listeners.updatefound());
    next.state = "installed";
    act(() => next.cb());
    fireEvent.click(await screen.findByRole("button", { name: "Later" }));
    expect(screen.queryByText(/new version/i)).toBeNull();
  });
});

describe("sw.js behaviour", () => {
  let handlers;
  let caches;
  let store;
  const run = () => {
    handlers = {};
    store = new Map();
    const cacheApi = {
      open: async () => ({
        match: async (k) =>
          store.get(typeof k === "string" ? k : new URL(k.url).pathname),
        put: async (k, v) => store.set(new URL(k.url).pathname, v),
        addAll: async () => {},
      }),
      match: async (k) => store.get(k),
      keys: async () => [],
      delete: async () => true,
    };
    caches = cacheApi;
    const self = {
      location: { origin: "https://app.test" },
      addEventListener: (n, cb) => (handlers[n] = cb),
      clients: { claim: vi.fn() },
      skipWaiting: vi.fn(),
    };
    new Function(
      "self",
      "caches",
      "fetch",
      "Response",
      "URL",
      readFileSync("public/sw.js", "utf8"),
    )(self, caches, (...a) => globalThis.fetch(...a), Response, URL);
    return self;
  };
  const ask = (url, init = {}) => {
    const respondWith = vi.fn();
    handlers.fetch({
      request: { url, method: "GET", mode: "cors", ...init },
      respondWith,
    });
    return respondWith;
  };
  beforeEach(() => {
    globalThis.fetch = vi.fn(async () => new Response("net", { status: 200 }));
  });

  it("never touches the API, other origins, or anything but GET", () => {
    run();
    expect(ask("https://app.test/api/receipts")).not.toHaveBeenCalled();
    expect(ask("https://api.other.com/api/x")).not.toHaveBeenCalled();
    expect(
      ask("https://app.test/x", { method: "POST" }),
    ).not.toHaveBeenCalled();
  });

  it("page opens go to the network, and show the offline page when the network is down", async () => {
    run();
    store.set("/offline.html", new Response("OFFLINE"));
    globalThis.fetch = vi.fn(async () => {
      throw new TypeError("down");
    });
    const respond = ask("https://app.test/collect-fee", { mode: "navigate" });
    const res = await respond.mock.calls[0][0];
    expect(await res.text()).toBe("OFFLINE");
  });

  it("hashed /assets files are served from cache once fetched", async () => {
    run();
    const first = await ask("https://app.test/assets/a-1.js").mock.calls[0][0];
    expect(await first.text()).toBe("net");
    globalThis.fetch = vi.fn(async () => {
      throw new Error("must not hit network");
    });
    const second = await ask("https://app.test/assets/a-1.js").mock.calls[0][0];
    expect(await second.text()).toBe("net");
  });

  it("a new version waits until the page sends SKIP_WAITING", () => {
    const self = run();
    expect(self.skipWaiting).not.toHaveBeenCalled(); // install did not skip it
    handlers.message({ data: { type: "SKIP_WAITING" } });
    expect(self.skipWaiting).toHaveBeenCalled();
  });
});

describe("manifest", () => {
  it("is installable: name, standalone, start_url, 192/512 and maskable icons that exist", () => {
    const m = JSON.parse(readFileSync("public/manifest.webmanifest", "utf8"));
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/");
    const sizes = m.icons.map((i) => `${i.sizes}:${i.purpose}`);
    expect(sizes).toEqual(
      expect.arrayContaining([
        "192x192:any",
        "512x512:any",
        "512x512:maskable",
      ]),
    );
    for (const i of m.icons)
      expect(() => readFileSync("public" + i.src)).not.toThrow();
    expect(readFileSync("index.html", "utf8")).toContain('rel="manifest"');
  });
});
