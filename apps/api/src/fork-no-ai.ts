import type { Context, Hono, Next } from "hono";
import type { AppEnv } from "./api-context";
import { AppError } from "./app-error";
import { apiError } from "./http-errors";

// Fork policy (sharvinzlife/edgeever, research #112): this server runs without AI. Upstream v2 hands the
// decrypted provider key to clients; here no key is ever decrypted, so no route can return one.
export const FORK_NO_AI = true;

const NO_AI_PATH =
  /^\/api\/v1\/(?:ai|plugins\/ai|companion)(?:\/.*)?\/(?:prepare|direct-credential)\/?$|^\/api\/v1\/ai\/provider-relay\/?$/is;

export const isForkNoAiPath = (path: string) => NO_AI_PATH.test(path.replace(/\/{2,}/g, "/"));

export const forkNoAiError = () => new AppError("ai_disabled", "AI is turned off on this server.", 404);

export const registerForkNoAi = (app: Hono<AppEnv>) => {
  app.use("/api/v1/*", async (c: Context<AppEnv>, next: Next) => {
    if (FORK_NO_AI && isForkNoAiPath(c.req.path)) {
      return apiError(c, "ai_disabled", "AI is turned off on this server.", 404);
    }
    await next();
  });
};
