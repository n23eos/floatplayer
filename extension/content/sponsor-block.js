"use strict";

var YTFP = globalThis.YTFP || (globalThis.YTFP = {});

// Интеграции, вшитые в само видео (спонсорские вставки): границы берём из
// краудсорсной базы SponsorBlock (sponsor.ajay.app), рисуем сегменты поверх
// родного таймлайна и показываем кнопку «перепрыгнуть» у конца вставки.
// Всё живёт внутри #movie_player, поэтому работает и на странице, и в PiP-окне.
YTFP.sponsorBlock = (() => {
  const API_URL = "https://sponsor.ajay.app/api/skipSegments";
  const MARKER_COLOR = "rgba(0, 212, 0, 0.7)"; // зелёный SponsorBlock

  let segments = [];
  // Ключ кэша: videoId + категории — смена категорий в настройках перезагружает.
  let loadedKey = null;
  let markerContainer = null;
  let skipButton = null;
  let attachedVideo = null;
  let pendingAbort = null;
  let retryTimers = [];
  let initialized = false;

  function isEnabled() {
    return YTFP.settings.get().sponsorSkip;
  }

  function isAutoSkipEnabled() {
    return YTFP.settings.get().sponsorAutoSkip;
  }

  function getCategories() {
    const stored = YTFP.settings.get().sponsorCategories;
    // Пустой массив валиден (все категории сняты — сегментов не будет),
    // не-массив — мусор, берём дефолт.
    if (!Array.isArray(stored)) {
      return YTFP.DEFAULT_SETTINGS.sponsorCategories;
    }
    return stored.filter((category) => typeof category === "string");
  }

  function getVideoIdFromUrl() {
    return new URLSearchParams(location.search).get("v");
  }

  function getPlayerRoot() {
    return YTFP.pip.getMovedPlayer() || document.querySelector(YTFP.SELECTORS.playerRoot);
  }

  async function fetchSegments(videoId, signal) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const onOuterAbort = () => controller.abort();
    signal?.addEventListener("abort", onOuterAbort, { once: true });
    try {
      const url =
        `${API_URL}?videoID=${encodeURIComponent(videoId)}` +
        `&categories=${encodeURIComponent(JSON.stringify(getCategories()))}`;
      // Таймаут: зависший API не должен вечно держать refresh().
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        return []; // 404 — для видео нет размеченных сегментов
      }
      const data = await response.json();
      const rawPairs = Array.isArray(data) ? data.map((item) => item && item.segment) : [];
      return YTFP.utils.normalizeSegments(rawPairs);
    } catch (error) {
      if (signal?.aborted) return null;
      // null, а не пустой список: сбой сети — это «неизвестно», а не «сегментов
      // нет». Вызывающий по нему решает, оставить ли видео в кэше.
      console.warn("[YTFP] SponsorBlock fetch failed:", error);
      return null;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onOuterAbort);
    }
  }

  // --- Маркеры на таймлайне --------------------------------------------------

  function removeMarkers() {
    if (markerContainer) {
      markerContainer.remove();
      markerContainer = null;
    }
  }

  function renderMarkers() {
    removeMarkers();
    if (!isEnabled() || segments.length === 0) {
      return;
    }
    const playerRoot = getPlayerRoot();
    const video = playerRoot && playerRoot.querySelector("video.html5-main-video");
    const progressBar = playerRoot && playerRoot.querySelector(".ytp-progress-bar");
    const duration = video && video.duration;
    if (!progressBar || !Number.isFinite(duration) || duration <= 0) {
      return; // длительность ещё неизвестна — перерисуем по durationchange
    }

    // Инлайновые стили: контейнер должен работать в обоих документах
    // (страница и PiP-окно) без отдельного CSS-файла.
    markerContainer = progressBar.ownerDocument.createElement("div");
    markerContainer.className = "ytfp-sb-markers";
    Object.assign(markerContainer.style, {
      position: "absolute",
      inset: "0",
      pointerEvents: "none",
      zIndex: "30"
    });

    for (const segment of segments) {
      const marker = progressBar.ownerDocument.createElement("div");
      const leftPercent = (segment.start / duration) * 100;
      const widthPercent = ((segment.end - segment.start) / duration) * 100;
      Object.assign(marker.style, {
        position: "absolute",
        left: `${leftPercent}%`,
        width: `${Math.max(widthPercent, 0.3)}%`,
        top: "0",
        bottom: "0",
        background: MARKER_COLOR
      });
      markerContainer.appendChild(marker);
    }
    progressBar.appendChild(markerContainer);
  }

  // --- Кнопка «перепрыгнуть интеграцию» ---------------------------------------

  function removeSkipButton() {
    if (skipButton) {
      skipButton.remove();
      skipButton = null;
    }
  }

  function ensureSkipButton(playerRoot) {
    if (skipButton && skipButton.ownerDocument === playerRoot.ownerDocument && playerRoot.contains(skipButton)) {
      return skipButton;
    }
    removeSkipButton();
    const label = chrome.i18n.getMessage("sbSkip") || "Skip sponsor segment";
    skipButton = playerRoot.ownerDocument.createElement("button");
    skipButton.type = "button";
    skipButton.className = "ytfp-sb-skip";
    // Правый нижний угол, над рядом кнопок (он центрирован и занимает
    // полосу 22–62 px от низа). Раньше кнопка стояла по горизонтали там,
    // где интеграция заканчивается на таймлайне, и у сегментов в середине
    // ролика перекрывала play. Место сегмента и так видно по зелёной
    // засечке на полоске прогресса.
    // Оформление — как у остальных плашек окна: скруглённая «пилюля».
    Object.assign(skipButton.style, {
      position: "absolute",
      right: "12px",
      bottom: "72px",
      zIndex: "10001",
      display: "none",
      border: "0",
      borderRadius: "10px",
      padding: "5px 10px",
      background: "rgba(10, 10, 10, 0.78)",
      backdropFilter: "blur(10px)",
      WebkitBackdropFilter: "blur(10px)",
      color: "#eee",
      fontFamily: '"Roboto", Arial, sans-serif',
      fontSize: "12px",
      lineHeight: "1.3",
      cursor: "pointer",
      whiteSpace: "nowrap",
      maxWidth: "calc(100% - 24px)",
      overflow: "hidden",
      textOverflow: "ellipsis"
    });
    skipButton.dataset.label = label;
    skipButton.addEventListener("click", () => {
      const video = getPlayerRoot()?.querySelector("video.html5-main-video");
      const end = video && YTFP.utils.segmentEndAt(video.currentTime, segments);
      if (video && end !== null) {
        video.currentTime = end + 0.05;
      }
      hideSkipButton();
    });
    playerRoot.appendChild(skipButton);
    return skipButton;
  }

  function hideSkipButton() {
    if (skipButton) {
      skipButton.style.display = "none";
    }
  }

  function onTimeUpdate() {
    if (!isEnabled() || segments.length === 0) {
      hideSkipButton();
      return;
    }
    const playerRoot = getPlayerRoot();
    const video = playerRoot && playerRoot.querySelector("video.html5-main-video");
    if (!playerRoot || !video) {
      return;
    }
    // Во время настоящей рекламы YouTube текущее время — это время ролика,
    // а не видео: кнопку и логику не показываем.
    if (playerRoot.classList.contains("ad-showing")) {
      hideSkipButton();
      return;
    }
    const end = YTFP.utils.segmentEndAt(video.currentTime, segments);
    if (end === null) {
      hideSkipButton();
      return;
    }
    // Автопропуск: прыгаем сразу, без кнопки. Реклама YouTube сюда не попадает —
    // ветка ad-showing выше уже вышла из функции.
    if (isAutoSkipEnabled()) {
      video.currentTime = end + 0.05;
      hideSkipButton();
      return;
    }
    const button = ensureSkipButton(playerRoot);
    button.textContent = `${button.dataset.label} → ${YTFP.utils.formatTime(end)}`;
    button.style.display = "block";
  }

  // --- Загрузка и привязка -----------------------------------------------------

  function attachVideoListeners(video) {
    if (attachedVideo === video) {
      return;
    }
    if (attachedVideo) {
      attachedVideo.removeEventListener("timeupdate", onTimeUpdate);
      attachedVideo.removeEventListener("durationchange", renderMarkers);
    }
    attachedVideo = video;
    if (video) {
      video.addEventListener("timeupdate", onTimeUpdate);
      video.addEventListener("durationchange", renderMarkers);
    }
  }

  async function refresh() {
    const videoId = getVideoIdFromUrl();

    if (!videoId || !YTFP.playerApi.isWatchPage() || !isEnabled()) {
      pendingAbort?.abort();
      pendingAbort = null;
      attachVideoListeners(null);
      segments = [];
      document.dispatchEvent(new Event("ytfp-segments-changed"));
      loadedKey = null;
      removeMarkers();
      hideSkipButton();
      return;
    }
    attachVideoListeners(YTFP.playerApi.getVideo());
    const categories = getCategories();
    const key = `${videoId}|${categories.join(",")}`;
    if (key === loadedKey) {
      renderMarkers(); // видео то же — просто перерисовать (например, после PiP)
      return;
    }
    pendingAbort?.abort();
    loadedKey = key;
    segments = [];
    document.dispatchEvent(new Event("ytfp-segments-changed"));
    removeMarkers();
    hideSkipButton();
    if (categories.length === 0) {
      pendingAbort = null;
      return;
    }
    const controller = new AbortController();
    pendingAbort = controller;
    const fetched = await fetchSegments(videoId, controller.signal);
    if (pendingAbort === controller) pendingAbort = null;
    if (controller.signal.aborted || loadedKey !== key) {
      return;
    }
    if (fetched === null) {
      loadedKey = null;
      return;
    }
    segments = fetched;
    document.dispatchEvent(new Event("ytfp-segments-changed"));
    renderMarkers();
  }

  function scheduleRefresh() {
    for (const timer of retryTimers) clearTimeout(timer);
    retryTimers = [
      setTimeout(refresh, 500),
      setTimeout(refresh, 2000)
    ];
  }

  function init() {
    if (initialized) return;
    initialized = true;
    document.addEventListener("yt-navigate-finish", scheduleRefresh);
    YTFP.settings.onChange(refresh);
    refresh();
  }

  /** Текущие сегменты (для красной полоски прогресса в PiP-окне). */
  function getSegments() {
    return segments;
  }

  return { init, refresh, getSegments };
})();
