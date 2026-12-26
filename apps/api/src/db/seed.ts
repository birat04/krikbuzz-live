import bcrypt from "bcrypt";
import { getPrisma } from "../config/db.js";
import { getEnv } from "../config/env.js";

const BCRYPT_ROUNDS = 10;

const BLR_PLAYERS = [
  { name: "Aarav Menon", role: "batsman", battingOrder: 1 },
  { name: "Rohan Kulkarni", role: "batsman", battingOrder: 2 },
  { name: "Vikramaditya Rao", role: "batsman", battingOrder: 3 },
  { name: "Kabir Malhotra", role: "keeper", battingOrder: 4 },
  { name: "Devansh Iyer", role: "allrounder", battingOrder: 5 },
  { name: "Siddharth Nair", role: "allrounder", battingOrder: 6 },
  { name: "Pranav Deshmukh", role: "allrounder", battingOrder: 7 },
  { name: "Arjun Hegde", role: "bowler", battingOrder: 8 },
  { name: "Nikhil Gowda", role: "bowler", battingOrder: 9 },
  { name: "Karanveer Singh", role: "bowler", battingOrder: 10 },
  { name: "Yashwant Patil", role: "bowler", battingOrder: 11 },
] as const;

const MUM_PLAYERS = [
  { name: "Ishaan Verma", role: "batsman", battingOrder: 1 },
  { name: "Tanmay Joshi", role: "batsman", battingOrder: 2 },
  { name: "Reyansh Kapoor", role: "batsman", battingOrder: 3 },
  { name: "Aditya Sawant", role: "keeper", battingOrder: 4 },
  { name: "Harshvardhan Gill", role: "allrounder", battingOrder: 5 },
  { name: "Rishabh Tiwari", role: "allrounder", battingOrder: 6 },
  { name: "Omkar Parab", role: "allrounder", battingOrder: 7 },
  { name: "Zaid Qureshi", role: "bowler", battingOrder: 8 },
  { name: "Varun Chatterjee", role: "bowler", battingOrder: 9 },
  { name: "Samarth More", role: "bowler", battingOrder: 10 },
  { name: "Chirag Bhatia", role: "bowler", battingOrder: 11 },
] as const;

export async function seedDatabase(): Promise<void> {
  const env = getEnv();
  const prisma = getPrisma();

  // 1. Bootstrap admin user idempotently
  const adminPasswordHash = await bcrypt.hash(env.ADMIN_PASSWORD, BCRYPT_ROUNDS);
  await prisma.user.upsert({
    where: { email: env.ADMIN_EMAIL.toLowerCase() },
    update: {
      role: "admin",
      passwordHash: adminPasswordHash,
      name: "Match Admin",
    },
    create: {
      email: env.ADMIN_EMAIL.toLowerCase(),
      passwordHash: adminPasswordHash,
      name: "Match Admin",
      role: "admin",
    },
  });

  // 2. Upsert fictional teams
  const blrTeam = await prisma.team.upsert({
    where: { shortName: "BLR" },
    update: { name: "Bengaluru Strikers", primaryColor: "#00E676" },
    create: {
      name: "Bengaluru Strikers",
      shortName: "BLR",
      primaryColor: "#00E676",
    },
  });

  const mumTeam = await prisma.team.upsert({
    where: { shortName: "MUM" },
    update: { name: "Mumbai Mariners", primaryColor: "#38BDF8" },
    create: {
      name: "Mumbai Mariners",
      shortName: "MUM",
      primaryColor: "#38BDF8",
    },
  });

  // 3. Upsert players for both teams
  for (const p of BLR_PLAYERS) {
    await prisma.player.upsert({
      where: { teamId_name: { teamId: blrTeam.id, name: p.name } },
      update: { role: p.role, battingOrder: p.battingOrder },
      create: {
        teamId: blrTeam.id,
        name: p.name,
        role: p.role,
        battingOrder: p.battingOrder,
      },
    });
  }

  for (const p of MUM_PLAYERS) {
    await prisma.player.upsert({
      where: { teamId_name: { teamId: mumTeam.id, name: p.name } },
      update: { role: p.role, battingOrder: p.battingOrder },
      create: {
        teamId: mumTeam.id,
        name: p.name,
        role: p.role,
        battingOrder: p.battingOrder,
      },
    });
  }

  // 4. Upsert demo match & initial innings
  await prisma.match.upsert({
    where: { id: "demo" },
    update: {
      title: "Bengaluru Strikers vs Mumbai Mariners",
      venue: "Emerald Stadium, Bengaluru",
      homeTeamId: blrTeam.id,
      awayTeamId: mumTeam.id,
    },
    create: {
      id: "demo",
      title: "Bengaluru Strikers vs Mumbai Mariners",
      venue: "Emerald Stadium, Bengaluru",
      format: "T20",
      oversPerInnings: 20,
      maxOversPerBowler: 4,
      status: "live",
      homeTeamId: blrTeam.id,
      awayTeamId: mumTeam.id,
      currentGame: 1,
      currentInnings: 1,
      lastSeq: 0,
    },
  });

  await prisma.innings.upsert({
    where: {
      matchId_inningsNumber: {
        matchId: "demo",
        inningsNumber: 1,
      },
    },
    update: {},
    create: {
      matchId: "demo",
      inningsNumber: 1,
      gameNumber: 1,
      battingTeamId: blrTeam.id,
      bowlingTeamId: mumTeam.id,
    },
  });
}
