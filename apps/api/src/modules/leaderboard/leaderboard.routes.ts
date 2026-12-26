import { Router, type NextFunction, type Request, type Response } from "express";
import * as leaderboardService from "./leaderboard.service.js";

export const leaderboardRouter: Router = Router({ mergeParams: true });

leaderboardRouter.get(
  "/",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const leaderboard = await leaderboardService.getLeaderboard(matchId);
      res.json({ leaderboard });
    } catch (err) {
      next(err);
    }
  }
);
