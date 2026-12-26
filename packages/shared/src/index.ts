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

export const SignupRequestSchema = z.object({
  email: z.string().trim().email("Valid email is required").max(255),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
});
export type SignupRequest = z.infer<typeof SignupRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().trim().email("Valid email is required"),
  password: z.string().min(1, "Password is required").max(128),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthUserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string(),
  role: UserRoleSchema,
});
export type AuthUser = z.infer<typeof AuthUserSchema>;

export const AuthResponseSchema = z.object({
  token: z.string(),
  user: AuthUserSchema,
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const SimulateActionSchema = z.object({
  action: z.enum(["start", "stop", "step"]).optional(),
});
export type SimulateAction = z.infer<typeof SimulateActionSchema>;

export const CreatePredictionSchema = z.object({
  innings: z.number().int().positive(),
  over: z.number().int().positive(),
  bucket: PredictionBucketSchema,
});
export type CreatePredictionRequest = z.infer<typeof CreatePredictionSchema>;

export const CreateChatMessageSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Message must be between 1 and 300 characters")
    .max(300, "Message must be between 1 and 300 characters"),
});
export type CreateChatMessageRequest = z.infer<typeof CreateChatMessageSchema>;

export const AskQuestionSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, "Question must be at least 2 characters")
    .max(400, "Question must be at most 400 characters"),
});
export type AskQuestionRequest = z.infer<typeof AskQuestionSchema>;

export const AskResponseSchema = z.object({
  answer: z.string(),
});
export type AskResponse = z.infer<typeof AskResponseSchema>;

export const LeaderboardEntrySchema = z.object({
  rank: z.number().int().positive(),
  userId: z.string(),
  name: z.string(),
  points: z.number().int().min(0),
  exactPredictions: z.number().int().min(0),
  totalPredictions: z.number().int().min(0),
});
export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;

export const BallRecordSchema = z.object({
  id: z.string(),
  matchId: z.string(),
  seq: z.number().int().positive(),
  innings: z.number().int().positive(),
  over: z.number().int().positive(),
  ball: z.number().int().min(1).max(6),
  runs: z.number().int().min(0),
  runsOffBat: z.number().int().min(0),
  extras: z.number().int().min(0),
  extraType: z.string().nullable(),
  isLegal: z.boolean(),
  isFreeHit: z.boolean(),
  wicket: z.boolean(),
  wicketType: z.string().nullable(),
  strikerId: z.string().nullable(),
  nonStrikerId: z.string().nullable(),
  bowlerId: z.string().nullable(),
  dismissedPlayerId: z.string().nullable(),
  createdAt: z.string(),
});
export type BallRecord = z.infer<typeof BallRecordSchema>;

export const BallEventSchema = z.object({
  type: z.literal("ball"),
  seq: z.number().int().positive(),
  matchId: z.string().min(1),
  innings: z.number().int().positive(),
  over: z.number().int().positive(),
  ball: z.number().int().min(1).max(6),
  runs: z.number().int().min(0),
  wicket: z.boolean(),
  runsOffBat: z.number().int().min(0).optional(),
  extras: z.number().int().min(0).optional(),
  extraType: z.string().nullable().optional(),
  isLegal: z.boolean().optional(),
  isFreeHit: z.boolean().optional(),
  wicketType: z.string().nullable().optional(),
  strikerName: z.string().optional(),
  bowlerName: z.string().optional(),
});
export type BallEvent = z.infer<typeof BallEventSchema>;

export const CommentaryEventSchema = z.object({
  type: z.literal("commentary"),
  matchId: z.string().min(1),
  ballSeq: z.number().int().positive(),
  text: z.string(),
  source: z.enum(["gemini", "template"]),
  createdAt: z.string(),
});
export type CommentaryEvent = z.infer<typeof CommentaryEventSchema>;

export const ChatEventSchema = z.object({
  type: z.literal("chat"),
  id: z.string(),
  matchId: z.string().min(1),
  userId: z.string(),
  userName: z.string(),
  text: z.string(),
  createdAt: z.string(),
});
export type ChatEvent = z.infer<typeof ChatEventSchema>;

export const PredictionResultEventSchema = z.object({
  type: z.literal("prediction_result"),
  matchId: z.string().min(1),
  innings: z.number().int().positive(),
  over: z.number().int().positive(),
  actualRuns: z.number().int().min(0),
  actualBucket: PredictionBucketSchema,
});
export type PredictionResultEvent = z.infer<typeof PredictionResultEventSchema>;

export const WsServerEventSchema = z.discriminatedUnion("type", [
  BallEventSchema,
  CommentaryEventSchema,
  ChatEventSchema,
  PredictionResultEventSchema,
]);
export type WsServerEvent = z.infer<typeof WsServerEventSchema>;

export const WS_CLOSE_CODES = {
  INVALID_PARAMS: 1008,
  MATCH_NOT_FOUND: 4004,
  SLOW_CONSUMER: 4008,
} as const;
