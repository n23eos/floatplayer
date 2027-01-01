"use strict";

var YTFP = globalThis.YTFP || (globalThis.YTFP = {});

// Локальное хранилище персональных плейлистов в chrome.storage.local.
// Каждый плейлист хранится под собственным ключом playlist:<id>, чтобы
// редактирование разных списков из разных вкладок не затирало друг друга.
YTFP.playlistsStore = (() => {
  const PREFIX = "playlist:";
  const META_KEY = "playlistMeta";
  const MAX_PLAYLISTS = 50;
  const MAX_ITEMS = 500;
  const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
  const PLAYLIST_ID_RE = /^pl_[a-z0-9_-]{4,48}$/;

  let opQueue = Promise.resolve();
  function enqueue(fn) {
    const next = opQueue.catch(() => {}).then(fn);
    opQueue = next.catch(() => {});
    return next;
  }

  function cleanText(value, max) {
    return typeof value === "string" ? value.trim().slice(0, max) : "";
  }

  function isValidVideoId(value) {
    return typeof value === "string" && VIDEO_ID_RE.test(value);
  }

  function isValidPlaylistId(value) {
    return typeof value === "string" && PLAYLIST_ID_RE.test(value);
  }

  function normalizeItem(raw) {
    if (!raw || !isValidVideoId(raw.videoId)) return null;
    const title = cleanText(raw.title, 300) || raw.videoId;
    const channel = cleanText(raw.channel, 120);
    const addedAt = Number.isFinite(raw.addedAt) ? raw.addedAt : Date.now();
    return channel
      ? { videoId: raw.videoId, title, channel, addedAt }
      : { videoId: raw.videoId, title, addedAt };
  }

  function normalizePlaylist(raw) {
    if (!raw || !isValidPlaylistId(raw.id)) return null;
    const name = cleanText(raw.name, 100);
    if (!name) return null;
    const seen = new Set();
    const items = [];
    if (Array.isArray(raw.items)) {
      for (const entry of raw.items) {
        if (items.length >= MAX_ITEMS) break;
        const normalized = normalizeItem(entry);
        if (!normalized || seen.has(normalized.videoId)) continue;
        seen.add(normalized.videoId);
        items.push(normalized);
      }
    }
    const createdAt = Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now();
    const updatedAt = Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt;
    return { id: raw.id, name, items, createdAt, updatedAt };
  }

  function makeId() {
    const rand = Math.random().toString(36).slice(2, 10);
    return `pl_${Date.now().toString(36)}_${rand}`;
  }

  async function list() {
    const all = await chrome.storage.local.get(null);
    const playlists = [];
    for (const [key, value] of Object.entries(all || {})) {
      if (!key.startsWith(PREFIX)) continue;
      const normalized = normalizePlaylist(value);
      if (normalized && key === PREFIX + normalized.id) {
        playlists.push(normalized);
      }
    }
    return playlists
      .sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name))
      .slice(0, MAX_PLAYLISTS);
  }

  async function get(id) {
    if (!isValidPlaylistId(id)) return null;
    const key = PREFIX + id;
    const stored = await chrome.storage.local.get(key);
    const normalized = normalizePlaylist(stored && stored[key]);
    return normalized && normalized.id === id ? normalized : null;
  }

  async function getSelectedId() {
    const stored = await chrome.storage.local.get(META_KEY);
    const id = stored?.[META_KEY]?.selectedId;
    return isValidPlaylistId(id) ? id : null;
  }

  async function setSelectedIdInternal(id) {
    const selectedId = isValidPlaylistId(id) ? id : null;
    await chrome.storage.local.set({ [META_KEY]: { selectedId } });
    return selectedId;
  }

  function setSelectedId(id) {
    return enqueue(() => setSelectedIdInternal(id));
  }

  async function createInternal(name) {
    const cleanName = cleanText(name, 100);
    if (!cleanName) throw new Error("Playlist name is required");
    const existing = await list();
    if (existing.length >= MAX_PLAYLISTS) {
      throw new Error("Playlist limit reached");
    }
    const now = Date.now();
    const playlist = {
      id: makeId(),
      name: cleanName,
      items: [],
      createdAt: now,
      updatedAt: now
    };
    await chrome.storage.local.set({
      [PREFIX + playlist.id]: playlist,
      [META_KEY]: { selectedId: playlist.id }
    });
    return playlist;
  }

  function create(name) {
    return enqueue(() => createInternal(name));
  }

  function rename(id, name) {
    return enqueue(async () => {
      const cleanName = cleanText(name, 100);
      if (!cleanName) throw new Error("Playlist name is required");
      const playlist = await get(id);
      if (!playlist) return null;
      const updated = { ...playlist, name: cleanName, updatedAt: Date.now() };
      await chrome.storage.local.set({ [PREFIX + updated.id]: updated });
      return updated;
    });
  }

  function remove(id) {
    return enqueue(async () => {
      if (!isValidPlaylistId(id)) return false;
      await chrome.storage.local.remove(PREFIX + id);
      const selected = await getSelectedId();
      if (selected === id) {
        const remaining = await list();
        await setSelectedIdInternal(remaining[0]?.id || null);
      }
      return true;
    });
  }

  function clearAll() {
    return enqueue(async () => {
      const all = await chrome.storage.local.get(null);
      const keys = Object.keys(all || {}).filter(
        (key) => key.startsWith(PREFIX) || key === META_KEY
      );
      if (keys.length) {
        await chrome.storage.local.remove(keys);
      }
    });
  }

  async function ensureTarget(playlistId, defaultName = "My playlist") {
    if (playlistId) {
      const explicit = await get(playlistId);
      if (explicit) return explicit;
    }
    const selectedId = await getSelectedId();
    if (selectedId) {
      const selected = await get(selectedId);
      if (selected) return selected;
    }
    const all = await list();
    if (all.length > 0) {
      await setSelectedIdInternal(all[0].id);
      return all[0];
    }
    return createInternal(defaultName);
  }

  function addItem(playlistId, rawItem, defaultName = "My playlist") {
    return enqueue(async () => {
      const item = normalizeItem(rawItem);
      if (!item) throw new Error("Invalid video item");
      const playlist = await ensureTarget(playlistId, defaultName);
      if (playlist.items.some((entry) => entry.videoId === item.videoId)) {
        return { added: false, duplicate: true, playlist };
      }
      if (playlist.items.length >= MAX_ITEMS) {
        throw new Error("Playlist item limit reached");
      }
      const updated = {
        ...playlist,
        items: [...playlist.items, item],
        updatedAt: Date.now()
      };
      await chrome.storage.local.set({ [PREFIX + updated.id]: updated });
      return { added: true, duplicate: false, playlist: updated };
    });
  }

  function removeItem(playlistId, videoId) {
    return enqueue(async () => {
      if (!isValidVideoId(videoId)) return null;
      const playlist = await get(playlistId);
      if (!playlist) return null;
      const nextItems = playlist.items.filter((entry) => entry.videoId !== videoId);
      if (nextItems.length === playlist.items.length) return playlist;
      const updated = { ...playlist, items: nextItems, updatedAt: Date.now() };
      await chrome.storage.local.set({ [PREFIX + updated.id]: updated });
      return updated;
    });
  }

  function moveItem(playlistId, videoId, direction) {
    return enqueue(async () => {
      const playlist = await get(playlistId);
      if (!playlist) return null;
      const index = playlist.items.findIndex((entry) => entry.videoId === videoId);
      const target = index + (direction < 0 ? -1 : 1);
      if (index < 0 || target < 0 || target >= playlist.items.length) return playlist;
      const items = [...playlist.items];
      [items[index], items[target]] = [items[target], items[index]];
      const updated = { ...playlist, items, updatedAt: Date.now() };
      await chrome.storage.local.set({ [PREFIX + updated.id]: updated });
      return updated;
    });
  }

  async function exportData() {
    const playlists = await list();
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      playlists: playlists.map(({ name, items, createdAt }) => ({
        name,
        createdAt,
        items: items.map(({ videoId, title, channel, addedAt }) =>
          channel ? { videoId, title, channel, addedAt } : { videoId, title, addedAt }
        )
      }))
    };
  }

  function importData(source) {
    return enqueue(async () => {
      let parsed = source;
      if (typeof source === "string") {
        try {
          parsed = JSON.parse(source);
        } catch {
          throw new Error("Invalid JSON");
        }
      }
      const entries = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.playlists)
          ? parsed.playlists
          : null;
      if (!entries) throw new Error("Invalid playlists format");

      const existing = await list();
      let slots = MAX_PLAYLISTS - existing.length;
      let importedCount = 0;
      let skippedCount = 0;
      const toWrite = {};
      let firstImportedId = null;

      for (const raw of entries) {
        if (slots <= 0) {
          skippedCount += 1;
          continue;
        }
        const name = cleanText(raw?.name, 100);
        if (!name) {
          skippedCount += 1;
          continue;
        }
        const candidate = normalizePlaylist({
          id: makeId(),
          name,
          items: Array.isArray(raw.items) ? raw.items : [],
          createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now() + importedCount,
          updatedAt: Date.now()
        });
        if (!candidate) {
          skippedCount += 1;
          continue;
        }
        toWrite[PREFIX + candidate.id] = candidate;
        if (!firstImportedId) firstImportedId = candidate.id;
        importedCount += 1;
        slots -= 1;
      }

      if (importedCount > 0) {
        if (existing.length === 0 && firstImportedId) {
          toWrite[META_KEY] = { selectedId: firstImportedId };
        }
        await chrome.storage.local.set(toWrite);
      }
      return { importedCount, skippedCount };
    });
  }

  return {
    PREFIX,
    META_KEY,
    MAX_PLAYLISTS,
    MAX_ITEMS,
    isValidVideoId,
    isValidPlaylistId,
    list,
    get,
    getSelectedId,
    setSelectedId,
    create,
    rename,
    remove,
    clearAll,
    addItem,
    removeItem,
    moveItem,
    exportData,
    importData
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = YTFP.playlistsStore;
}
