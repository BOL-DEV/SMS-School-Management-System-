import { Router } from "express";
import {
  changePasswordRequestSchema,
  loginRequestSchema,
  updateOwnProfileSchema,
  uploadImageAssetSchema,
} from "@bolxolve/contracts";
import {
  authenticateSession,
  requireCsrf,
  type AuthenticatedRequest,
} from "../../middleware/auth.js";
import { clearSessionCookies, setSessionCookies } from "../../security/cookies.js";
import { extractEffectiveRequestHost } from "../../security/host.js";
import { passwordChangeRateLimiter } from "../../security/rate-limit.js";
import { checkUsernameAvailability } from "../../security/username.js";
import type { PlatformModuleDefinition } from "../_shared/create-stub-module.js";
import {
  changeOwnPassword,
  clearOwnProfileSignature,
  loginWithPassword,
  revokeAllAccountSessions,
  revokeSingleSession,
  updateOwnProfile,
  uploadOwnProfileAvatar,
  uploadOwnProfileSignature,
} from "./auth.service.js";

const router = Router();

router.post("/login", async (req, res, next) => {
  try {
    const input = loginRequestSchema.parse(req.body);
    const clientIp = req.ip || "unknown";
    const hostHeader = extractEffectiveRequestHost(req);
    const result = await loginWithPassword(input, clientIp, hostHeader);
    setSessionCookies(res, result.sessionToken, result.csrfToken, result.expiresAt);
    res.status(200).json(result.response);
  } catch (error) {
    next(error);
  }
});

router.get("/me", authenticateSession, (req, res) => {
  const authReq = req as AuthenticatedRequest;
  res.status(200).json({ account: authReq.auth!.account });
});

router.get("/username-available", authenticateSession, async (req, res, next) => {
  try {
    const raw = String(req.query.username ?? "");
    const excludeAccountId =
      typeof req.query.excludeAccountId === "string" && req.query.excludeAccountId.trim()
        ? req.query.excludeAccountId.trim()
        : undefined;
    const result = await checkUsernameAvailability(raw, excludeAccountId);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

router.patch("/profile", authenticateSession, requireCsrf, async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const input = updateOwnProfileSchema.parse(req.body);
    const account = await updateOwnProfile(authReq.auth!.account, input, req.ip);
    res.status(200).json({ account });
  } catch (error) {
    next(error);
  }
});

router.post("/profile/avatar", authenticateSession, requireCsrf, async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const input = uploadImageAssetSchema.parse(req.body);
    const result = await uploadOwnProfileAvatar(authReq.auth!.account, input, req.ip);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

router.post("/profile/signature", authenticateSession, requireCsrf, async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const input = uploadImageAssetSchema.parse(req.body);
    const result = await uploadOwnProfileSignature(authReq.auth!.account, input, req.ip);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

router.delete("/profile/signature", authenticateSession, requireCsrf, async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    const result = await clearOwnProfileSignature(authReq.auth!.account, req.ip);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
});

router.post(
  "/change-password",
  authenticateSession,
  requireCsrf,
  async (req, res, next) => {
    try {
      const authReq = req as AuthenticatedRequest;
      passwordChangeRateLimiter.assertAllowed(
        authReq.auth!.account.id,
        10,
        15 * 60 * 1000,
        "Too many password change attempts. Please wait and try again.",
      );
      const input = changePasswordRequestSchema.parse(req.body);
      const result = await changeOwnPassword(authReq.auth!.account.id, input);
      setSessionCookies(res, result.sessionToken, result.csrfToken, result.expiresAt);
      res.status(200).json(result.response);
    } catch (error) {
      next(error);
    }
  },
);

router.post("/logout", authenticateSession, requireCsrf, async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    await revokeSingleSession(authReq.auth!.sessionId);
    clearSessionCookies(res);
    res.status(200).json({ loggedOut: true });
  } catch (error) {
    next(error);
  }
});

router.post("/logout-all", authenticateSession, requireCsrf, async (req, res, next) => {
  try {
    const authReq = req as AuthenticatedRequest;
    await revokeAllAccountSessions(authReq.auth!.account.id);
    clearSessionCookies(res);
    res.status(200).json({ loggedOutAll: true });
  } catch (error) {
    next(error);
  }
});

export const authModule: PlatformModuleDefinition = {
  name: "auth",
  basePath: "/auth",
  responsibility: "Login, server-managed sessions, logout, password rotation",
  router,
};
