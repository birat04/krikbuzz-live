import { Router, type NextFunction, type Response } from "express";
import { CreatePredictionSchema } from "@krikbuzz/shared";
import { requireAuth, type AuthenticatedRequest } from "../../middleware/auth.js";
import * as predictionsService from "./predictions.service.js";

export const predictionsRouter: Router = Router({ mergeParams: true });

predictionsRouter.post(
  "/",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const input = CreatePredictionSchema.parse(req.body);
      const prediction = await predictionsService.placePrediction(
        req.user!.id,
        matchId,
        input
      );
      res.status(201).json({ prediction });
    } catch (err) {
      next(err);
    }
  }
);

predictionsRouter.get(
  "/me",
  requireAuth,
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const matchId = String(req.params.id);
      const predictions = await predictionsService.getMyPredictions(
        req.user!.id,
        matchId
      );
      res.json({ predictions });
    } catch (err) {
      next(err);
    }
  }
);
