import { Router, type NextFunction, type Request, type Response } from "express";
import { LoginRequestSchema, SignupRequestSchema } from "@krikbuzz/shared";
import { requireAuth, type AuthenticatedRequest } from "../../middleware/auth.js";
import { createRateLimiter } from "../../middleware/rateLimit.js";
import * as authService from "./auth.service.js";

export const authRouter: Router = Router();

const authRateLimiter = createRateLimiter({
  keyPrefix: "auth",
  maxRequests: 20,
  windowSeconds: 60,
});

authRouter.post(
  "/signup",
  authRateLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = SignupRequestSchema.parse(req.body);
      const result = await authService.signup(input);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post(
  "/login",
  authRateLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = LoginRequestSchema.parse(req.body);
      const result = await authService.login(input);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

authRouter.get(
  "/me",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const user = await authService.getCurrentUser(req.user!.id);
      res.status(200).json({ user });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post(
  "/logout",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      await authService.logout(req.user!.id);
      res.status(200).json({ status: "ok" });
    } catch (err) {
      next(err);
    }
  }
);
