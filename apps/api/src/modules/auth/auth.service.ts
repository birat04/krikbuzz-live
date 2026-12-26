import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import type { AuthResponse, AuthUser, LoginRequest, SignupRequest, UserRole } from "@krikbuzz/shared";
import { getPrisma } from "../../config/db.js";
import { getEnv } from "../../config/env.js";
import { AppError } from "../../middleware/error.js";

const BCRYPT_ROUNDS = 10;

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  tokenVersion: number;
}

function toAuthUser(user: {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}): AuthUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}

export function signAuthToken(user: {
  id: string;
  email: string;
  role: UserRole;
  tokenVersion: number;
}): string {
  const env = getEnv();
  const payload: JwtPayload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    tokenVersion: user.tokenVersion,
  };
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"],
  });
}

export function verifyAuthToken(token: string): JwtPayload {
  const env = getEnv();
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as jwt.JwtPayload & JwtPayload;
    if (
      !decoded ||
      typeof decoded.sub !== "string" ||
      typeof decoded.email !== "string" ||
      (decoded.role !== "fan" && decoded.role !== "admin") ||
      typeof decoded.tokenVersion !== "number"
    ) {
      throw new AppError(401, "UNAUTHENTICATED", "Invalid authentication token");
    }
    return {
      sub: decoded.sub,
      email: decoded.email,
      role: decoded.role,
      tokenVersion: decoded.tokenVersion,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(401, "UNAUTHENTICATED", "Invalid or expired authentication token");
  }
}

export async function signup(input: SignupRequest): Promise<AuthResponse> {
  const prisma = getPrisma();
  const email = input.email.toLowerCase();

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    throw new AppError(409, "EMAIL_EXISTS", "An account with this email already exists");
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);

  // Public signup always creates role = "fan"
  const user = await prisma.user.create({
    data: {
      email,
      passwordHash,
      name: input.name,
      role: "fan",
    },
  });

  const token = signAuthToken(user);
  return {
    token,
    user: toAuthUser(user),
  };
}

export async function login(input: LoginRequest): Promise<AuthResponse> {
  const prisma = getPrisma();
  const email = input.email.toLowerCase();

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  const token = signAuthToken(user);
  return {
    token,
    user: toAuthUser(user),
  };
}

export async function logout(userId: string): Promise<void> {
  const prisma = getPrisma();
  await prisma.user.update({
    where: { id: userId },
    data: {
      tokenVersion: { increment: 1 },
    },
  });
}

export async function getCurrentUser(userId: string): Promise<AuthUser> {
  const prisma = getPrisma();
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    throw new AppError(401, "UNAUTHENTICATED", "User not found");
  }
  return toAuthUser(user);
}
