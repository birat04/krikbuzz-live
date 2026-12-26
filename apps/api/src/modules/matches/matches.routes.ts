import { Router, type NextFunction, type Request, type Response } from "express";
import { SimulateActionSchema } from "@krikbuzz/shared";
import { requireAuth, requireRole } from "../../middleware/auth.js";
import { AppError } from "../../middleware/error.js";
import { simulatorManager } from "../../simulator/runner.js";
import * as matchesService from "./matches.service.js";

export const matchesRouter: Router = Router();

matchesRouter.get("/", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const matches = await matchesService.listMatches();
    res.json({ matches });
  } catch (err) {
    next(err);
  }
});

matchesRouter.get("/:id", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const matchId = String(req.params.id);
    const match = await matchesService.getMatchDetail(matchId);
    res.json({ match });
  } catch (err) {
    next(err);
  }
});

matchesRouter.get(
  "/:id/highlights",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const highlights = await matchesService.getMatchHighlights(matchId);
      res.json({ highlights });
    } catch (err) {
      next(err);
    }
  }
);

matchesRouter.get(
  "/:id/balls",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const rawSince = req.query.since;
      let since = 0;

      if (rawSince !== undefined) {
        const parsed = Number(rawSince);
        if (!Number.isInteger(parsed) || parsed < 0) {
          throw new AppError(
            400,
            "VALIDATION_ERROR",
            "Query parameter 'since' must be a non-negative integer"
          );
        }
        since = parsed;
      }

      const balls = await matchesService.getBallsSince(matchId, since);
      res.json({ balls });
    } catch (err) {
      next(err);
    }
  }
);

matchesRouter.post(
  "/:id/simulate",
  requireAuth,
  requireRole("admin"),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const body = SimulateActionSchema.parse(req.body ?? {});
      const action = body.action ?? "start";

      if (action === "start") {
        const result = await simulatorManager.start(matchId);
        res.json({
          status: "running",
          action: "start",
          alreadyRunning: result.alreadyRunning,
        });
        return;
      }

      if (action === "stop") {
        await simulatorManager.stop(matchId);
        res.json({
          status: "stopped",
          action: "stop",
        });
        return;
      }

      const ball = await simulatorManager.step(matchId);
      res.json({
        status: simulatorManager.isRunning(matchId) ? "running" : "stopped",
        action: "step",
        ball,
      });
    } catch (err) {
      next(err);
    }
  }
);
