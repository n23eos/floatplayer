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
          catch { status.textContent = t("optSaveError", "Could not save"); remove.disabled = false; }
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
      const totalVideos = playlists.reduce((sum, pl) => sum + pl.items.length, 0);
      if (!playlists.length) {
        playlistsSummary.textContent = t("playlistsEmptySummary", "No saved playlists");
      } else {
        playlistsSummary.textContent = `${t("playlistsTitle", "Playlists")}: ${playlists.length} · ${t("playlistsVideosCount", "Videos")}: ${totalVideos}`;
      }
      if (exportBtn) exportBtn.disabled = playlists.length === 0;
      if (clearPlaylistsBtn) clearPlaylistsBtn.disabled = playlists.length === 0;
    } catch {
      if (ticket === playlistGen) {
        playlistsSummary.textContent = t("historyLoadError", "Could not load local data");
      }
    }
  }

  document.getElementById("clearShortsHistory").onclick = async (event) => {
    event.currentTarget.disabled = true;
    try { await YTFP.localRecords.clearVisits(); status.textContent = t("historyCleared", "History cleared"); }
    catch { status.textContent = t("optSaveError", "Could not save"); }
    finally { document.getElementById("clearShortsHistory").disabled = false; }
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
        status.textContent = t("playlistsExported", "Playlists exported");
      } catch {
        status.textContent = t("optSaveError", "Couldn't save. Try again.");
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
        status.textContent = result.importedCount > 0
          ? `${t("playlistsImported", "Imported playlists")}: ${result.importedCount}`
          : t("playlistsImportEmpty", "No valid playlists found in file");
        await renderPlaylistsSummary();
      } catch {
        status.textContent = t("playlistsImportError", "Could not import file. Check JSON format.");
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
        status.textContent = t("playlistsCleared", "Playlists cleared");
        await renderPlaylistsSummary();
      } catch {
        status.textContent = t("optSaveError", "Couldn't save. Try again.");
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
