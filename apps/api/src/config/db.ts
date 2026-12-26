import { PrismaClient } from "@prisma/client";
import { getEnv } from "./env.js";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export function getPrisma(): PrismaClient {
  if (!globalForPrisma.prisma) {
    const env = getEnv();
    globalForPrisma.prisma = new PrismaClient({
      datasources: {
        db: { url: env.DATABASE_URL },
      },
    });
  }
  return globalForPrisma.prisma;
}

export async function checkDatabaseHealth(): Promise<boolean> {
  const prisma = getPrisma();
  await prisma.$queryRaw`SELECT 1`;
  return true;
}

export async function disconnectDatabase(): Promise<void> {
  if (globalForPrisma.prisma) {
    await globalForPrisma.prisma.$disconnect();
    globalForPrisma.prisma = undefined;
  }
}
