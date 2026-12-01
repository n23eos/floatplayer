// @vitest-environment jsdom
import { describe, test, expect, beforeEach, afterEach, vi } from "vitest";
import {
  installChromeStub,
  buildWatchPage,
  createPipWindowStub,
  loadContentScripts
} from "./helpers/extension-env.js";

const stores = installChromeStub();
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

let page;
let pipWindow;

beforeEach(async () => {
  for (const key of Object.keys(stores.local)) delete stores.local[key];
  for (const key of Object.keys(stores.sync)) delete stores.sync[key];
  page = buildWatchPage();
  Object.defineProperties(page.video, {
    duration: { configurable: true, value: 120, writable: true },
    currentTime: { configurable: true, value: 30, writable: true },
    volume: { configurable: true, value: 0.8, writable: true },
    muted: { configurable: true, value: false, writable: true }
  });
  window.history.replaceState({}, "", "/watch?v=AAAAAAAAAAA");
  document.getElementById("secondary").innerHTML = `
    <ytd-compact-video-renderer>
      <a href="/watch?v=BBBBBBBBBBB"><span id="video-title">Queue Target</span></a>
    </ytd-compact-video-renderer>
  `;
  pipWindow = createPipWindowStub();
  window.documentPictureInPicture = { requestWindow: vi.fn(async () => pipWindow) };
  await YTFP.settings.load();
  await YTFP.watchQueue.clear();
});

afterEach(async () => {
  await YTFP.watchQueue.clear();
  if (YTFP.pip.isOpen()) YTFP.pip.close();
});

describe("video replacement rebinding", () => {
  test("controls, play badge, time badge, and queue ended rebind to a newly inserted video element", async () => {
    const goSpy = vi.spyOn(YTFP.navigation, "go").mockResolvedValue(true);
    try {
      await YTFP.pip.open();
      const doc = pipWindow.document;
      expect(doc.querySelector(".ytfp-time-badge").textContent).toBe("0:30 / 2:00");

      // Replace <video> inside #movie_player.
      const oldVideo = page.video;
      const freshVideo = pipWindow.document.createElement("video");
      freshVideo.className = "html5-main-video";
      Object.defineProperties(freshVideo, {
        duration: { configurable: true, value: 200, writable: true },
        currentTime: { configurable: true, value: 65, writable: true },
        paused: { configurable: true, value: true, writable: true }
      });
      oldVideo.replaceWith(freshVideo);

      await vi.waitFor(() => {
        expect(doc.querySelector(".ytfp-time-badge").textContent).toBe("1:05 / 3:20");
      });

      // Play/pause state reflects freshVideo and ignores oldVideo.
      freshVideo.paused = false;
      freshVideo.dispatchEvent(new pipWindow.Event("play"));
      expect(doc.querySelector(".ytfp-center-badge").classList.contains("ytfp-center-badge--visible")).toBe(false);

      // Queue ended event triggers on freshVideo, not on detached oldVideo.
      await YTFP.watchQueue.add({ videoId: "BBBBBBBBBBB", title: "Queue Target" });
      oldVideo.dispatchEvent(new Event("ended"));
      await Promise.resolve();
      expect(goSpy).not.toHaveBeenCalled();

      freshVideo.dispatchEvent(new pipWindow.Event("ended"));
      await vi.waitFor(() => expect(goSpy).toHaveBeenCalledWith("BBBBBBBBBBB"));
    } finally {
      goSpy.mockRestore();
    }
  });
});

describe("mute button, queue improvements, and Escape dismissal", () => {
  test("mute button mutes and restores previous volume", async () => {
    await YTFP.pip.open();
    const doc = pipWindow.document;
    const muteBtn = doc.querySelector(".ytfp-mute-btn");
    expect(muteBtn.getAttribute("aria-pressed")).toBe("false");

    muteBtn.click();
    expect(page.video.muted).toBe(true);
    expect(muteBtn.getAttribute("aria-pressed")).toBe("true");
    expect(doc.querySelector(".ytfp-boost span").textContent).toBe("0%");

    muteBtn.click();
    expect(page.video.muted).toBe(false);
    expect(muteBtn.getAttribute("aria-pressed")).toBe("false");
    expect(Math.round(page.video.volume * 100)).toBe(80);
  });

  test("time badge hides during ads and live streams", async () => {
    await YTFP.pip.open();
    const badge = pipWindow.document.querySelector(".ytfp-time-badge");
    expect(badge.hidden).toBe(false);

    page.player.classList.add("ad-showing");
    page.video.dispatchEvent(new Event("timeupdate"));
    expect(badge.hidden).toBe(true);

    page.player.classList.remove("ad-showing");
    page.video.dispatchEvent(new Event("timeupdate"));
    expect(badge.hidden).toBe(false);
  });

  test("queue supports count, clear, click-to-play, and Next button priority", async () => {
    const goSpy = vi.spyOn(YTFP.navigation, "go").mockResolvedValue(true);
    try {
      await YTFP.pip.open();
      const doc = pipWindow.document;
      await YTFP.watchQueue.add({ videoId: "BBBBBBBBBBB", title: "Queue Item 1" });
      await YTFP.watchQueue.add({ videoId: "CCCCCCCCCCC", title: "Queue Item 2" });

      doc.querySelector(".ytfp-related-toggle").click();
      expect(doc.querySelector(".ytfp-queue-header").textContent).toContain("(2)");

      // Clicking a specific queue item plays it directly.
      const items = doc.querySelectorAll(".ytfp-queue-item .ytfp-related-open");
      items[1].click();
      await vi.waitFor(() => expect(goSpy).toHaveBeenCalledWith("CCCCCCCCCCC"));
      expect(YTFP.watchQueue.get().items.map((i) => i.videoId)).toEqual(["BBBBBBBBBBB"]);

      // Next button in bottom nav uses the remaining queue item.
      doc.querySelector('[data-ytfp-tip="Next"]').click();
      await vi.waitFor(() => expect(goSpy).toHaveBeenCalledWith("BBBBBBBBBBB"));
      expect(YTFP.watchQueue.get().items).toHaveLength(0);

      // Clear button empties queue.
      await YTFP.watchQueue.add({ videoId: "DDDDDDDDDDD", title: "Queue Item 3" });
      doc.querySelector('[aria-label="Clear queue"]').click();
      await vi.waitFor(() => expect(YTFP.watchQueue.get().items).toHaveLength(0));
    } finally {
      goSpy.mockRestore();
    }
  });

  test("Escape closes open recommendations and chat side panels", async () => {
    await YTFP.pip.open();
    const doc = pipWindow.document;

    const relToggle = doc.querySelector(".ytfp-related-toggle");
    relToggle.click();
    expect(doc.querySelector(".ytfp-related-panel").classList.contains("ytfp-related-panel--open")).toBe(true);
    doc.dispatchEvent(new pipWindow.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(doc.querySelector(".ytfp-related-panel").classList.contains("ytfp-related-panel--open")).toBe(false);

    const chatToggle = doc.querySelector(".ytfp-chat-toggle");
    chatToggle.click();
    expect(doc.querySelector(".ytfp-chat-panel").classList.contains("ytfp-chat-panel--open")).toBe(true);
    doc.dispatchEvent(new pipWindow.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(doc.querySelector(".ytfp-chat-panel").classList.contains("ytfp-chat-panel--open")).toBe(false);
  });
});
