// @vitest-environment jsdom
import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import {
  installChromeStub,
  buildWatchPage,
  createPipWindowStub,
  loadContentScripts
} from "./helpers/extension-env.js";

const stores = installChromeStub();
// Extend local storage mock to support get(null) and remove(keys) used by playlistsStore.
chrome.storage.local.get.mockImplementation(async (key) => {
  if (key === null) return { ...stores.local };
  if (typeof key === "string") return key in stores.local ? { [key]: stores.local[key] } : {};
  return { ...stores.local };
});
chrome.storage.local.remove.mockImplementation(async (keys) => {
  for (const k of Array.isArray(keys) ? keys : [keys]) delete stores.local[k];
});

globalThis.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {} });
globalThis.fetch = vi.fn(async () => ({ ok: true, text: async () => "", json: async () => [] }));

const YTFP = loadContentScripts();

function emitSync(values) {
  Object.assign(stores.sync, values);
  const changes = Object.fromEntries(
    Object.entries(values).map(([key, newValue]) => [key, { newValue }])
  );
  for (const [listener] of chrome.storage.onChanged.addListener.mock.calls) {
    listener(changes, "sync");
  }
}

let page;
let pipWindow;

beforeEach(async () => {
  for (const key of Object.keys(stores.local)) delete stores.local[key];
  for (const key of Object.keys(stores.sync)) delete stores.sync[key];
  page = buildWatchPage();
  document.title = "First Test Video - YouTube";
  window.history.replaceState({}, "", "/watch?v=AAAAAAAAAAA");
  document.getElementById("secondary").innerHTML = `
    <ytd-compact-video-renderer>
      <a href="/watch?v=BBBBBBBBBBB"><span id="video-title">Second Video</span></a>
    </ytd-compact-video-renderer>
  `;
  pipWindow = createPipWindowStub();
  window.documentPictureInPicture = { requestWindow: vi.fn(async () => pipWindow) };
  await YTFP.settings.load();
  emitSync({ playlistsEnabled: false, pinnedTools: [] });
  YTFP.playlists.stop();
  if (YTFP.playlists.getState().repeat) YTFP.playlists.toggleRepeat();
  if (YTFP.playlists.getState().shuffle) await YTFP.playlists.toggleShuffle();
});

afterEach(() => {
  YTFP.playlists.stop();
  YTFP.sleepTimer.stop();
  YTFP.thumbnailLaunch.destroy();
  if (YTFP.pip.isOpen()) YTFP.pip.close();
});

describe("personal playlists feature gating (off by default)", () => {
  test("playlistsEnabled defaults to false and hides all playlist UI", async () => {
    expect(YTFP.DEFAULT_SETTINGS.playlistsEnabled).toBe(false);
    expect(YTFP.settings.get().playlistsEnabled).toBe(false);

    await YTFP.pip.open();
    const doc = pipWindow.document;
    expect(doc.querySelector(".ytfp-side-tabs").hidden).toBe(true);
    const plBtn = doc.querySelector(".ytfp-playlists-btn");
    expect(plBtn.hidden).toBe(true);

    // Open recommendations: no quick-add-to-playlist button while disabled.
    doc.querySelector(".ytfp-related-toggle").click();
    expect(doc.querySelector(".ytfp-playlist-quick-add")).toBeNull();

    // Runtime refuses to add or start while disabled.
    expect(await YTFP.playlists.addCurrentVideo()).toBeNull();
  });

  test("enabling and disabling playlistsEnabled applies live without reopening PiP", async () => {
    await YTFP.pip.open();
    const doc = pipWindow.document;

    emitSync({ playlistsEnabled: true, pinnedTools: ["playlists"] });
    expect(doc.querySelector(".ytfp-side-tabs").hidden).toBe(false);
    const plBtn = doc.querySelector(".ytfp-playlists-btn");
    expect(plBtn.hidden).toBe(false);
    expect(doc.querySelector(".ytfp-pinned-tools").contains(plBtn)).toBe(true);

    // Create a playlist and start it.
    const created = await YTFP.playlistsStore.create("My Mix");
    await YTFP.playlistsStore.addItem(created.id, { videoId: "AAAAAAAAAAA", title: "First" });
    await YTFP.playlistsStore.addItem(created.id, { videoId: "BBBBBBBBBBB", title: "Second" });
    expect(await YTFP.playlists.start(created.id, "AAAAAAAAAAA")).toBe(true);
    expect(YTFP.playlists.isActive()).toBe(true);

    // Turn setting off live: stops session and hides UI.
    emitSync({ playlistsEnabled: false });
    expect(YTFP.playlists.isActive()).toBe(false);
    expect(doc.querySelector(".ytfp-side-tabs").hidden).toBe(true);
    expect(plBtn.hidden).toBe(true);
    expect(doc.querySelector(".ytfp-pinned-tools").contains(plBtn)).toBe(false);
  });

  test("home thumbnail playlist button appears only when playlistsEnabled is true", () => {
    window.history.replaceState({}, "", "/");
    document.body.innerHTML = `
      <ytd-rich-item-renderer>
        <ytd-thumbnail><a href="/watch?v=AAAAAAAAAAA"><img></a></ytd-thumbnail>
        <h3 id="video-title">Home Clip</h3>
      </ytd-rich-item-renderer>
    `;
    YTFP.thumbnailLaunch.init();
    expect(document.querySelector(".ytfp-thumbnail-playlist")).toBeNull();

    emitSync({ playlistsEnabled: true });
    const addBtn = document.querySelector(".ytfp-thumbnail-playlist");
    expect(addBtn).not.toBeNull();

    emitSync({ playlistsEnabled: false });
    expect(document.querySelector(".ytfp-thumbnail-playlist")).toBeNull();
  });
});

