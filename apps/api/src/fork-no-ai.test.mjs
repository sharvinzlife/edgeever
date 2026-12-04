import { describe, expect, test } from "bun:test";
import { Hono } from "hono";
import { decryptAiCredential, resolvePrimaryAiCredentialEncryptionKey } from "./ai-service.ts";
import { decryptSecret, encryptSecret } from "./secret-encryption.ts";
import { isForkNoAiPath, registerForkNoAi } from "./fork-no-ai.ts";

const canonicalNoAiPaths = [
  "/api/v1/ai/generate/prepare",
  "/api/v1/ai/tag-suggestions/prepare",
  "/api/v1/plugins/ai/generate/prepare",
  "/api/v1/companion/discovery/check/prepare",
  "/api/v1/ai/infographic-agent/prepare",
  "/api/v1/ai/video-outline/prepare",
  "/api/v1/ai/providers/prv_x/direct-credential",
  "/api/v1/ai/transcription-providers/prv_x/direct-credential",
  "/api/v1/ai/provider-relay",
];

const allowedPaths = [
  "/api/v1/ai/settings",
  "/api/v1/ai/transcription-settings",
  "/api/v1/memos",
  "/api/v1/ai/providers",
  "/api/v1/companion/discovery/check",
];

describe("fork no-AI path matcher", () => {
  test("matches the paths that hand out a provider key", () => {
    for (const path of canonicalNoAiPaths) {
      expect(isForkNoAiPath(path)).toBe(true);
    }
  });

  test("normalises case, duplicate slashes, trailing slashes and newlines", () => {
    for (const path of [
      "/api/v1/ai/provider-relay/",
      "/API/v1/ai/generate/prepare",
      "/api/v1//ai/video-outline/prepare",
      "/api/v1/ai/x\n/prepare",
    ]) {
      expect(isForkNoAiPath(path)).toBe(true);
    }
  });

  test("leaves ordinary AI and memo paths alone", () => {
    for (const path of allowedPaths) {
      expect(isForkNoAiPath(path)).toBe(false);
    }
  });
});

describe("fork no-AI middleware", () => {
  const createApp = () => {
    const app = new Hono();
    registerForkNoAi(app);
    app.all("*", (c) => c.json({ reached: true }));
    return app;
  };

  test("answers 404 ai_disabled without reaching the handler", async () => {
    const app = createApp();
    for (const path of canonicalNoAiPaths) {
      const response = await app.request(path, { method: "POST" });
      expect(response.status).toBe(404);
      const body = await response.json();
      expect(body.error.code).toBe("ai_disabled");
      expect(body).not.toHaveProperty("reached");
    }
  });

  test("lets allowed paths through", async () => {
    const app = createApp();
    for (const path of allowedPaths) {
      const response = await app.request(path, { method: "POST" });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ reached: true });
    }
  });
});

describe("fork no-AI choke point", () => {
  test("decryption is refused even when the key would decrypt", async () => {
    const environment = { EDGE_EVER_AUTH_PASSWORD: "x".repeat(32) };
    const key = resolvePrimaryAiCredentialEncryptionKey(environment);
    const encrypted = await encryptSecret("sk-test-123", key);
    await expect(decryptSecret(encrypted, key)).resolves.toBe("sk-test-123");

    const rejection = await decryptAiCredential(encrypted, environment).then(
      () => null,
      (error) => error,
    );
    expect(rejection?.code).toBe("ai_disabled");
    expect(rejection?.status).toBe(404);
  });
});
