import { Router, type NextFunction, type Response } from "express";
import { getPrisma } from "../../config/db.js";
import { requireAuth, requireRole, type AuthenticatedRequest } from "../../middleware/auth.js";

export const adminRouter: Router = Router();

adminRouter.use(requireAuth, requireRole("admin"));

adminRouter.get(
  "/overview",
  async (_req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      const prisma = getPrisma();

      const [users, recentChat, predictionCounts, bucketGroups, matches] =
        await Promise.all([
          prisma.user.findMany({
            select: {
              id: true,
              email: true,
              name: true,
              role: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
            take: 100,
          }),
          prisma.chatMessage.findMany({
            include: {
              user: { select: { id: true, name: true, email: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 50,
          }),
          prisma.predictionResult.aggregate({
            _count: { _all: true },
            _sum: { points: true },
          }),
          prisma.prediction.groupBy({
            by: ["bucket"],
            _count: { _all: true },
          }),
          prisma.match.findMany({
            select: {
              id: true,
              title: true,
              status: true,
              currentGame: true,
              currentInnings: true,
              lastSeq: true,
              isSimulating: true,
            },
          }),
        ]);

      const totalPredictions = await prisma.prediction.count();
      const exactPredictions = await prisma.predictionResult.count({
        where: { isExact: true },
      });
      const voidPredictions = await prisma.predictionResult.count({
        where: { isVoid: true },
      });

      res.json({
        matches,
        users: users.map((u) => ({
          ...u,
          createdAt: u.createdAt.toISOString(),
        })),
        recentChat: recentChat.map((c) => ({
          id: c.id,
          matchId: c.matchId,
          userId: c.userId,
          userName: c.user.name,
          userEmail: c.user.email,
          text: c.text,
          createdAt: c.createdAt.toISOString(),
        })),
        predictionStats: {
          total: totalPredictions,
          scored: predictionCounts._count._all,
          exact: exactPredictions,
          voided: voidPredictions,
          totalPointsAwarded: predictionCounts._sum.points ?? 0,
          byBucket: bucketGroups.map((g) => ({
            bucket: g.bucket,
            count: g._count._all,
          })),
        },
      });
    } catch (err) {
      next(err);
    }
  }
);
