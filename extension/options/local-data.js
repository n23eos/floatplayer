"use strict";
(() => {
  const t = (key, fallback) => chrome.i18n.getMessage(key) || fallback;
  const status = document.getElementById("localDataStatus");
  const list = document.getElementById("channelProfiles");
  const playlistsSummary = document.getElementById("playlistsSummary");
  const exportBtn = document.getElementById("exportPlaylists");
  const importBtn = document.getElementById("importPlaylists");
  const importFile = document.getElementById("importPlaylistsFile");
  const clearPlaylistsBtn = document.getElementById("clearPlaylists");

  let generation = 0;
  let playlistGen = 0;
  let hasPlaylists = false;

  function notify(text, kind = "ok") {
    status.textContent = text;
    document.dispatchEvent(new CustomEvent("ytfp-options-toast", { detail: { text, kind } }));
  }

  async function render() {
    const ticket = ++generation;
    try {
      const profiles = await YTFP.localRecords.profiles();
      if (ticket !== generation) return;
      list.replaceChildren();
      if (!profiles.length) list.textContent = t("profilesEmpty", "No saved channel profiles");
      for (const profile of profiles.sort((a, b) => a.title.localeCompare(b.title))) {
        const row = document.createElement("div"); row.className = "row";
        const title = document.createElement("span"); title.textContent = `${profile.title} · ${profile.speed}× · ${profile.volume}%`;
        const remove = document.createElement("button"); remove.type = "button"; remove.className = "action-btn"; remove.textContent = t("profileDelete", "Delete");
        remove.setAttribute("aria-label", `${remove.textContent}: ${profile.title}`);
        remove.onclick = async () => {
          remove.disabled = true;
          try { await YTFP.localRecords.removeProfile(profile.id); status.textContent = ""; await render(); }
          catch { notify(t("optSaveError", "Could not save"), "error"); remove.disabled = false; }
        };
        row.append(title, remove); list.append(row);
      }
    } catch { status.textContent = t("historyLoadError", "Could not load local data"); }
  }

  async function renderPlaylistsSummary() {
    if (!playlistsSummary || !YTFP.playlistsStore) return;
    const ticket = ++playlistGen;
    try {
      const playlists = await YTFP.playlistsStore.list();
      if (ticket !== playlistGen) return;
      hasPlaylists = playlists.length > 0;
      const totalVideos = playlists.reduce((sum, pl) => sum + pl.items.length, 0);
      if (!playlists.length) {
        playlistsSummary.textContent = t("playlistsEmptySummary", "No saved playlists");
      } else {
        playlistsSummary.textContent = `${t("playlistsTitle", "Playlists")}: ${playlists.length} · ${t("playlistsVideosCount", "Videos")}: ${totalVideos}`;
      }
      if (exportBtn) exportBtn.disabled = !hasPlaylists;
      if (clearPlaylistsBtn) clearPlaylistsBtn.disabled = !hasPlaylists;
    } catch {
      if (ticket === playlistGen) {
        playlistsSummary.textContent = t("historyLoadError", "Could not load local data");
        if (exportBtn) exportBtn.disabled = !hasPlaylists;
        if (clearPlaylistsBtn) clearPlaylistsBtn.disabled = !hasPlaylists;
      }
    }
  }

  document.getElementById("clearShortsHistory").onclick = async (event) => {
    const btn = event.currentTarget;
    btn.disabled = true;
    try { await YTFP.localRecords.clearVisits(); notify(t("historyCleared", "History cleared")); }
    catch { notify(t("optSaveError", "Could not save"), "error"); }
    finally { btn.disabled = false; }
  };

  if (exportBtn && YTFP.playlistsStore) {
    exportBtn.onclick = async () => {
      exportBtn.disabled = true;
      try {
        const data = await YTFP.playlistsStore.exportData();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `floatplayer-playlists-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        notify(t("playlistsExported", "Playlists exported"));
      } catch {
        notify(t("optSaveError", "Couldn't save. Try again."), "error");
      } finally {
        renderPlaylistsSummary();
      }
    };
  }

  if (importBtn && importFile && YTFP.playlistsStore) {
    importBtn.onclick = () => importFile.click();
    importFile.onchange = async () => {
      const file = importFile.files && importFile.files[0];
      importFile.value = "";
      if (!file) return;
      importBtn.disabled = true;
      try {
        const text = await file.text();
        const result = await YTFP.playlistsStore.importData(text);
        if (result.importedCount > 0) {
          notify(`${t("playlistsImported", "Imported playlists")}: ${result.importedCount}`);
        } else {
          notify(t("playlistsImportEmpty", "No valid playlists found in file"), "error");
        }
        await renderPlaylistsSummary();
      } catch {
        notify(t("playlistsImportError", "Could not import file. Check JSON format."), "error");
      } finally {
        importBtn.disabled = false;
      }
    };
  }

  if (clearPlaylistsBtn && YTFP.playlistsStore) {
    clearPlaylistsBtn.onclick = async () => {
      clearPlaylistsBtn.disabled = true;
      try {
        await YTFP.playlistsStore.clearAll();
        notify(t("playlistsCleared", "Playlists cleared"));
        await renderPlaylistsSummary();
      } catch {
        notify(t("optSaveError", "Couldn't save. Try again."), "error");
        renderPlaylistsSummary();
      }
    };
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const keys = Object.keys(changes);
    if (keys.some((key) => key.startsWith("channelProfile:"))) render();
    if (YTFP.playlistsStore && keys.some((key) => key.startsWith(YTFP.playlistsStore.PREFIX) || key === YTFP.playlistsStore.META_KEY)) {
      renderPlaylistsSummary();
    }
  });

  render();
  renderPlaylistsSummary();
})();
