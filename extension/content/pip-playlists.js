"use strict";

var YTFP = globalThis.YTFP || (globalThis.YTFP = {});

// Интерфейс персональных плейлистов:
// 1) build(pipDocument, opts) — вкладка «Плейлисты» внутри боковой панели PiP;
// 2) buildPageControl(doc) — быстрый поповер «+ В плейлист» на панели страницы YouTube.
YTFP.pipPlaylists = (() => {
  function t(key, fallback) {
    return chrome.i18n.getMessage(key) || fallback;
  }

  const ICON_PLAYLIST =
    "M3 10h11v2H3v-2zm0-4h11v2H3V6zm0 8h7v2H3v-2zm13-1v8l6-4-6-4z";

  /** Кнопка для панели/меню PiP, открывающая вкладку плейлистов. */
  function buildMenuButton(doc, onClick) {
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "ytfp-btn ytfp-playlists-btn";
    button.append(YTFP.ui.icon(doc, ICON_PLAYLIST, 15));
    YTFP.tooltips.attach(button, t("playlistsTitle", "Playlists"));
    button.addEventListener("click", onClick);
    const syncState = (state) => {
      button.classList.toggle("ytfp-btn--active", Boolean(state.active));
      button.setAttribute("aria-pressed", String(Boolean(state.active)));
    };
    YTFP.playlists.onChange(syncState);
    syncState(YTFP.playlists.getState());
    return {
      element: button,
      cleanup() {
        YTFP.playlists.offChange(syncState);
      }
    };
  }

  /** Вкладка плейлистов в боковой панели PiP-окна. */
  function build(pipDocument, { onNavigateSuccess, isPanelOpen = () => !root.hidden } = {}) {
    const root = pipDocument.createElement("div");
    root.className = "ytfp-playlists-pane";

    // Активный баннер воспроизведения (виден только когда запущен плейлист).
    const nowPlaying = pipDocument.createElement("div");
    nowPlaying.className = "ytfp-pl-banner";
    nowPlaying.hidden = true;
    const nowText = pipDocument.createElement("span");
    nowText.className = "ytfp-pl-banner-text";
    const stopBannerBtn = pipDocument.createElement("button");
    stopBannerBtn.type = "button";
    stopBannerBtn.className = "ytfp-card-action";
    stopBannerBtn.textContent = "■";
    YTFP.tooltips.attach(stopBannerBtn, t("playlistStop", "Stop playlist"));
    stopBannerBtn.addEventListener("click", () => YTFP.playlists.stop());
    nowPlaying.append(nowText, stopBannerBtn);

    // Шапка управления списками: селектор + создать / переименовать / удалить.
    const pickerRow = pipDocument.createElement("div");
    pickerRow.className = "ytfp-pl-picker";
    const select = pipDocument.createElement("select");
    select.className = "ytfp-select ytfp-pl-select";
    select.setAttribute("aria-label", t("playlistSelect", "Select playlist"));

    const createBtn = pipDocument.createElement("button");
    createBtn.type = "button";
    createBtn.className = "ytfp-card-action";
    createBtn.textContent = "+";
    YTFP.tooltips.attach(createBtn, t("playlistCreate", "New playlist"));

    const renameBtn = pipDocument.createElement("button");
    renameBtn.type = "button";
    renameBtn.className = "ytfp-card-action";
    renameBtn.textContent = "✎";
    YTFP.tooltips.attach(renameBtn, t("playlistRename", "Rename playlist"));

    const deleteBtn = pipDocument.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "ytfp-card-action";
    deleteBtn.textContent = "×";
    YTFP.tooltips.attach(deleteBtn, t("playlistDelete", "Delete playlist"));

    pickerRow.append(select, createBtn, renameBtn, deleteBtn);

    // Инлайн-форма для создания / переименования (без window.prompt).
    const form = pipDocument.createElement("form");
    form.className = "ytfp-pl-form";
    form.hidden = true;
    const nameInput = pipDocument.createElement("input");
    nameInput.type = "text";
    nameInput.maxLength = 100;
    nameInput.required = true;
    nameInput.className = "ytfp-pl-input";
    nameInput.placeholder = t("playlistNamePlaceholder", "Playlist name");
    nameInput.setAttribute("aria-label", t("playlistNamePlaceholder", "Playlist name"));
    const saveBtn = pipDocument.createElement("button");
    saveBtn.type = "submit";
    saveBtn.className = "ytfp-btn ytfp-pl-form-btn";
    saveBtn.textContent = t("playlistSave", "Save");
    const cancelBtn = pipDocument.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "ytfp-btn ytfp-pl-form-btn";
    cancelBtn.textContent = t("playlistCancel", "Cancel");
    form.append(nameInput, saveBtn, cancelBtn);

    // Подтверждение удаления (без window.confirm).
    const confirmBox = pipDocument.createElement("div");
    confirmBox.className = "ytfp-pl-confirm";
    confirmBox.hidden = true;
    const confirmLabel = pipDocument.createElement("span");
    const confirmYes = pipDocument.createElement("button");
    confirmYes.type = "button";
    confirmYes.className = "ytfp-btn ytfp-btn--active ytfp-pl-form-btn";
    confirmYes.textContent = t("profileDelete", "Delete");
    const confirmNo = pipDocument.createElement("button");
    confirmNo.type = "button";
    confirmNo.className = "ytfp-btn ytfp-pl-form-btn";
    confirmNo.textContent = t("playlistCancel", "Cancel");
    confirmBox.append(confirmLabel, confirmYes, confirmNo);

    // Кнопка добавления текущего видео + кнопки воспроизведения (Play/Shuffle/Repeat).
    const toolbar = pipDocument.createElement("div");
    toolbar.className = "ytfp-pl-toolbar";

    const addCurrentBtn = pipDocument.createElement("button");
    addCurrentBtn.type = "button";
    addCurrentBtn.className = "ytfp-btn ytfp-pl-add-current";
    addCurrentBtn.textContent = t("playlistAddCurrent", "+ Current video");

    const playControls = pipDocument.createElement("div");
    playControls.className = "ytfp-pl-play-controls";

    const playBtn = pipDocument.createElement("button");
    playBtn.type = "button";
    playBtn.className = "ytfp-btn ytfp-pl-play";
    playBtn.textContent = t("playlistPlay", "Play");

    const shuffleBtn = pipDocument.createElement("button");
    shuffleBtn.type = "button";
    shuffleBtn.className = "ytfp-btn ytfp-pl-mode";
    shuffleBtn.textContent = "⇄";
    YTFP.tooltips.attach(shuffleBtn, t("playlistShuffle", "Shuffle"));

    const repeatBtn = pipDocument.createElement("button");
    repeatBtn.type = "button";
    repeatBtn.className = "ytfp-btn ytfp-pl-mode";
    repeatBtn.textContent = "↻";
    YTFP.tooltips.attach(repeatBtn, t("playlistRepeat", "Repeat playlist"));

    playControls.append(playBtn, shuffleBtn, repeatBtn);
    toolbar.append(addCurrentBtn, playControls);

    const status = pipDocument.createElement("div");
    status.className = "ytfp-pl-status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-live", "polite");

    const list = pipDocument.createElement("div");
    list.className = "ytfp-related-list ytfp-pl-list";

    root.append(nowPlaying, pickerRow, form, confirmBox, toolbar, status, list);

    let playlists = [];
    let selectedId = null;
    let formMode = null; // "create" | "rename" | null
    let disposed = false;
    let renderTicket = 0;
    let flashTimer = null;
    let lastTrigger = null;

    function setStatus(message, retryFn = null, flashMs = 0) {
      clearTimeout(flashTimer);
      delete status.dataset.flash;
      status.replaceChildren();
      if (!message && !retryFn) {
        status.hidden = true;
        return;
      }
      if (flashMs > 0) {
        status.dataset.flash = "1";
        flashTimer = setTimeout(() => {
          delete status.dataset.flash;
          if (!disposed) setStatus("");
        }, flashMs);
      }
      status.hidden = false;
      if (message) {
        const span = pipDocument.createElement("span");
        span.textContent = message;
        status.append(span);
      }
      if (retryFn) {
        const btn = pipDocument.createElement("button");
        btn.type = "button";
        btn.className = "ytfp-btn ytfp-pl-form-btn";
        btn.textContent = t("historyRetry", "Retry");
        btn.addEventListener("click", retryFn);
        status.append(btn);
      }
    }

    function currentPlaylist() {
      return playlists.find((pl) => pl.id === selectedId) || playlists[0] || null;
    }

    function closeForms(restoreFocus = false) {
      const returnTo = restoreFocus ? lastTrigger : null;
      lastTrigger = null;
      formMode = null;
      form.hidden = true;
      confirmBox.hidden = true;
      if (returnTo && returnTo.isConnected && !returnTo.disabled) {
        returnTo.focus({ preventScroll: true });
      }
    }

    function openForm(mode, initial = "", trigger = null) {
      closeForms();
      lastTrigger = trigger;
      formMode = mode;
      nameInput.value = initial;
      form.hidden = false;
      nameInput.focus({ preventScroll: true });
      nameInput.select();
    }

    function renderUi() {
      if (disposed) return;
      const runtime = YTFP.playlists.getState();
      const activePl = currentPlaylist();
      selectedId = activePl ? activePl.id : null;

      // Активный баннер
      nowPlaying.hidden = !runtime.active;
      if (runtime.active) {
        nowText.textContent = `${runtime.activePlaylistName} (${runtime.currentIndex + 1}/${runtime.order.length})`;
      }

      // Селектор
      select.replaceChildren();
      if (!playlists.length) {
        const opt = pipDocument.createElement("option");
        opt.value = "";
        opt.textContent = t("playlistEmptyList", "No playlists yet");
        select.append(opt);
        select.disabled = true;
      } else {
        select.disabled = false;
        for (const pl of playlists) {
          const opt = pipDocument.createElement("option");
          opt.value = pl.id;
          opt.textContent = `${pl.name} (${pl.items.length})`;
          select.append(opt);
        }
        select.value = selectedId || "";
      }

      renameBtn.disabled = !activePl;
      deleteBtn.disabled = !activePl;

      // Кнопка «+ Текущее видео»
      const pageVideoId = YTFP.playerApi.getVideoId();
      const canAddCurrent = YTFP.playerApi.isWatchPage() && YTFP.playlistsStore.isValidVideoId(pageVideoId);
      const alreadyIn = Boolean(activePl && pageVideoId && activePl.items.some((i) => i.videoId === pageVideoId));
      addCurrentBtn.disabled = !canAddCurrent;
      addCurrentBtn.classList.toggle("ytfp-btn--active", alreadyIn);
      addCurrentBtn.textContent = alreadyIn
        ? t("playlistInCurrent", "✓ In playlist")
        : t("playlistAddCurrent", "+ Current video");

      // Управление воспроизведением
      const isThisActive = runtime.active && activePl && runtime.activePlaylistId === activePl.id;
      playBtn.disabled = !activePl || activePl.items.length === 0 || runtime.busy;
      playBtn.classList.toggle("ytfp-btn--active", Boolean(isThisActive));
      playBtn.textContent = isThisActive ? t("playlistStop", "Stop") : t("playlistPlay", "Play");

      shuffleBtn.classList.toggle("ytfp-btn--active", runtime.shuffle);
      shuffleBtn.setAttribute("aria-pressed", String(runtime.shuffle));
      repeatBtn.classList.toggle("ytfp-btn--active", runtime.repeat);
      repeatBtn.setAttribute("aria-pressed", String(runtime.repeat));

      if (runtime.error) {
        setStatus(t("playlistNavError", "Could not open video. Retry."), () => YTFP.playlists.retry());
      } else if (!status.dataset.flash) {
        setStatus("");
      }

      // Список видео
      list.replaceChildren();
      if (!activePl || activePl.items.length === 0) {
        const empty = pipDocument.createElement("div");
        empty.className = "ytfp-related-empty";
        empty.textContent = !activePl
          ? t("playlistCreateHint", "Create a playlist or add the current video.")
          : t("playlistEmptyItems", "This playlist is empty. Add videos from here or recommendations.");
        list.append(empty);
        return;
      }

      activePl.items.forEach((item, index) => {
        const isCurrent = isThisActive && runtime.currentVideoId === item.videoId;
        const row = pipDocument.createElement("div");
        row.className = `ytfp-related-item ytfp-playlist-item${isCurrent ? " ytfp-playlist-item--current" : ""}`;

        const openButton = pipDocument.createElement("button");
        openButton.type = "button";
        openButton.className = "ytfp-related-open";
        openButton.disabled = runtime.busy;
        const thumb = pipDocument.createElement("img");
        thumb.className = "ytfp-related-thumb";
        thumb.src = `https://i.ytimg.com/vi/${item.videoId}/mqdefault.jpg`;
        thumb.alt = "";
        const title = pipDocument.createElement("span");
        title.className = "ytfp-related-title";
        title.textContent = isCurrent ? `▶ ${item.title}` : item.title;
        openButton.append(thumb, title);
        openButton.addEventListener("click", async () => {
          if (disposed || openButton.disabled) return;
          YTFP.sleepTimer?.resume();
          const ok = await YTFP.playlists.start(activePl.id, item.videoId);
          if (!disposed && ok && onNavigateSuccess) onNavigateSuccess();
        });
        row.append(openButton);

        const actions = pipDocument.createElement("div");
        actions.className = "ytfp-card-actions ytfp-queue-actions";
        for (const [dir, symbol] of [[-1, "↑"], [1, "↓"]]) {
          const moveBtn = pipDocument.createElement("button");
          moveBtn.type = "button";
          moveBtn.className = "ytfp-card-action";
          moveBtn.textContent = symbol;
          const label = dir < 0 ? t("queueMoveUp", "Move up") : t("queueMoveDown", "Move down");
          YTFP.tooltips.attach(moveBtn, `${label}: ${item.title}`);
          moveBtn.disabled = runtime.busy || (dir < 0 ? index === 0 : index === activePl.items.length - 1);
          moveBtn.addEventListener("click", async () => {
            try {
              await YTFP.playlistsStore.moveItem(activePl.id, item.videoId, dir);
              await refresh();
            } catch {
              setStatus(t("optSaveError", "Couldn't save. Try again."));
            }
          });
          actions.append(moveBtn);
        }
        const delBtn = pipDocument.createElement("button");
        delBtn.type = "button";
        delBtn.className = "ytfp-card-action ytfp-queue-remove";
        delBtn.textContent = "×";
        YTFP.tooltips.attach(delBtn, t("playlistRemoveVideo", "Remove from playlist"));
        delBtn.disabled = runtime.busy;
        delBtn.addEventListener("click", async () => {
          try {
            await YTFP.playlistsStore.removeItem(activePl.id, item.videoId);
            await refresh();
          } catch {
            setStatus(t("optSaveError", "Couldn't save. Try again."));
          }
        });
        actions.append(delBtn);
        row.append(actions);
        list.append(row);
      });
    }

    async function refresh() {
      const ticket = ++renderTicket;
      try {
        const [all, savedSelected] = await Promise.all([
          YTFP.playlistsStore.list(),
          YTFP.playlistsStore.getSelectedId()
        ]);
        if (disposed || ticket !== renderTicket) return;
        playlists = all;
        const runtime = YTFP.playlists.getState();
        if (!selectedId || !playlists.some((pl) => pl.id === selectedId)) {
          selectedId =
            (runtime.active && playlists.some((pl) => pl.id === runtime.activePlaylistId) && runtime.activePlaylistId) ||
            (savedSelected && playlists.some((pl) => pl.id === savedSelected) && savedSelected) ||
            playlists[0]?.id ||
            null;
        }
        renderUi();
      } catch {
        if (!disposed && ticket === renderTicket) {
          setStatus(t("historyLoadError", "Could not load local data"), refresh);
        }
      }
    }

    select.addEventListener("change", async () => {
      selectedId = select.value || null;
      closeForms();
      await YTFP.playlistsStore.setSelectedId(selectedId).catch(() => {});
      renderUi();
    });

    createBtn.addEventListener("click", () => {
      openForm("create", "", createBtn);
    });

    renameBtn.addEventListener("click", () => {
      const pl = currentPlaylist();
      if (pl) openForm("rename", pl.name, renameBtn);
    });

    deleteBtn.addEventListener("click", () => {
      const pl = currentPlaylist();
      if (!pl) return;
      closeForms();
      lastTrigger = deleteBtn;
      confirmLabel.textContent = `${t("playlistDeleteConfirm", "Delete playlist?")} «${pl.name}»`;
      confirmBox.hidden = false;
      confirmNo.focus({ preventScroll: true });
    });

    cancelBtn.addEventListener("click", () => closeForms(true));
    confirmNo.addEventListener("click", () => closeForms(true));

    confirmYes.addEventListener("click", async () => {
      const pl = currentPlaylist();
      if (!pl) return;
      confirmYes.disabled = true;
      try {
        await YTFP.playlistsStore.remove(pl.id);
        closeForms(true);
        selectedId = null;
        await refresh();
      } catch {
        setStatus(t("optSaveError", "Couldn't save. Try again."), null, 3000);
      } finally {
        confirmYes.disabled = false;
      }
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const value = nameInput.value.trim();
      if (!value) return;
      saveBtn.disabled = true;
      try {
        if (formMode === "create") {
          const created = await YTFP.playlistsStore.create(value);
          selectedId = created.id;
        } else if (formMode === "rename" && selectedId) {
          await YTFP.playlistsStore.rename(selectedId, value);
        }
        closeForms(true);
        await refresh();
      } catch {
        setStatus(t("optSaveError", "Couldn't save. Try again."), null, 3000);
      } finally {
        saveBtn.disabled = false;
      }
    });

    // Escape внутри формы или подтверждения закрывает форму, не закрывая всю панель.
    form.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeForms(true);
      }
    });
    confirmBox.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeForms(true);
      }
    });

    addCurrentBtn.addEventListener("click", async () => {
      const pl = currentPlaylist();
      const videoId = YTFP.playerApi.getVideoId();
      if (!YTFP.playlistsStore.isValidVideoId(videoId)) return;
      addCurrentBtn.disabled = true;
      try {
        if (pl && pl.items.some((item) => item.videoId === videoId)) {
          await YTFP.playlistsStore.removeItem(pl.id, videoId);
        } else {
          const res = await YTFP.playlists.addCurrentVideo(pl ? pl.id : null);
          if (!res) throw new Error("Save failed");
          if (res.playlist) selectedId = res.playlist.id;
        }
        await refresh();
      } catch {
        setStatus(t("optSaveError", "Couldn't save. Try again."), null, 3000);
        renderUi();
      }
    });

    playBtn.addEventListener("click", async () => {
      const pl = currentPlaylist();
      if (!pl || !pl.items.length) return;
      const runtime = YTFP.playlists.getState();
      if (runtime.active && runtime.activePlaylistId === pl.id) {
        YTFP.playlists.stop();
        return;
      }
      YTFP.sleepTimer?.resume();
      const ok = await YTFP.playlists.start(pl.id);
      if (!disposed && ok && onNavigateSuccess) onNavigateSuccess();
    });

    shuffleBtn.addEventListener("click", () => YTFP.playlists.toggleShuffle());
    repeatBtn.addEventListener("click", () => YTFP.playlists.toggleRepeat());

    const onRuntimeChange = () => {
      if (isPanelOpen() && !root.hidden) refresh();
    };
    const onNavigate = () => {
      if (isPanelOpen() && !root.hidden) renderUi();
    };

    YTFP.playlists.onChange(onRuntimeChange);
    document.addEventListener("yt-navigate-finish", onNavigate);

    function cleanup() {
      disposed = true;
      clearTimeout(flashTimer);
      YTFP.playlists.offChange(onRuntimeChange);
      document.removeEventListener("yt-navigate-finish", onNavigate);
    }

    return { element: root, refresh, cleanup };
  }

  /** Инструмент «В плейлист» для панели на обычной странице YouTube. */
  function buildPageControl(doc) {
    const ui = YTFP.surfaceControls.disclosure(doc, t("playlistsTitle", "Playlists"));
    ui.element.classList.add("ytfp-page-playlists");
    ui.summary.textContent = "≡+";
    ui.summary.setAttribute("aria-label", t("playlistAddVideo", "Add to playlist"));
    ui.summary.title = t("playlistAddVideo", "Add to playlist");

    const list = doc.createElement("div");
    list.className = "ytfp-page-pl-list";
    const status = doc.createElement("span");
    status.setAttribute("role", "status");
    const createForm = doc.createElement("form");
    createForm.className = "ytfp-page-pl-form";
    const input = doc.createElement("input");
    input.type = "text";
    input.maxLength = 100;
    input.placeholder = t("playlistNamePlaceholder", "Playlist name");
    input.setAttribute("aria-label", t("playlistNamePlaceholder", "Playlist name"));
    const createSubmit = doc.createElement("button");
    createSubmit.type = "submit";
    createSubmit.className = "ytfp-btn";
    createSubmit.textContent = "+";
    createSubmit.setAttribute("aria-label", t("playlistCreate", "New playlist"));
    createForm.append(input, createSubmit);
    ui.content.append(list, createForm, status);

    let disposed = false;
    let renderGen = 0;

    async function render(preserveStatus = false) {
      if (disposed) return;
      const ticket = ++renderGen;
      if (!preserveStatus) status.textContent = "";
      const videoId = YTFP.playerApi.getVideoId();
      try {
        const all = await YTFP.playlistsStore.list();
        if (disposed || ticket !== renderGen) return;
        list.replaceChildren();
        if (!all.length) {
          const quickBtn = YTFP.surfaceControls.button(
            doc,
            t("playlistAddCurrent", "+ Current video"),
            async () => {
              quickBtn.disabled = true;
              try {
                const res = await YTFP.playlists.addCurrentVideo();
                status.textContent = res ? t("playlistAdded", "Added to playlist") : t("optSaveError", "Couldn't save. Try again.");
                render(true);
              } finally {
                if (!disposed && quickBtn.isConnected) quickBtn.disabled = false;
              }
            }
          );
          list.append(quickBtn);
          return;
        }
        for (const pl of all) {
          const has = Boolean(videoId && pl.items.some((i) => i.videoId === videoId));
          const btn = YTFP.surfaceControls.button(
            doc,
            `${has ? "✓ " : "+ "}${pl.name} (${pl.items.length})`,
            async () => {
              if (!YTFP.playlistsStore.isValidVideoId(videoId)) return;
              btn.disabled = true;
              try {
                if (has) {
                  await YTFP.playlistsStore.removeItem(pl.id, videoId);
                } else {
                  const res = await YTFP.playlists.addCurrentVideo(pl.id);
                  if (!res) throw new Error("Save failed");
                }
                await YTFP.playlistsStore.setSelectedId(pl.id).catch(() => {});
                status.textContent = has ? "" : t("playlistAdded", "Added to playlist");
                render(true);
              } catch {
                status.textContent = t("optSaveError", "Couldn't save. Try again.");
                btn.disabled = false;
              }
            }
          );
          btn.setAttribute("aria-pressed", String(has));
          list.append(btn);
        }
      } catch {
        if (!disposed && ticket === renderGen) {
          status.textContent = t("historyLoadError", "Could not load local data");
        }
      }
    }

    createForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      createSubmit.disabled = true;
      try {
        const created = await YTFP.playlistsStore.create(name);
        input.value = "";
        await YTFP.playlists.addCurrentVideo(created.id);
        status.textContent = t("playlistAdded", "Added to playlist");
        render(true);
      } catch {
        status.textContent = t("optSaveError", "Couldn't save. Try again.");
      } finally {
        createSubmit.disabled = false;
      }
    });

    ui.element.addEventListener("toggle", () => {
      if (ui.element.open) render();
    });

    return {
      element: ui.element,
      cleanup() {
        disposed = true;
        ui.cleanup();
      }
    };
  }

  return { build, buildMenuButton, buildPageControl };
})();
