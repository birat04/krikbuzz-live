import { Router, type NextFunction, type Request, type Response } from "express";
import { CreateChatMessageSchema } from "@krikbuzz/shared";
import { requireAuth, type AuthenticatedRequest } from "../../middleware/auth.js";
import { createRateLimiter } from "../../middleware/rateLimit.js";
import * as chatService from "./chat.service.js";

export const chatRouter: Router = Router({ mergeParams: true });

// 5 messages per user per 10 seconds (atomic Redis sliding window)
const chatRateLimiter = createRateLimiter({
  keyPrefix: "chat",
  maxRequests: 5,
  windowSeconds: 10,
  keyGenerator: (req) => (req as AuthenticatedRequest).user?.id ?? req.ip ?? "anon",
});

function validateChatBody(req: Request, _res: Response, next: NextFunction): void {
  try {
    req.body = CreateChatMessageSchema.parse(req.body);
    next();
  } catch (err) {
    next(err);
  }
}

chatRouter.get("/", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const matchId = String(req.params.id);
    const messages = await chatService.getChatHistory(matchId);
    res.json({ messages });
  } catch (err) {
    next(err);
  }
});

// Order: authenticate -> validate (1-300 chars) -> rate limit -> moderate -> persist -> broadcast
chatRouter.post(
  "/",
  requireAuth,
  validateChatBody,
  chatRateLimiter,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const { text } = req.body as { text: string };
      const message = await chatService.postChatMessage(req.user!, matchId, text);
      res.status(201).json({ message });
    } catch (err) {
      next(err);
    }
  }
);