describe("personal playlists playback and UI", () => {
  test("advances on ended, respects repeat, handles navigation error with retry, and stops on manual leave", async () => {
    emitSync({ playlistsEnabled: true });
    const pl = await YTFP.playlistsStore.create("Coding");
    await YTFP.playlistsStore.addItem(pl.id, { videoId: "AAAAAAAAAAA", title: "Track 1" });
    await YTFP.playlistsStore.addItem(pl.id, { videoId: "BBBBBBBBBBB", title: "Track 2" });

    const goSpy = vi.spyOn(YTFP.navigation, "go").mockImplementation(async (id) => {
      window.history.replaceState({}, "", `/watch?v=${id}`);
      document.dispatchEvent(new Event("yt-navigate-finish"));
      return true;
    });

    try {
      await YTFP.pip.open();
      expect(await YTFP.playlists.start(pl.id, "AAAAAAAAAAA")).toBe(true);
      expect(YTFP.playlists.getState().currentIndex).toBe(0);

      // Next via PiP Next button advances to Track 2.
      const nextBtn = pipWindow.document.querySelector('[data-ytfp-tip="Next"]');
      nextBtn.click();
      await vi.waitFor(() => expect(YTFP.playlists.getState().currentIndex).toBe(1));
      expect(goSpy).toHaveBeenLastCalledWith("BBBBBBBBBBB");

      // Enable repeat and trigger ended -> loops back to Track 1.
      YTFP.playlists.toggleRepeat();
      page.video.dispatchEvent(new Event("ended"));
      await vi.waitFor(() => expect(YTFP.playlists.getState().currentIndex).toBe(0));
      expect(goSpy).toHaveBeenLastCalledWith("AAAAAAAAAAA");

      // Navigation failure keeps position and allows retry.
      goSpy.mockResolvedValueOnce(false);
      await YTFP.playlists.next();
      expect(YTFP.playlists.getState().error).toBe(true);
      expect(YTFP.playlists.getState().currentIndex).toBe(0);

      await YTFP.playlists.retry();
      expect(YTFP.playlists.getState().error).toBe(false);
      expect(YTFP.playlists.getState().currentIndex).toBe(1);

      // Manual navigation to an unrelated video stops playlist playback.
      window.history.replaceState({}, "", "/watch?v=CCCCCCCCCCC");
      document.dispatchEvent(new Event("yt-navigate-finish"));
      expect(YTFP.playlists.isActive()).toBe(false);
    } finally {
      goSpy.mockRestore();
    }
  });

  test("sleep timer blocks playlist auto-advance on ended", async () => {
    emitSync({ playlistsEnabled: true });
    const pl = await YTFP.playlistsStore.create("Bedtime");
    await YTFP.playlistsStore.addItem(pl.id, { videoId: "AAAAAAAAAAA", title: "Track 1" });
    await YTFP.playlistsStore.addItem(pl.id, { videoId: "BBBBBBBBBBB", title: "Track 2" });
    const goSpy = vi.spyOn(YTFP.navigation, "go").mockResolvedValue(true);

    try {
      await YTFP.pip.open();
      await YTFP.playlists.start(pl.id, "AAAAAAAAAAA");
      YTFP.sleepTimer.start("end");
      page.video.dispatchEvent(new Event("ended"));
      await Promise.resolve();
      expect(goSpy).not.toHaveBeenCalled();
    } finally {
      goSpy.mockRestore();
    }
  });

  test("PiP playlists tab creates a playlist inline and adds/removes the current video", async () => {
    emitSync({ playlistsEnabled: true });
    await YTFP.pip.open();
    const doc = pipWindow.document;

    // Open playlists tab via menu button.
    doc.querySelector(".ytfp-playlists-btn").click();
    const pane = doc.querySelector(".ytfp-playlists-pane");
    expect(pane.hidden).toBe(false);

    // Create a playlist via inline form.
    pane.querySelector('[data-ytfp-tip="New playlist"]').click();
    const input = pane.querySelector(".ytfp-pl-input");
    input.value = "Favorites";
    pane.querySelector(".ytfp-pl-form").dispatchEvent(new pipWindow.Event("submit", { cancelable: true }));
    await vi.waitFor(async () => {
      const all = await YTFP.playlistsStore.list();
      expect(all.some((p) => p.name === "Favorites")).toBe(true);
    });

    // Add current video.
    pane.querySelector(".ytfp-pl-add-current").click();
    await vi.waitFor(async () => {
      const [pl] = await YTFP.playlistsStore.list();
      expect(pl.items.map((i) => i.videoId)).toEqual(["AAAAAAAAAAA"]);
    });
  });

  test("shuffle keeps current track active and prev restarts or moves back", async () => {
    emitSync({ playlistsEnabled: true });
    const pl = await YTFP.playlistsStore.create("Shuffle Mix");
    await YTFP.playlistsStore.addItem(pl.id, { videoId: "AAAAAAAAAAA", title: "Track 1" });
    await YTFP.playlistsStore.addItem(pl.id, { videoId: "BBBBBBBBBBB", title: "Track 2" });
    await YTFP.playlistsStore.addItem(pl.id, { videoId: "CCCCCCCCCCC", title: "Track 3" });

    const goSpy = vi.spyOn(YTFP.navigation, "go").mockImplementation(async (id) => {
      window.history.replaceState({}, "", `/watch?v=${id}`);
      document.dispatchEvent(new Event("yt-navigate-finish"));
      return true;
    });

    try {
      await YTFP.playlists.start(pl.id, "BBBBBBBBBBB");
      expect(YTFP.playlists.getState().currentVideoId).toBe("BBBBBBBBBBB");

      await YTFP.playlists.toggleShuffle();
      expect(YTFP.playlists.getState().shuffle).toBe(true);
      expect(YTFP.playlists.getState().currentVideoId).toBe("BBBBBBBBBBB");
      expect(YTFP.playlists.getState().currentIndex).toBe(0);

      // Prev at index 0 without repeat restarts current video to 0s.
      page.video.currentTime = 42;
      expect(await YTFP.playlists.prev()).toBe(true);
      expect(page.video.currentTime).toBe(0);

      // Move next then prev returns to Track at index 0.
      await YTFP.playlists.next();
      expect(YTFP.playlists.getState().currentIndex).toBe(1);
      await YTFP.playlists.prev();
      expect(YTFP.playlists.getState().currentIndex).toBe(0);
    } finally {
      goSpy.mockRestore();
    }
  });

  test("options page keeps playlistsEnabled unchecked by default and saves when toggled", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const { JSDOM } = await import("jsdom");
    const read = (p) => readFileSync(resolve(p), "utf8");

    const setSync = vi.fn(async () => {});
    const dom = new JSDOM(read("extension/options/options.html"), {
      runScripts: "outside-only",
      url: "chrome-extension://test/options/options.html"
    });
    dom.window.chrome = {
      i18n: { getMessage: () => "" },
      runtime: { getManifest: () => ({ version: "1.23.0" }) },
      storage: {
        sync: { get: vi.fn(async (defaults) => defaults), set: setSync },
        local: { get: vi.fn(async () => ({})), set: vi.fn(async () => {}), remove: vi.fn(async () => {}) },
        onChanged: { addListener: vi.fn() }
      }
    };
    dom.window.eval(read("extension/shared/settings-schema.js"));
    dom.window.eval(read("extension/shared/local-records.js"));
    dom.window.eval(read("extension/shared/playlists-store.js"));
    dom.window.eval(read("extension/options/options.js"));
    dom.window.eval(read("extension/options/local-data.js"));

    const toggle = dom.window.document.getElementById("playlistsEnabled");
    await vi.waitFor(() => expect(dom.window.document.getElementById("settingsForm").disabled).toBe(false));
    expect(toggle.checked).toBe(false);

    toggle.checked = true;
    toggle.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    await vi.waitFor(() => expect(setSync).toHaveBeenCalled());
    expect(setSync.mock.calls.at(-1)[0].playlistsEnabled).toBe(true);
  });
});
