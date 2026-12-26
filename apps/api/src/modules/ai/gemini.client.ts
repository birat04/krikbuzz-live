import { GoogleGenAI, Type } from "@google/genai";
import { getEnv } from "../../config/env.js";
import { logger } from "../../config/logger.js";

export interface ModerationResult {
  allowed: boolean;
  reason?: string;
}

export type ModerationHandler = (text: string) => Promise<ModerationResult>;

let customModerationHandler: ModerationHandler | null = null;

export function setModerationHandlerForTest(handler: ModerationHandler | null): void {
  customModerationHandler = handler;
}

export function isGeminiConfigured(): boolean {
  const env = getEnv();
  return Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim().length > 0);
}

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = "";

export function getGeminiClient(): GoogleGenAI {
  const env = getEnv();
  if (!env.GEMINI_API_KEY || env.GEMINI_API_KEY.trim().length === 0) {
    throw new Error("GEMINI_API_KEY is not configured");
  }
  if (!cachedClient || cachedApiKey !== env.GEMINI_API_KEY) {
    cachedClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
    cachedApiKey = env.GEMINI_API_KEY;
  }
  return cachedClient;
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string
): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function moderateWithGemini(
  text: string,
  timeoutMs = 4000
): Promise<ModerationResult> {
  if (customModerationHandler) {
    return withTimeout(customModerationHandler(text), timeoutMs, "Moderation");
  }

  const env = getEnv();
  const ai = getGeminiClient();

  const call = ai.models.generateContent({
    model: env.GEMINI_MODEL,
    contents: `Evaluate the following fan chat message for a live cricket match. Reject hate speech, slurs, harassment, threats, explicit sexual content, or severe profanity. Allow normal sports banter and excitement.\n\nMessage: ${JSON.stringify(text)}`,
    config: {
      systemInstruction:
        "You are a strict content moderation classifier. Return JSON only with boolean 'allowed' and short string 'reason'.",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          allowed: { type: Type.BOOLEAN },
          reason: { type: Type.STRING },
        },
        required: ["allowed"],
      },
    },
  });

  const response = await withTimeout(call, timeoutMs, "Gemini moderation");
  const rawText = response.text;
  if (!rawText) {
    throw new Error("Empty moderation response from Gemini");
  }

  try {
    const parsed = JSON.parse(rawText) as { allowed?: unknown; reason?: unknown };
    if (typeof parsed.allowed !== "boolean") {
      throw new Error("Invalid moderation schema from Gemini");
    }
    return {
      allowed: parsed.allowed,
      reason: typeof parsed.reason === "string" ? parsed.reason : undefined,
    };
  } catch (err) {
    logger.warn({ err }, "Failed to parse Gemini moderation JSON");
    throw err;
  }
}
