import type { AuthUser, ChatEvent } from "@krikbuzz/shared";
import { getPrisma } from "../../config/db.js";
import { logger } from "../../config/logger.js";
import { AppError } from "../../middleware/error.js";
import { matchPubSub } from "../../websocket/pubsub.js";
import { moderateWithGemini } from "../ai/gemini.client.js";

export async function moderateChatText(text: string): Promise<void> {
  let result;
  try {
    result = await moderateWithGemini(text, 4000);
  } catch (err) {
    logger.warn({ err }, "Chat moderation unavailable or timed out");
    throw new AppError(
      503,
      "MODERATION_UNAVAILABLE",
      "Chat moderation service is currently unavailable"
    );
  }

  if (!result.allowed) {
    throw new AppError(
      422,
      "ABUSIVE_CONTENT",
      result.reason || "Message violates community guidelines"
    );
  }
}

export async function postChatMessage(
  user: AuthUser,
  matchId: string,
  text: string
) {
  const prisma = getPrisma();
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });
  if (!match) {
    throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' not found`);
  }

  // Moderate BEFORE persisting or broadcasting; never treat unmoderated text as approved
  await moderateChatText(text);

  const created = await prisma.chatMessage.create({
    data: {
      matchId,
      userId: user.id,
      text,
    },
  });

  const event: ChatEvent = {
    type: "chat",
    id: created.id,
    matchId: created.matchId,
    userId: user.id,
    userName: user.name,
    text: created.text,
    createdAt: created.createdAt.toISOString(),
  };

  await matchPubSub.publish(matchId, event);

  return {
    id: created.id,
    matchId: created.matchId,
    userId: user.id,
    userName: user.name,
    text: created.text,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function getChatHistory(matchId: string, limit = 50) {
  const prisma = getPrisma();
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: { id: true },
  });
  if (!match) {
    throw new AppError(404, "MATCH_NOT_FOUND", `Match '${matchId}' not found`);
  }

  const rows = await prisma.chatMessage.findMany({
    where: { matchId },
    include: {
      user: {
        select: { id: true, name: true },
      },
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  });

  return rows.reverse().map((r) => ({
    id: r.id,
    matchId: r.matchId,
    userId: r.userId,
    userName: r.user.name,
    text: r.text,
    createdAt: r.createdAt.toISOString(),
  }));
}
