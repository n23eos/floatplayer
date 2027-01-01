// @vitest-environment jsdom
import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { JSDOM } from "jsdom";
import {
  installChromeStub,
  buildWatchPage,
  createPipWindowStub,
  loadContentScripts
} from "./helpers/extension-env.js";

const read = (p) => readFileSync(resolve(p), "utf8");

describe("hardening and polish regressions", () => {
  let stores;
  let YTFP;
  let page;
  let pipWindow;

  beforeEach(async () => {
    stores = installChromeStub();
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
    YTFP = loadContentScripts();
    page = buildWatchPage();
    Object.defineProperties(page.video, {
      duration: { configurable: true, value: 120, writable: true },
      currentTime: { configurable: true, value: 20, writable: true },
      paused: { configurable: true, value: false, writable: true },
      playbackRate: { configurable: true, value: 1, writable: true },
      volume: { configurable: true, value: 0.8, writable: true },
      muted: { configurable: true, value: false, writable: true }
    });
    page.video.play = vi.fn(async () => { page.video.paused = false; });
    page.video.pause = vi.fn(() => { page.video.paused = true; });
    window.history.replaceState({}, "", "/watch?v=AAAAAAAAAAA");
    pipWindow = createPipWindowStub();
    window.documentPictureInPicture = { requestWindow: vi.fn(async () => pipWindow) };
    await YTFP.settings.load();
  });

  afterEach(() => {
    YTFP.settings.get().pagePanel = false;
    YTFP.pagePanel.ensurePanel();
    YTFP.playlists.stop();
    YTFP.sleepTimer.stop();
    if (YTFP.pip.isOpen()) YTFP.pip.close();
    vi.restoreAllMocks();
  });

  test("options.js saves and handles external sync updates without disabling the form", async () => {
    const syncState = { ...YTFP.DEFAULT_SETTINGS };
    const listeners = [];
    const dom = new JSDOM(read("extension/options/options.html"), {
      runScripts: "outside-only",
      url: "chrome-extension://test/options/options.html"
    });
    dom.window.chrome = {
      i18n: { getMessage: () => "", getUILanguage: () => "ru" },
      runtime: { getManifest: () => ({ version: "1.23.1" }) },
      storage: {
        sync: {
          get: vi.fn(async (defaults) => ({ ...defaults, ...syncState })),
          set: vi.fn(async (values) => {
            Object.assign(syncState, values);
            const changes = Object.fromEntries(
              Object.entries(values).map(([k, newValue]) => [k, { newValue }])
            );
            for (const fn of listeners) fn(changes, "sync");
          })
        },
        onChanged: { addListener: (fn) => listeners.push(fn) }
      }
    };
    dom.window.eval(read("extension/shared/settings-schema.js"));
    dom.window.eval(read("extension/options/options.js"));

    const doc = dom.window.document;
    const form = doc.getElementById("settingsForm");
    const loadState = doc.getElementById("loadState");
    const toggle = doc.getElementById("autoFit");
    await vi.waitFor(() => expect(form.disabled).toBe(false));
    expect(doc.documentElement.lang).toBe("ru");

    toggle.focus();
    toggle.checked = true;
    toggle.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    expect(form.disabled).toBe(false);
    expect(loadState.hidden).toBe(true);
    await vi.waitFor(() => expect(syncState.autoFit).toBe(true));
    expect(form.disabled).toBe(false);
    expect(loadState.hidden).toBe(true);

    // External update from popup applies quietly without disabling the form.
    syncState.compactMode = false;
    for (const fn of listeners) fn({ compactMode: { newValue: false } }, "sync");
    expect(form.disabled).toBe(false);
    await vi.waitFor(() => expect(doc.getElementById("compactMode").checked).toBe(false));
  });

  test("popup.js shows popupStateClosing when closing an open PiP window", async () => {
    const dom = new JSDOM(read("extension/popup/popup.html"), {
      runScripts: "outside-only",
      url: "chrome-extension://test/popup/popup.html"
    });
    let resolveToggle;
    dom.window.chrome = {
      i18n: {
        getMessage: (k) => k === "popupStateClosing" ? "Возвращаю видео…" : "",
        getUILanguage: () => "ru"
      },
      runtime: {
        sendMessage: vi.fn(async () => ({
          id: 7,
          url: "https://www.youtube.com/watch?v=AAAAAAAAAAA",
          playerState: { playerPage: true, pipOpen: true, title: "Demo Video" }
        })),
        openOptionsPage: vi.fn()
      },
      tabs: { sendMessage: vi.fn(() => new Promise((r) => { resolveToggle = r; })) },
      commands: { getAll: vi.fn(async () => []) },
      storage: { sync: { get: vi.fn(async (d) => d), set: vi.fn(async () => {}) } }
    };
    dom.window.close = vi.fn();
    dom.window.eval(read("extension/shared/settings-schema.js"));
    dom.window.eval(read("extension/popup/popup.js"));

    const primary = dom.window.document.getElementById("primary");
    await vi.waitFor(() => expect(primary.disabled).toBe(false));
    expect(dom.window.document.getElementById("videoTitle").hidden).toBe(false);
    primary.click();
    expect(dom.window.document.getElementById("stateText").textContent).toBe("Возвращаю видео…");
    resolveToggle({ ok: true });
    await vi.waitFor(() => expect(dom.window.close).toHaveBeenCalled());
  });

  test("hotkeys ignore modifier combos, keep working after button focus, and skip 0-9 on live", async () => {
    await YTFP.pip.open();
    const doc = pipWindow.document;
    const muteBtn = doc.querySelector(".ytfp-mute-btn");
    muteBtn.focus();

    // Alt+K must NOT be handled by single-key playback hotkeys.
    doc.dispatchEvent(new pipWindow.KeyboardEvent("keydown", { key: "k", code: "KeyK", altKey: true, bubbles: true, cancelable: true }));
    expect(page.video.pause).not.toHaveBeenCalled();

    // Plain 'k' still works while a panel button has focus.
    doc.dispatchEvent(new pipWindow.KeyboardEvent("keydown", { key: "k", code: "KeyK", bubbles: true, cancelable: true }));
    expect(page.video.pause).toHaveBeenCalledTimes(1);

    // Plain 'm' mutes while button has focus.
    doc.dispatchEvent(new pipWindow.KeyboardEvent("keydown", { key: "m", code: "KeyM", bubbles: true, cancelable: true }));
    expect(page.video.muted).toBe(true);

    // Digits 0-9 are ignored on live streams.
    const live = document.createElement("div");
    live.className = "ytp-live";
    const badge = document.createElement("button");
    badge.className = "ytp-live-badge";
    live.appendChild(badge);
    page.player.appendChild(live);
    page.video.currentTime = 45;
    doc.dispatchEvent(new pipWindow.KeyboardEvent("keydown", { key: "5", code: "Digit5", bubbles: true, cancelable: true }));
    expect(page.video.currentTime).toBe(45);
  });

  test("chapters list mounts on body, closes on video click without pausing, and caches empty /watch results", async () => {
    const html = `<html><head><script>var ytInitialData = ${JSON.stringify({
      currentVideoEndpoint: { watchEndpoint: { videoId: "AAAAAAAAAAA" } },
      playerOverlays: {
        playerOverlayRenderer: {
          decoratedPlayerBarRenderer: {
            decoratedPlayerBarRenderer: {
              playerBar: {
                multiMarkersPlayerBarRenderer: {
                  markersMap: [{
                    key: "DESCRIPTION_CHAPTERS",
                    value: {
                      chapters: [
                        { chapterRenderer: { title: { simpleText: "Start" }, timeRangeStartMillis: 0 } },
                        { chapterRenderer: { title: { simpleText: "Middle" }, timeRangeStartMillis: 60000 } }
                      ]
                    }
                  }]
                }
              }
            }
          }
        }
      }
    })};</script></head><body></body></html>`;
    document.head.innerHTML = html.slice(html.indexOf("<script>"), html.indexOf("</head>"));

    await YTFP.pip.open();
    const doc = pipWindow.document;
    const list = doc.body.querySelector(".ytfp-chapters-list");
    expect(list.parentElement).toBe(doc.body);

    const toggle = doc.querySelector(".ytfp-chapters-toggle");
    toggle.click();
    expect(list.hidden).toBe(false);

    // Pointerdown + click on video closes chapters list without pausing playback.
    page.player.dispatchEvent(new pipWindow.MouseEvent("pointerdown", { bubbles: true, cancelable: true }));
    page.player.dispatchEvent(new pipWindow.MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(list.hidden).toBe(true);
    expect(page.video.pause).not.toHaveBeenCalled();

    // Negative chapter lookup caches empty result so fetch is not repeated for the same chapterless video.
    YTFP.pip.close();
    document.head.innerHTML = "";
    window.history.replaceState({}, "", "/watch?v=ZZZZZZZZZZZ");
    const fetchSpy = vi.fn(async () => ({ ok: true, text: async () => "<html></html>" }));
    globalThis.fetch = fetchSpy;
    const progress = YTFP.pipProgress.build(document, { getVideo: () => page.video });
    await vi.waitFor(() => expect(fetchSpy).toHaveBeenCalledTimes(1));
    const progress2 = YTFP.pipProgress.build(document, { getVideo: () => page.video });
    await Promise.resolve();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    progress.cleanup();
    progress2.cleanup();
  });

  test("night mode applies on page panel mount and page panel stays visible while typing in input", async () => {
    Object.assign(YTFP.settings.get(), { nightMode: "warm", pagePanel: true, playlistsEnabled: true });
    YTFP.pagePanel.ensurePanel();
    expect(document.body.classList.contains("ytfp-night--warm")).toBe(true);
    const moon = document.querySelector(".ytfp-night-button");
    expect(moon.dataset.night).toBe("warm");
    expect(moon.getAttribute("aria-pressed")).toBe("true");

    const panel = document.querySelector(".ytfp-page-panel");
    panel.classList.add("ytfp-page-panel--visible");
    const input = panel.querySelector(".ytfp-page-pl-form input");
    panel.querySelector(".ytfp-more").open = true;
    panel.querySelector(".ytfp-page-playlists").open = true;
    input.focus();
    page.player.dispatchEvent(new Event("pointerleave"));
    expect(panel.classList.contains("ytfp-page-panel--visible")).toBe(true);
  });

  test("SPA Shorts->Watch reactions skip hidden Shorts and Shorts PiP mounts Like/Dislike buttons", async () => {
    // Hidden Shorts container + visible Watch metadata button.
    const hiddenShorts = document.createElement("ytd-shorts");
    hiddenShorts.setAttribute("hidden", "");
    hiddenShorts.innerHTML = `<reel-action-bar-view-model><like-button-view-model><button aria-pressed="false">1</button></like-button-view-model></reel-action-bar-view-model>`;
    const watchMeta = document.createElement("ytd-watch-metadata");
    const watchLike = document.createElement("button");
    watchLike.setAttribute("aria-pressed", "true");
    watchLike.setAttribute("aria-label", "123 likes");
    watchMeta.innerHTML = `<like-button-view-model></like-button-view-model>`;
    watchMeta.querySelector("like-button-view-model").appendChild(watchLike);
    document.body.append(hiddenShorts, watchMeta);

    await YTFP.pip.open();
    const pipLike = pipWindow.document.querySelector(".ytfp-reaction--like");
    expect(pipLike.getAttribute("aria-pressed")).toBe("true");
    YTFP.pip.close();

    // Now test Shorts PiP mounts reaction buttons in .ytfp-row--shorts-tools.
    hiddenShorts.removeAttribute("hidden");
    const reel = document.createElement("ytd-reel-video-renderer");
    reel.setAttribute("is-active", "");
    reel.appendChild(hiddenShorts.firstElementChild);
    hiddenShorts.replaceChildren(reel);
    window.history.replaceState({}, "", "/shorts/AAAAAAAAAAA");
    page.player.id = "shorts-player";

    const shortsPip = createPipWindowStub();
    window.documentPictureInPicture.requestWindow.mockResolvedValueOnce(shortsPip);
    await YTFP.pip.open();
    const shortsTools = shortsPip.document.querySelector(".ytfp-row--shorts-tools");
    expect(shortsTools.querySelector(".ytfp-reaction--like")).not.toBeNull();
  });

  test("concurrent playlistsStore writes preserve all items and 1-item playlist repeat seeks to 0", async () => {
    await Promise.all([
      YTFP.playlistsStore.addItem(null, { videoId: "AAAAAAAAAAA", title: "A" }, "Mix"),
      YTFP.playlistsStore.addItem(null, { videoId: "BBBBBBBBBBB", title: "B" }, "Mix"),
      YTFP.playlistsStore.addItem(null, { videoId: "CCCCCCCCCCC", title: "C" }, "Mix")
    ]);
    const list = await YTFP.playlistsStore.list();
    expect(list).toHaveLength(1);
    expect(list[0].items.map((i) => i.videoId)).toEqual(["AAAAAAAAAAA", "BBBBBBBBBBB", "CCCCCCCCCCC"]);

    // 1-item repeat seeks to 0 and plays without waiting on navigation.go().
    YTFP.settings.get().playlistsEnabled = true;
    const single = await YTFP.playlistsStore.create("Single");
    await YTFP.playlistsStore.addItem(single.id, { videoId: "AAAAAAAAAAA", title: "Only" });
    const goSpy = vi.spyOn(YTFP.navigation, "go");
    await YTFP.playlists.start(single.id, "AAAAAAAAAAA");
    YTFP.playlists.toggleRepeat();
    page.video.currentTime = 95;
    expect(await YTFP.playlists.next()).toBe(true);
    expect(goSpy).not.toHaveBeenCalled();
    expect(page.video.currentTime).toBe(0);
    expect(page.video.play).toHaveBeenCalled();
  });

  test("pipChat unloads live chat with about:blank and pipComments allows retry after error", async () => {
    const live = document.createElement("div");
    live.className = "ytp-live";
    live.innerHTML = '<button class="ytp-live-badge"></button>';
    page.player.appendChild(live);

    const chat = YTFP.pipChat.build(document);
    document.body.append(chat.element, chat.toggle);
    chat.toggle.click();
    const frame = chat.element.querySelector("iframe");
    expect(frame.src).toContain("live_chat");
    chat.toggle.click();
    expect(frame.src).toBe("about:blank");
    chat.cleanup();

    // Comments retry after error.
    const comments = YTFP.pipComments.create(document);
    document.body.append(comments.element);
    comments.load("AAAAAAAAAAA");
    await vi.waitFor(() => expect(comments.element.querySelector(".ytfp-comments-retry")).not.toBeNull());
    // Calling load again with same videoId retries instead of remaining locked.
    comments.load("AAAAAAAAAAA");
    expect(comments.element.querySelector(".ytfp-comments-status").textContent).toContain("Loading");
    comments.cleanup();
  });
});
