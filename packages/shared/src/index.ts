import { z } from "zod";

export const UserRoleSchema = z.enum(["fan", "admin"]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const PredictionBucketSchema = z.enum(["0-5", "6-10", "11+"]);
export type PredictionBucket = z.infer<typeof PredictionBucketSchema>;

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
});
export type HealthResponse = z.infer<typeof HealthResponseSchema>;

export const ErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

export const BallEventSchema = z.object({
  type: z.literal("ball"),
  seq: z.number().int().positive(),
  matchId: z.string().min(1),
  innings: z.number().int().positive(),
  over: z.number().int().positive(),
  ball: z.number().int().min(1).max(6),
  runs: z.number().int().min(0),
  wicket: z.boolean(),
});
export type BallEvent = z.infer<typeof BallEventSchema>;
