"use strict";

var YTFP = globalThis.YTFP || (globalThis.YTFP = {});

// Колонка рекомендаций, очереди и (опционально) персональных плейлистов
// внутри PiP-окна: стрелка у правого края открывает панель. Клик по видео
// переключает его прямо в мини-окне (SPA-навигация страницы, плеер остаётся).
YTFP.pipRelated = (() => {
  const MAX_ITEMS = 20;

  function t(key, fallback) { return chrome.i18n.getMessage(key) || fallback; }
  function navigateToVideoId(id) { return YTFP.navigation.go(id); }

  /**
   * Реагировать ли на событие ended автопереходом (очередь, плейлист или
   * следующее видео). На прямом эфире — нет: у части стримов duration
   * конечная и «кривая», и перемотка к краю эфира (кнопка LIVE) выбивает
   * ложный ended — автопереход уводил бы зрителя с эфира на другое видео.
   */
  function shouldAutoAdvanceOnEnded(isLive) {
    return !isLive;
  }

  /**
   * Собирает рекомендации из DOM страницы. Возвращает
   * [{ title, thumbnailUrl, videoId, anchor }].
   */
  function collectRecommendations() {
    const secondary = document.querySelector("#secondary");
    if (!secondary) {
      return [];
    }
    const seenHrefs = new Set();
    const items = [];
    const anchors = secondary.querySelectorAll('a[href*="/watch?v="]');
    for (const anchor of anchors) {
      const href = anchor.getAttribute("href").split("&")[0];
      if (seenHrefs.has(href)) {
        continue;
      }
      // Контейнер одной рекомендации (старый и новый UI).
      const container = anchor.closest(
        "ytd-compact-video-renderer, yt-lockup-view-model, ytd-item-section-renderer > *"
      );
      if (!container) {
        continue;
      }
      const titleEl = container.querySelector(
        '#video-title, [class*="title"] span, h3'
      );
      const title = (titleEl ? titleEl.textContent : anchor.textContent).trim();
      if (!title) {
        continue;
      }
      // Обложку строим по ID видео: сайдбар страницы грузит картинки лениво,
      // и у видео ниже экрана src ещё пустой. i.ytimg.com отдаёт превью всегда.
      const videoId = new URLSearchParams(href.split("?")[1] || "").get("v");
      seenHrefs.add(href);
      items.push({
        title,
        videoId,
        thumbnailUrl: videoId
          ? `https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/mqdefault.jpg`
          : null,
        anchor
      });
      if (items.length >= MAX_ITEMS) {
        break;
      }
    }
    return items;
  }

  function build(pipDocument, { getVideo, onQueueEmptyEnded } = {}) {
    const root = pipDocument.createElement("div");
    root.className = "ytfp-related-root";

    // Стрелка у правого края.
    const toggle = pipDocument.createElement("button");
    toggle.type = "button";
    toggle.className = "ytfp-related-toggle";
    toggle.setAttribute("aria-expanded", "false");
    YTFP.tooltips.attach(toggle, t("relatedTooltip", "Recommendations"));
    toggle.textContent = "‹";

    const panel = pipDocument.createElement("div");
    panel.className = "ytfp-related-panel";

    // Вкладки «Рекомендации» / «Плейлисты» — видны только при включённых плейлистах.
    const tabsBar = pipDocument.createElement("div");
    tabsBar.className = "ytfp-side-tabs";
    tabsBar.setAttribute("role", "tablist");
    tabsBar.hidden = true;

    const relatedTabBtn = pipDocument.createElement("button");
    relatedTabBtn.type = "button";
    relatedTabBtn.className = "ytfp-side-tab ytfp-side-tab--active";
    relatedTabBtn.setAttribute("role", "tab");
    relatedTabBtn.setAttribute("aria-selected", "true");
    relatedTabBtn.textContent = t("relatedTooltip", "Recommendations");

    const playlistsTabBtn = pipDocument.createElement("button");
    playlistsTabBtn.type = "button";
    playlistsTabBtn.className = "ytfp-side-tab";
    playlistsTabBtn.setAttribute("role", "tab");
    playlistsTabBtn.setAttribute("aria-selected", "false");
    playlistsTabBtn.textContent = t("playlistsTitle", "Playlists");

    tabsBar.append(relatedTabBtn, playlistsTabBtn);

    const relatedPane = pipDocument.createElement("div");
    relatedPane.className = "ytfp-side-pane";

    // Секция очереди — над списком рекомендаций, видна только когда не пуста.
    const queueSection = pipDocument.createElement("div");
    queueSection.className = "ytfp-queue";
    const queueTop = pipDocument.createElement("div");
    queueTop.className = "ytfp-queue-top";
    const queueHeader = pipDocument.createElement("div");
    queueHeader.className = "ytfp-queue-header";
    queueHeader.textContent = t("queueTitle", "Queue");
    const queueBar = pipDocument.createElement("div");
    queueBar.className = "ytfp-queue-bar";
    queueTop.append(queueHeader, queueBar);

    const queueList = pipDocument.createElement("div");
    queueList.className = "ytfp-related-list";
    queueSection.append(queueTop, queueList);

    const listStatus = pipDocument.createElement("div");
    listStatus.className = "ytfp-related-status";
    listStatus.setAttribute("role", "status");
    listStatus.setAttribute("aria-live", "polite");
    listStatus.hidden = true;

    const list = pipDocument.createElement("div");
    list.className = "ytfp-related-list";
    relatedPane.append(queueSection, listStatus, list);

    let isOpen = false;
    let activeTab = "related";
    let disposed = false;

    const playlistsView = YTFP.pipPlaylists
      ? YTFP.pipPlaylists.build(pipDocument, {
          onNavigateSuccess: () => setOpen(false),
          isPanelOpen: () => isOpen
        })
      : null;
    if (playlistsView) {
      playlistsView.element.hidden = true;
      panel.append(tabsBar, relatedPane, playlistsView.element);
    } else {
      panel.append(tabsBar, relatedPane);
    }

    function isPlaylistsEnabled() {
      return Boolean(playlistsView && YTFP.settings.get().playlistsEnabled);
    }

    function setTab(tabName) {
      const next = tabName === "playlists" && isPlaylistsEnabled() ? "playlists" : "related";
      activeTab = next;
      relatedTabBtn.classList.toggle("ytfp-side-tab--active", next === "related");
      relatedTabBtn.setAttribute("aria-selected", String(next === "related"));
      playlistsTabBtn.classList.toggle("ytfp-side-tab--active", next === "playlists");
      playlistsTabBtn.setAttribute("aria-selected", String(next === "playlists"));
      relatedPane.hidden = next !== "related";
      if (playlistsView) {
        playlistsView.element.hidden = next !== "playlists";
        if (next === "playlists" && isOpen) {
          playlistsView.refresh();
        }
      }
      if (next === "related" && isOpen) {
        renderQueue();
        renderList();
      }
    }

    relatedTabBtn.addEventListener("click", () => setTab("related"));
    playlistsTabBtn.addEventListener("click", () => setTab("playlists"));

    function syncPlaylistsVisibility() {
      const enabled = isPlaylistsEnabled();
      tabsBar.hidden = !enabled;
      if (!enabled && activeTab === "playlists") {
        setTab("related");
      } else if (isOpen && activeTab === "related") {
        renderList();
      }
    }

    function renderQueue() {
      if (!isOpen) return;
      queueList.replaceChildren();
      queueBar.replaceChildren();
      const { items: queue, error, busy } = YTFP.watchQueue.get();
      queueSection.style.display = queue.length > 0 || error ? "" : "none";
      const baseTitle = t("queueTitle", "Queue");
      queueHeader.textContent = error
        ? t("queueError", "Queue could not be saved or opened. Retry.")
        : queue.length > 0
          ? `${baseTitle} (${queue.length})`
          : baseTitle;
      if (error) {
        const retrySave = pipDocument.createElement("button");
        retrySave.type = "button";
        retrySave.className = "ytfp-btn ytfp-queue-action";
        retrySave.textContent = t("queueRetry", "Retry saving");
        retrySave.onclick = () => YTFP.watchQueue.retry();
        queueBar.append(retrySave);
      }
      if (queue.length) {
        const playNextBtn = pipDocument.createElement("button");
        playNextBtn.type = "button";
        playNextBtn.className = "ytfp-btn ytfp-queue-action";
        playNextBtn.textContent = t("queuePlayNext", "Play next");
        playNextBtn.disabled = busy;
        playNextBtn.onclick = () => {
          YTFP.sleepTimer.resume();
          YTFP.watchQueue.playNext();
        };
        const clearBtn = pipDocument.createElement("button");
        clearBtn.type = "button";
        clearBtn.className = "ytfp-btn ytfp-queue-action";
        clearBtn.textContent = t("queueClear", "Clear");
        clearBtn.setAttribute("aria-label", t("queueClear", "Clear queue"));
        clearBtn.disabled = busy;
        clearBtn.onclick = () => YTFP.watchQueue.clear();
        queueBar.append(playNextBtn, clearBtn);
      }
      queue.forEach((item, index) => {
        const row = pipDocument.createElement("div");
        row.className = "ytfp-related-item ytfp-queue-item";

        const openButton = pipDocument.createElement("button");
        openButton.type = "button";
        openButton.className = "ytfp-related-open";
        openButton.disabled = busy;
        const thumbnailUrl = `https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg`;
        const thumb = pipDocument.createElement("img");
        thumb.className = "ytfp-related-thumb";
        thumb.src = thumbnailUrl;
        thumb.alt = "";
        const title = pipDocument.createElement("span");
        title.className = "ytfp-related-title";
        title.textContent = item.title;
        openButton.append(thumb, title);
        openButton.addEventListener("click", async () => {
          if (openButton.disabled || disposed) return;
          YTFP.sleepTimer.resume();
          const opened = await YTFP.watchQueue.playItem(item.videoId);
          if (!disposed && opened) setOpen(false);
        });
        row.appendChild(openButton);

        const actions = pipDocument.createElement("div");
        actions.className = "ytfp-card-actions ytfp-queue-actions";
        for (const [direction, label] of [[-1, "↑"], [1, "↓"]]) {
          const move = pipDocument.createElement("button");
          move.type = "button";
          move.className = "ytfp-card-action";
          move.textContent = label;
          const moveLabel = direction < 0
            ? t("queueMoveUp", "Move up")
            : t("queueMoveDown", "Move down");
          YTFP.tooltips.attach(move, `${moveLabel}: ${item.title}`);
          move.disabled = busy || (direction < 0 ? index === 0 : index === queue.length - 1);
          move.onclick = () => YTFP.watchQueue.move(item.videoId, direction);
          actions.appendChild(move);
        }
        const removeButton = pipDocument.createElement("button");
        removeButton.type = "button";
        removeButton.className = "ytfp-card-action ytfp-queue-remove";
        YTFP.tooltips.attach(removeButton, t("queueRemove", "Remove from queue"));
        removeButton.textContent = "×";
        removeButton.disabled = busy;
        removeButton.addEventListener("click", () => {
          YTFP.watchQueue.remove(item.videoId);
        });
        actions.appendChild(removeButton);
        row.appendChild(actions);
        queueList.appendChild(row);
      });
    }

    function renderList() {
      list.replaceChildren();
      listStatus.hidden = true;
      listStatus.textContent = "";
      const items = collectRecommendations();
      if (items.length === 0) {
        const empty = pipDocument.createElement("div");
        empty.className = "ytfp-related-empty";
        empty.textContent = t("relatedEmpty", "No recommendations found");
        list.appendChild(empty);
        return;
      }
      const playlistsOn = isPlaylistsEnabled();
      for (const item of items) {
        const row = pipDocument.createElement("div");
        row.className = "ytfp-related-item";

        const openButton = pipDocument.createElement("button");
        openButton.className = "ytfp-related-open";
        openButton.type = "button";
        if (item.thumbnailUrl) {
          const thumb = pipDocument.createElement("img");
          thumb.className = "ytfp-related-thumb";
          thumb.src = item.thumbnailUrl;
          thumb.alt = "";
          openButton.appendChild(thumb);
        }
        const title = pipDocument.createElement("span");
        title.className = "ytfp-related-title";
        title.textContent = item.title;
        openButton.appendChild(title);
        row.appendChild(openButton);

        openButton.addEventListener("click", async () => {
          if (openButton.disabled || disposed) return;
          openButton.disabled = true;
          listStatus.hidden = true;
          listStatus.textContent = "";
          YTFP.sleepTimer.resume();
          try {
            const opened = await navigateToVideoId(item.videoId);
            if (disposed) return;
            if (opened) setOpen(false);
            else {
              listStatus.textContent = t("queueError", "Queue could not be saved or opened. Retry.");
              listStatus.hidden = false;
            }
          } finally {
            openButton.disabled = false;
          }
        });

        // Панель действий в отдельной строке без перекрытия кнопок.
        if (item.videoId) {
          const actions = pipDocument.createElement("div");
          actions.className = "ytfp-card-actions";

          const addButton = pipDocument.createElement("button");
          addButton.type = "button";
          addButton.className = "ytfp-card-action ytfp-queue-add";
          YTFP.tooltips.attach(addButton, t("queueAdd", "Add to queue"));
          addButton.textContent = "+";
          addButton.addEventListener("click", (event) => {
            event.stopPropagation();
            YTFP.watchQueue.add(item);
          });
          actions.appendChild(addButton);

          const nextButton = pipDocument.createElement("button");
          nextButton.type = "button";
          nextButton.className = "ytfp-card-action ytfp-queue-add ytfp-queue-next";
          nextButton.textContent = "↥";
          YTFP.tooltips.attach(nextButton, t("queueFirst", "Add as next"));
          nextButton.addEventListener("click", (event) => {
            event.stopPropagation();
            YTFP.watchQueue.add(item, true);
          });
          actions.appendChild(nextButton);

          if (playlistsOn && YTFP.playlists) {
            const plButton = pipDocument.createElement("button");
            plButton.type = "button";
            plButton.className = "ytfp-card-action ytfp-playlist-quick-add";
            plButton.textContent = "≡+";
            YTFP.tooltips.attach(plButton, t("playlistAddVideo", "Add to playlist"));
            plButton.addEventListener("click", async (event) => {
              event.stopPropagation();
              plButton.disabled = true;
              try {
                const res = await YTFP.playlists.quickAdd({
                  videoId: item.videoId,
                  title: item.title
                });
                plButton.textContent = res ? "✓" : "!";
                setTimeout(() => {
                  if (!disposed) plButton.textContent = "≡+";
                }, 1200);
              } finally {
                if (!disposed) plButton.disabled = false;
              }
            });
            actions.appendChild(plButton);
          }

          row.appendChild(actions);
        }
        list.appendChild(row);
      }
    }

    function setOpen(open) {
      isOpen = open;
      panel.classList.toggle("ytfp-related-panel--open", open);
      toggle.classList.toggle("ytfp-related-toggle--open", open);
      toggle.setAttribute("aria-expanded", String(open));
      toggle.textContent = open ? "›" : "‹";
      pipDocument.body.classList.toggle("ytfp-related-open", open);
      if (open) {
        syncPlaylistsVisibility();
        if (activeTab === "playlists" && playlistsView) {
          playlistsView.refresh();
        } else {
          renderQueue();
          renderList();
        }
      }
    }

    function openTab(tabName) {
      if (tabName === "playlists" && !isPlaylistsEnabled()) return;
      if (isOpen && activeTab === tabName) {
        setOpen(false);
        return;
      }
      setTab(tabName);
      setOpen(true);
    }

    function onKeyDown(event) {
      if (event.key === "Escape" && isOpen) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpen(false);
        toggle.focus({ preventScroll: true });
      }
    }

    toggle.addEventListener("click", () => setOpen(!isOpen));
    pipDocument.addEventListener("keydown", onKeyDown);
    root.append(toggle, panel);
    queueSection.style.display = "none";
    syncPlaylistsVisibility();

    // Автопереход к следующему видео по окончании текущего.
    // При video.loop = true событие ended не приходит — loop приоритетнее.
    async function onEnded() {
      if (YTFP.playerApi.isAdShowing(getVideo()) || YTFP.sleepTimer.blocksAdvance()) return;
      if (!shouldAutoAdvanceOnEnded(YTFP.playerApi.isLive())) {
        return;
      }
      if (await YTFP.watchQueue.playNext()) {
        renderQueue();
        return;
      }
      if (disposed || YTFP.sleepTimer.blocksAdvance()) return;
      if (YTFP.playlists && YTFP.settings.get().playlistsEnabled && await YTFP.playlists.handleEnded()) {
        return;
      }
      if (disposed || YTFP.sleepTimer.blocksAdvance()) return;
      // Очередь и плейлист не сработали — решение за вызывающим (автовоспроизведение YouTube).
      if (onQueueEmptyEnded) {
        onQueueEmptyEnded();
      }
    }

    const videoBinding = YTFP.ui.observeVideo(getVideo, (video) => {
      video.addEventListener("ended", onEnded);
      return () => video.removeEventListener("ended", onEnded);
    });

    YTFP.watchQueue.onChange(renderQueue);
    YTFP.settings.onChange(syncPlaylistsVisibility);

    function cleanup() {
      disposed = true;
      pipDocument.body.classList.remove("ytfp-related-open");
      pipDocument.removeEventListener("keydown", onKeyDown);
      YTFP.watchQueue.offChange(renderQueue);
      YTFP.settings.offChange(syncPlaylistsVisibility);
      videoBinding.cleanup();
      playlistsView?.cleanup();
    }

    return { element: root, openTab, isOpen: () => isOpen, cleanup };
  }

  return { build, shouldAutoAdvanceOnEnded };
})();

// Экспорт для юнит-тестов (в браузере module не определён — блок не выполняется).
if (typeof module !== "undefined" && module.exports) {
  module.exports = YTFP.pipRelated;
}
