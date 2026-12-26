import type {
  AuthResponse,
  AuthUser,
  BallRecord,
  LeaderboardEntry,
  LoginRequest,
  PredictionBucket,
  SignupRequest,
} from "@krikbuzz/shared";
import { clientEnv } from "./env";

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly retryAfter?: number;

  constructor(status: number, code: string, message: string, retryAfter?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    if (retryAfter !== undefined) {
      this.retryAfter = retryAfter;
    }
  }
}

export interface TeamSummary {
  id: string;
  name: string;
  shortName: string;
  primaryColor: string;
}

export interface MatchSummary {
  id: string;
  title: string;
  venue: string;
  format: string;
  oversPerInnings: number;
  status: "scheduled" | "live" | "completed";
  currentGame: number;
  currentInnings: number;
  lastSeq: number;
  isSimulating: boolean;
  homeTeam: TeamSummary;
  awayTeam: TeamSummary;
  scoreboard: {
    battingTeamId: string;
    bowlingTeamId: string;
    targetRuns: number | null;
    totalRuns: number;
    wickets: number;
    overs: string;
    legalBalls: number;
    runRate: number;
  };
}

export interface BatterScorecard {
  playerId: string;
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  isOut: boolean;
  wicketType: string | null;
}

export interface BowlerScorecard {
  playerId: string;
  name: string;
  legalBalls: number;
  overs: string;
  runs: number;
  wickets: number;
  wides: number;
  noballs: number;
  economy: number;
}

export interface MatchHighlight {
  id: string;
  kind: "wicket" | "six" | "four" | "big_over";
  seq: number;
  innings: number;
  over: number;
  ball: number;
  runs: number;
  title: string;
  detail: string;
}

export interface MatchDetail {
  id: string;
  title: string;
  venue: string;
  format: string;
  oversPerInnings: number;
  maxOversPerBowler: number;
  status: "scheduled" | "live" | "completed";
  currentGame: number;
  currentInnings: number;
  lastSeq: number;
  isSimulating: boolean;
  homeTeam: TeamSummary & { players: Array<{ id: string; name: string; role: string; battingOrder: number }> };
  awayTeam: TeamSummary & { players: Array<{ id: string; name: string; role: string; battingOrder: number }> };
  currentInningsMeta: {
    inningsNumber: number;
    gameNumber: number;
    battingTeamId: string;
    bowlingTeamId: string;
    targetRuns: number | null;
    isCompleted: boolean;
  } | null;
  currentPlayers: {
    striker: { id: string; name: string } | null;
    nonStriker: { id: string; name: string } | null;
    bowler: { id: string; name: string } | null;
    isFreeHit: boolean;
  };
  scoreboard: {
    totalRuns: number;
    wickets: number;
    legalBalls: number;
    overs: string;
    runRate: number;
    extras: { total: number; wides: number; noballs: number };
    batters: BatterScorecard[];
    bowlers: BowlerScorecard[];
    recentBalls: BallRecord[];
  };
  highlights: MatchHighlight[];
}

export interface CommentaryItem {
  id?: string;
  matchId: string;
  ballSeq: number;
  text: string;
  source: "gemini" | "template";
  createdAt: string;
}

export interface ChatItem {
  id: string;
  matchId: string;
  userId: string;
  userName: string;
  text: string;
  createdAt: string;
}

export interface MyPredictionItem {
  id: string;
  innings: number;
  over: number;
  bucket: PredictionBucket;
  createdAt: string;
  result: {
    actualRuns: number | null;
    actualBucket: PredictionBucket | null;
    points: number;
    isExact: boolean;
    isVoid: boolean;
  } | null;
}

export interface AdminOverview {
  matches: Array<{
    id: string;
    title: string;
    status: string;
    currentGame: number;
    currentInnings: number;
    lastSeq: number;
    isSimulating: boolean;
  }>;
  users: Array<{
    id: string;
    email: string;
    name: string;
    role: string;
    createdAt: string;
  }>;
  recentChat: Array<{
    id: string;
    matchId: string;
    userId: string;
    userName: string;
    userEmail: string;
    text: string;
    createdAt: string;
  }>;
  predictionStats: {
    total: number;
    scored: number;
    exact: number;
    voided: number;
    totalPointsAwarded: number;
    byBucket: Array<{ bucket: string; count: number }>;
  };
}

