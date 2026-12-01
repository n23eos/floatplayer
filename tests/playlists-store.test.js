import { describe, test, expect, beforeEach, vi } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

function makeLocalStorage() {
  const data = {};
  globalThis.chrome = {
    storage: {
      local: {
        get: vi.fn(async (key) => {
          if (key === null) return { ...data };
          if (typeof key === "string") return key in data ? { [key]: data[key] } : {};
          return { ...data };
        }),
        set: vi.fn(async (values) => Object.assign(data, values)),
        remove: vi.fn(async (keys) => {
          for (const k of Array.isArray(keys) ? keys : [keys]) delete data[k];
        })
      }
    }
  };
  return data;
}

const store = require("../extension/shared/playlists-store.js");

describe("playlistsStore", () => {
  let raw;
  beforeEach(() => {
    raw = makeLocalStorage();
  });

  test("creates, renames, lists, and removes playlists using separate storage keys", async () => {
    const first = await store.create("  Focus music  ");
    const second = await store.create("Tech talks");
    expect(first.name).toBe("Focus music");
    expect(Object.keys(raw)).toContain(store.PREFIX + first.id);
    expect(Object.keys(raw)).toContain(store.PREFIX + second.id);
    expect(await store.getSelectedId()).toBe(second.id);

    const renamed = await store.rename(first.id, "Deep focus");
    expect(renamed.name).toBe("Deep focus");

    const listed = await store.list();
    expect(listed.map((p) => p.name)).toEqual(["Deep focus", "Tech talks"]);

    await store.remove(second.id);
    expect(await store.get(second.id)).toBeNull();
    expect(await store.getSelectedId()).toBe(first.id);
  });

  test("auto-creates a default playlist on addItem, prevents duplicates, reorders and removes items", async () => {
    const firstAdd = await store.addItem(
      null,
      { videoId: "AAAAAAAAAAA", title: "First video" },
      "Мой плейлист"
    );
    expect(firstAdd.added).toBe(true);
    expect(firstAdd.duplicate).toBe(false);
    expect(firstAdd.playlist.name).toBe("Мой плейлист");

    const dup = await store.addItem(firstAdd.playlist.id, {
      videoId: "AAAAAAAAAAA",
      title: "Duplicate title"
    });
    expect(dup.added).toBe(false);
    expect(dup.duplicate).toBe(true);
    expect(dup.playlist.items).toHaveLength(1);

    await store.addItem(firstAdd.playlist.id, { videoId: "BBBBBBBBBBB", title: "Second" });
    const moved = await store.moveItem(firstAdd.playlist.id, "BBBBBBBBBBB", -1);
    expect(moved.items.map((i) => i.videoId)).toEqual(["BBBBBBBBBBB", "AAAAAAAAAAA"]);

    const afterRemove = await store.removeItem(firstAdd.playlist.id, "BBBBBBBBBBB");
    expect(afterRemove.items.map((i) => i.videoId)).toEqual(["AAAAAAAAAAA"]);
  });

  test("ignores corrupted storage records and rejects invalid video IDs", async () => {
    raw["playlist:pl_bad_1"] = { id: "pl_other_1", name: "Mismatch", items: [] };
    raw["playlist:pl_valid1"] = {
      id: "pl_valid1",
      name: "Valid",
      items: [
        { videoId: "bad-id", title: "Nope" },
        { videoId: "CCCCCCCCCCC", title: "Good" },
        { videoId: "CCCCCCCCCCC", title: "Dup" }
      ],
      createdAt: 10,
      updatedAt: 10
    };
    const listed = await store.list();
    expect(listed).toHaveLength(1);
    expect(listed[0].items.map((i) => i.videoId)).toEqual(["CCCCCCCCCCC"]);

    await expect(store.addItem("pl_valid1", { videoId: "short", title: "Bad" })).rejects.toThrow();
  });

  test("exports and imports valid JSON without losing existing playlists, and rejects invalid JSON", async () => {
    const pl = await store.create("Original");
    await store.addItem(pl.id, { videoId: "AAAAAAAAAAA", title: "Clip A" });
    const exported = await store.exportData();
    expect(exported.version).toBe(1);
    expect(exported.playlists).toHaveLength(1);

    const res = await store.importData(JSON.stringify({
      version: 1,
      playlists: [
        { name: "Imported", items: [{ videoId: "BBBBBBBBBBB", title: "Clip B" }] },
        { name: "   ", items: [] }
      ]
    }));
    expect(res).toEqual({ importedCount: 1, skippedCount: 1 });
    expect((await store.list()).map((p) => p.name)).toEqual(["Original", "Imported"]);

    await expect(store.importData("{not json")).rejects.toThrow("Invalid JSON");
    await expect(store.importData(JSON.stringify({ wrong: true }))).rejects.toThrow();

    await store.clearAll();
    expect(await store.list()).toEqual([]);
  });
});
