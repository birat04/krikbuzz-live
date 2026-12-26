import { Router, type NextFunction, type Request, type Response } from "express";
import { AskQuestionSchema } from "@krikbuzz/shared";
import { requireAuth, type AuthenticatedRequest } from "../../middleware/auth.js";
import { createRateLimiter } from "../../middleware/rateLimit.js";
import { askMatch } from "./ask.service.js";
import { getCommentaryHistory } from "./commentary.queue.js";

export const aiRouter: Router = Router({ mergeParams: true });

const askRateLimiter = createRateLimiter({
  keyPrefix: "ask",
  maxRequests: 10,
  windowSeconds: 60,
  keyGenerator: (req) => (req as AuthenticatedRequest).user?.id ?? req.ip ?? "anon",
});

aiRouter.get(
  "/commentary",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const commentary = await getCommentaryHistory(matchId);
      res.json({ commentary });
    } catch (err) {
      next(err);
    }
  }
);

aiRouter.post(
  "/ask",
  requireAuth,
  askRateLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const { question } = AskQuestionSchema.parse(req.body);
      const answer = await askMatch(matchId, question);
      res.json({ answer });
    } catch (err) {
      next(err);
    }
  }
);
