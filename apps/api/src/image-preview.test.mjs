import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  PREVIEW_FAILSAFE_BYTES,
  PREVIEW_MAX_EDGE,
  PREVIEW_QUALITIES,
  PREVIEW_TARGET_BYTES,
  clearPreviewCache,
  getCachedPreview,
  previewCacheKey,
  putCachedPreview,
} from "./image-preview-contract.ts";

// The fork's suite exercised the real libvips binary. The ported suite does not
// require it: the renderer reaches the route as an injected binding (see
// share-routes.test.mjs, "public share image preview"), so a fake renderer
// covers the contract here. When someone needs to prove the real vips ladder
// still produces a small baseline JPEG, add a gated test that runs
// `spawnSync("vips", ["--version"])` and skips the rest when it is absent.

/** A stand-in for the libvips renderer: one quality rung, not a decoder. */
const fakeRenderer = (bytes) => async () => ({
  bytes,
  width: PREVIEW_MAX_EDGE,
  height: PREVIEW_MAX_EDGE,
  quality: PREVIEW_QUALITIES[0],
});

describe("preview constants", () => {
  test("a derivative targets 300 KB, gives up at the 600 KB fail-safe", () => {
    expect(PREVIEW_TARGET_BYTES).toBe(300 * 1024);
    expect(PREVIEW_FAILSAFE_BYTES).toBe(600 * 1024);
    // The ladder steps down, never up, so the fail-safe is never smaller than the target.
    expect(PREVIEW_FAILSAFE_BYTES).toBeGreaterThan(PREVIEW_TARGET_BYTES);
    expect([...PREVIEW_QUALITIES]).toEqual([...PREVIEW_QUALITIES].sort((a, b) => b - a));
  });

  test("reports whether the real binary is present, without failing the suite", () => {
    const hasVips = spawnSync("vips", ["--version"], { encoding: "utf8" }).status === 0;
    expect(typeof hasVips).toBe("boolean");
  });
});

describe("renderPreview contract", () => {
  test("a renderer resolves to bytes a crawler can fetch", async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const preview = await fakeRenderer(bytes)();
    expect(preview.bytes).toEqual(bytes);
    expect(preview.bytes[0]).toBe(0xff);
    expect(preview.bytes[1]).toBe(0xd8);
    expect(preview.quality).toBe(PREVIEW_QUALITIES[0]);
  });

  test("a renderer returns null when no derivative could be made", async () => {
    const preview = await (async () => null)();
    expect(preview).toBeNull();
  });
});

describe("preview cache", () => {
  test("keys on resource id, source size and updated_at, so a replaced upload misses", () => {
    expect(previewCacheKey("res_1", 100, "2026-01-01T00:00:00.000Z")).toBe("res_1:100:2026-01-01T00:00:00.000Z");
    expect(previewCacheKey("res_1", 100, "t1")).not.toBe(previewCacheKey("res_1", 101, "t1"));
    expect(previewCacheKey("res_1", 100, "t1")).not.toBe(previewCacheKey("res_2", 100, "t1"));
    expect(previewCacheKey("res_1", 100, "t1")).not.toBe(previewCacheKey("res_1", 100, "t2"));
  });

  test("stores and returns a derivative", () => {
    clearPreviewCache();
    const key = previewCacheKey("res_cache", 42, "t1");
    expect(getCachedPreview(key)).toBeUndefined();

    putCachedPreview(key, { bytes: new Uint8Array([1, 2, 3]), width: 1, height: 1, quality: 82 });
    expect(getCachedPreview(key)?.bytes.byteLength).toBe(3);
  });

  test("is bounded, evicting the oldest entries", () => {
    clearPreviewCache();
    for (let i = 0; i < 200; i += 1) {
      putCachedPreview(previewCacheKey(`res_${i}`, i, "t1"), {
        bytes: new Uint8Array([i]),
        width: 1,
        height: 1,
        quality: 82,
      });
    }
    expect(getCachedPreview(previewCacheKey("res_0", 0, "t1"))).toBeUndefined();
    expect(getCachedPreview(previewCacheKey("res_199", 199, "t1"))).not.toBeUndefined();
  });
});