async function apiFetch<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {}
): Promise<T> {
  const { token, headers, ...rest } = options;
  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has("Content-Type") && rest.body) {
    mergedHeaders.set("Content-Type", "application/json");
  }
  if (token) {
    mergedHeaders.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${clientEnv.NEXT_PUBLIC_API_URL}${path}`, {
    ...rest,
    headers: mergedHeaders,
  });

  const retryAfterHeader = res.headers.get("Retry-After");
  const retryAfter = retryAfterHeader ? Number(retryAfterHeader) : undefined;

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Non-JSON response
  }

  if (!res.ok) {
    const errBody = data as { error?: { code?: string; message?: string } } | null;
    throw new ApiError(
      res.status,
      errBody?.error?.code ?? "REQUEST_FAILED",
      errBody?.error?.message ?? `Request failed (${res.status})`,
      Number.isFinite(retryAfter) ? retryAfter : undefined
    );
  }

  return data as T;
}

export const api = {
  signup: (body: SignupRequest) =>
    apiFetch<AuthResponse>("/api/auth/signup", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  login: (body: LoginRequest) =>
    apiFetch<AuthResponse>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  me: (token: string) =>
    apiFetch<{ user: AuthUser }>("/api/auth/me", { token }),
  logout: (token: string) =>
    apiFetch<{ status: string }>("/api/auth/logout", {
      method: "POST",
      token,
    }),

  listMatches: () => apiFetch<{ matches: MatchSummary[] }>("/api/matches"),
  getMatch: (id: string) => apiFetch<{ match: MatchDetail }>(`/api/matches/${id}`),
  getBallsSince: (id: string, since = 0) =>
    apiFetch<{ balls: BallRecord[] }>(`/api/matches/${id}/balls?since=${since}`),
  simulate: (id: string, action: "start" | "stop" | "step", token: string) =>
    apiFetch<{ status: string; action: string }>(`/api/matches/${id}/simulate`, {
      method: "POST",
      token,
      body: JSON.stringify({ action }),
    }),

  getCommentary: (id: string) =>
    apiFetch<{ commentary: CommentaryItem[] }>(`/api/matches/${id}/commentary`),
  getHighlights: (id: string) =>
    apiFetch<{ highlights: MatchHighlight[] }>(`/api/matches/${id}/highlights`),
  getChat: (id: string) =>
    apiFetch<{ messages: ChatItem[] }>(`/api/matches/${id}/chat`),
  postChat: (id: string, text: string, token: string) =>
    apiFetch<{ message: ChatItem }>(`/api/matches/${id}/chat`, {
      method: "POST",
      token,
      body: JSON.stringify({ text }),
    }),

  getLeaderboard: (id: string) =>
    apiFetch<{ leaderboard: LeaderboardEntry[] }>(`/api/matches/${id}/leaderboard`),
  getMyPredictions: (id: string, token: string) =>
    apiFetch<{ predictions: MyPredictionItem[] }>(
      `/api/matches/${id}/predictions/me`,
      { token }
    ),
  placePrediction: (
    id: string,
    body: { innings: number; over: number; bucket: PredictionBucket },
    token: string
  ) =>
    apiFetch<{ prediction: MyPredictionItem }>(`/api/matches/${id}/predictions`, {
      method: "POST",
      token,
      body: JSON.stringify(body),
    }),

  askMatch: (id: string, question: string, token: string) =>
    apiFetch<{ answer: string }>(`/api/matches/${id}/ask`, {
      method: "POST",
      token,
      body: JSON.stringify({ question }),
    }),

  getAdminOverview: (token: string) =>
    apiFetch<AdminOverview>("/api/admin/overview", { token }),
};
