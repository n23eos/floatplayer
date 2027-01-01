"use strict";

var YTFP = globalThis.YTFP || (globalThis.YTFP = {});

// Runtime воспроизведения персональных плейлистов в текущей вкладке.
// Переживает закрытие/открытие PiP, отключается мгновенно при выключении
// настройки playlistsEnabled и не держит наблюдателей в простое.
YTFP.playlists = (() => {
  let activePlaylistId = null;
  let activePlaylistName = "";
  let order = [];
  let currentIndex = -1;
  let repeat = false;
  let shuffle = false;
  let busy = false;
  let navigating = false;
  let error = false;
  let failedIndex = null;
  let pageVideoBinding = null;
  let sessionGen = 0;
  let navAbort = null;
  let detourVideoId = null;
  const listeners = new Set();

  function t(key, fallback) {
    return chrome.i18n.getMessage(key) || fallback;
  }

  function isEnabled() {
    return Boolean(YTFP.settings?.get?.().playlistsEnabled);
  }

  function isActive() {
    return isEnabled() && activePlaylistId !== null && order.length > 0 && currentIndex >= 0;
  }

  function getState() {
    return {
      enabled: isEnabled(),
      active: isActive(),
      activePlaylistId,
      activePlaylistName,
      order: [...order],
      currentIndex,
      currentVideoId: currentIndex >= 0 ? order[currentIndex] || null : null,
      repeat,
      shuffle,
      busy,
      error
    };
  }

  function emit() {
    const snapshot = getState();
    for (const fn of listeners) {
      try { fn(snapshot); } catch (_) {}
    }
  }

  function shuffleIds(ids, firstId = null) {
    const rest = firstId ? ids.filter((id) => id !== firstId) : [...ids];
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    return firstId && ids.includes(firstId) ? [firstId, ...rest] : rest;
  }

  function detachPageVideo() {
    if (pageVideoBinding) {
      pageVideoBinding.cleanup();
      pageVideoBinding = null;
    }
  }

  function attachPageVideo() {
    if (pageVideoBinding || !YTFP.ui?.observeVideo) return;
    pageVideoBinding = YTFP.ui.observeVideo(
      () => YTFP.playerApi.getVideo(),
      (video) => {
        const onPageEnded = () => {
          // В открытом Document PiP событие ended обрабатывает pip-related.js,
          // чтобы сохранить приоритет watchQueue > playlists > autoplayNext.
          if (YTFP.pip?.isOpen?.()) return;
          if (!isActive() || YTFP.sleepTimer?.blocksAdvance?.()) return;
          if (YTFP.playerApi.isAdShowing(video) || YTFP.playerApi.isLive(video)) return;
          if (video.loop) return;
          handleEnded();
        };
        video.addEventListener("ended", onPageEnded);
        return () => video.removeEventListener("ended", onPageEnded);
      }
    );
  }

  function stop() {
    const wasActive = activePlaylistId !== null || error;
    sessionGen += 1;
    if (navAbort) {
      navAbort.abort();
      navAbort = null;
    }
    activePlaylistId = null;
    activePlaylistName = "";
    order = [];
    currentIndex = -1;
    busy = false;
    navigating = false;
    detourVideoId = null;
    error = false;
    failedIndex = null;
    detachPageVideo();
    if (wasActive) emit();
  }

  async function navigateToIndex(targetIndex) {
    if (!isEnabled() || targetIndex < 0 || targetIndex >= order.length) return false;
    const videoId = order[targetIndex];
    if (!videoId) return false;
    if (YTFP.playerApi.isWatchPage() && YTFP.playerApi.getVideoId() === videoId) {
      const video = YTFP.playerApi.getVideo();
      if (video) {
        video.currentTime = 0;
        video.play().catch(() => {});
      }
      currentIndex = targetIndex;
      detourVideoId = null;
      error = false;
      failedIndex = null;
      emit();
      return true;
    }
    const gen = sessionGen;
    if (navAbort) navAbort.abort();
    const controller = new AbortController();
    navAbort = controller;
    busy = true;
    navigating = true;
    detourVideoId = null;
    error = false;
    failedIndex = null;
    emit();
    let ok = false;
    try {
      ok = await Promise.race([
        YTFP.navigation.go(videoId),
        new Promise((resolve) => {
          controller.signal.addEventListener("abort", () => resolve(false), { once: true });
        })
      ]);
    } catch {
      ok = false;
    }
    if (navAbort === controller) navAbort = null;
    if (gen !== sessionGen || !isEnabled()) return false;
    busy = false;
    navigating = false;
    if (ok) {
      currentIndex = targetIndex;
      error = false;
      failedIndex = null;
    } else {
      error = true;
      failedIndex = targetIndex;
    }
    emit();
    return ok;
  }

  async function start(playlistId, startVideoId = null) {
    if (!isEnabled()) return false;
    const gen = ++sessionGen;
    if (navAbort) {
      navAbort.abort();
      navAbort = null;
    }
    const playlist = await YTFP.playlistsStore.get(playlistId);
    if (gen !== sessionGen || !isEnabled() || !playlist || playlist.items.length === 0) return false;
    const ids = playlist.items.map((item) => item.videoId);
    const chosenStart = startVideoId && ids.includes(startVideoId) ? startVideoId : ids[0];
    order = shuffle ? shuffleIds(ids, chosenStart) : ids;
    const targetIndex = Math.max(0, order.indexOf(chosenStart));
    activePlaylistId = playlist.id;
    activePlaylistName = playlist.name;
    currentIndex = targetIndex;
    detourVideoId = null;
    error = false;
    failedIndex = null;
    attachPageVideo();
    await YTFP.playlistsStore.setSelectedId(playlist.id).catch(() => {});
    if (gen !== sessionGen || !isEnabled() || activePlaylistId !== playlist.id) return false;

    const currentPageId = YTFP.playerApi.getVideoId();
    if (YTFP.playerApi.isWatchPage() && currentPageId === order[targetIndex]) {
      emit();
      return true;
    }
    return navigateToIndex(targetIndex);
  }

  async function next() {
    if (!isActive() || busy) return false;
    if (currentIndex + 1 < order.length) {
      return navigateToIndex(currentIndex + 1);
    }
    if (repeat && order.length > 0) {
      return navigateToIndex(0);
    }
    stop();
    return false;
  }

  async function prev() {
    if (!isActive() || busy) return false;
    if (currentIndex - 1 >= 0) {
      return navigateToIndex(currentIndex - 1);
    }
    if (repeat && order.length > 0) {
      return navigateToIndex(order.length - 1);
    }
    const video = YTFP.playerApi.getVideo();
    if (video) {
      video.currentTime = 0;
      return true;
    }
    return false;
  }

  async function retry() {
    if (!isActive() || busy) return false;
    const index = failedIndex !== null ? failedIndex : currentIndex;
    return navigateToIndex(index);
  }

  async function handleEnded() {
    if (!isActive()) return false;
    if (busy) return true;
    if (currentIndex + 1 < order.length || (repeat && order.length > 0)) {
      await next();
      // Удерживаем управление, даже если переход не удался, чтобы не уйти
      // в случайное автовоспроизведение YouTube.
      return true;
    }
    // Плейлист завершился естественно (repeat выключен) — не запускаем чужое видео.
    stop();
    return true;
  }

  function toggleRepeat() {
    repeat = !repeat;
    emit();
    return repeat;
  }

  async function toggleShuffle() {
    shuffle = !shuffle;
    if (isActive()) {
      const gen = sessionGen;
      const playlistId = activePlaylistId;
      const playlist = await YTFP.playlistsStore.get(playlistId).catch(() => null);
      if (gen !== sessionGen || !isActive() || activePlaylistId !== playlistId) return shuffle;
      if (playlist && playlist.items.length > 0) {
        const currentId = order[currentIndex] || null;
        const ids = playlist.items.map((item) => item.videoId);
        order = shuffle ? shuffleIds(ids, currentId) : ids;
        currentIndex = currentId && order.includes(currentId) ? order.indexOf(currentId) : 0;
      }
    }
    emit();
    return shuffle;
  }

  async function quickAdd(item, playlistId = null) {
    if (!isEnabled()) return null;
    try {
      return await YTFP.playlistsStore.addItem(
        playlistId,
        item,
        t("playlistDefaultName", "My playlist")
      );
    } catch {
      return null;
    }
  }

  async function addCurrentVideo(playlistId = null) {
    if (!isEnabled()) return null;
    const videoId = YTFP.playerApi.getVideoId();
    if (!YTFP.playlistsStore.isValidVideoId(videoId)) return null;
    const title = YTFP.utils.videoTitleFromPageTitle(document.title) || videoId;
    const channel = YTFP.channelProfiles?.channel?.()?.title || "";
    return quickAdd({ videoId, title, channel }, playlistId);
  }

  async function syncActiveFromStorage() {
    if (activePlaylistId) {
      const gen = sessionGen;
      const playlistId = activePlaylistId;
      try {
        const playlist = await YTFP.playlistsStore.get(playlistId);
        if (gen !== sessionGen || activePlaylistId !== playlistId) return;
        if (!playlist || playlist.items.length === 0) {
          stop();
          return;
        }
        activePlaylistName = playlist.name;
        const validIds = new Set(playlist.items.map((item) => item.videoId));
        const currentId = order[currentIndex] || YTFP.playerApi.getVideoId();
        if (shuffle) {
          const kept = order.filter((id) => validIds.has(id));
          const added = playlist.items.map((item) => item.videoId).filter((id) => !kept.includes(id));
          order = [...kept, ...added];
        } else {
          order = playlist.items.map((item) => item.videoId);
        }
        const nextIdx = currentId ? order.indexOf(currentId) : -1;
        currentIndex = nextIdx >= 0 ? nextIdx : Math.min(currentIndex, order.length - 1);
      } catch {
        // Оставляем текущее состояние при временной ошибке чтения.
      }
    }
    emit();
  }

  YTFP.settings?.onChange?.((settings) => {
    if (!settings.playlistsEnabled && activePlaylistId !== null) {
      stop();
    } else {
      emit();
    }
  });

  if (globalThis.chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      const relevant = Object.keys(changes).some(
        (key) => key.startsWith(YTFP.playlistsStore.PREFIX) || key === YTFP.playlistsStore.META_KEY
      );
      if (relevant) {
        syncActiveFromStorage();
      }
    });
  }

  document.addEventListener("yt-navigate-finish", () => {
    if (!isActive() || navigating) return;
    if (!YTFP.playerApi.isWatchPage()) {
      stop();
      return;
    }
    const videoId = YTFP.playerApi.getVideoId();
    if (YTFP.watchQueue?.isNavigating?.() || (detourVideoId && videoId === detourVideoId)) {
      detourVideoId = videoId;
      return;
    }
    detourVideoId = null;
    const index = videoId ? order.indexOf(videoId) : -1;
    if (index >= 0) {
      currentIndex = index;
      error = false;
      failedIndex = null;
      emit();
    } else {
      // Пользователь вручную ушёл на видео вне активного плейлиста.
      stop();
    }
  });

  function setDetour(videoId) {
    detourVideoId = videoId || null;
  }

  return {
    isEnabled,
    isActive,
    getState,
    start,
    stop,
    next,
    prev,
    retry,
    handleEnded,
    toggleRepeat,
    toggleShuffle,
    quickAdd,
    addCurrentVideo,
    setDetour,
    onChange: (fn) => listeners.add(fn),
    offChange: (fn) => listeners.delete(fn)
  };
})();
