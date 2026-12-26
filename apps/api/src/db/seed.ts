import bcrypt from "bcrypt";
import { getPrisma } from "../config/db.js";
import { getEnv } from "../config/env.js";

const BCRYPT_ROUNDS = 10;

interface PlayerSeed {
  name: string;
  role: string;
  battingOrder: number;
}

function makeRoster(names: readonly string[]): PlayerSeed[] {
  const roles = [
    "batsman",
    "batsman",
    "batsman",
    "keeper",
    "allrounder",
    "allrounder",
    "allrounder",
    "bowler",
    "bowler",
    "bowler",
    "bowler",
  ] as const;
  return names.map((name, idx) => ({
    name,
    role: roles[idx] ?? "bowler",
    battingOrder: idx + 1,
  }));
}

const TEAMS_DATA = [
  {
    name: "Bengaluru Strikers",
    shortName: "BLR",
    primaryColor: "#00E676",
    players: makeRoster([
      "Aarav Menon",
      "Rohan Kulkarni",
      "Vikramaditya Rao",
      "Kabir Malhotra",
      "Devansh Iyer",
      "Siddharth Nair",
      "Pranav Deshmukh",
      "Arjun Hegde",
      "Nikhil Gowda",
      "Karanveer Singh",
      "Yashwant Patil",
    ]),
  },
  {
    name: "Mumbai Mariners",
    shortName: "MUM",
    primaryColor: "#38BDF8",
    players: makeRoster([
      "Ishaan Verma",
      "Tanmay Joshi",
      "Reyansh Kapoor",
      "Aditya Sawant",
      "Harshvardhan Gill",
      "Rishabh Tiwari",
      "Omkar Parab",
      "Zaid Qureshi",
      "Varun Chatterjee",
      "Samarth More",
      "Chirag Bhatia",
    ]),
  },
  {
    name: "Bharat Lions",
    shortName: "BHR",
    primaryColor: "#F97316",
    players: makeRoster([
      "Vivaan Sharma",
      "Shubham Chauhan",
      "Anirudh Rajput",
      "Raghavendra Pant",
      "Hardik Solanki",
      "Kunal Jadeja",
      "Axar Patel",
      "Jasprit Bhardwaj",
      "Arshdeep Bedi",
      "Kuldeep Sen",
      "Mohammed Sirajuddin",
    ]),
  },
  {
    name: "Aurelia Republic",
    shortName: "AUR",
    primaryColor: "#FACC15",
    players: makeRoster([
      "Liam Carter",
      "Travis Finch",
      "Marcus Labuschagne",
      "Alex Inglis",
      "Mitchell Stoinis",
      "Cameron Maxwell",
      "Pat Green",
      "Josh Starc",
      "Nathan Hazlewood",
      "Adam Zampa",
      "Spencer Johnson",
    ]),
  },
  {
    name: "Albion Knights",
    shortName: "ALB",
    primaryColor: "#60A5FA",
    players: makeRoster([
      "Oliver Salt",
      "Ben Duckett",
      "Harry Brook",
      "Jos Bairstow",
      "Liam Livingstone",
      "Sam Curran",
      "Chris Woakes",
      "Jofra Wood",
      "Mark Rashid",
      "Reece Topley",
      "Gus Atkinson",
    ]),
  },
  {
    name: "Indus Eagles",
    shortName: "IND",
    primaryColor: "#22C55E",
    players: makeRoster([
      "Fakhar Ayub",
      "Saim Rizwan",
      "Babar Masood",
      "Usman Khan",
      "Shadab Nawaz",
      "Iftikhar Ahmed",
      "Imad Wasim",
      "Shaheen Afridi",
      "Naseem Shah",
      "Haris Rauf",
      "Abrar Ahmed",
    ]),
  },
  {
    name: "Cape Titans",
    shortName: "CAP",
    primaryColor: "#A855F7",
    players: makeRoster([
      "Quinton Hendricks",
      "Ryan Rickelton",
      "Aiden Stubbs",
      "Heinrich Klaasen",
      "David Miller",
      "Marco Jansen",
      "Wiaan Mulder",
      "Kagiso Nortje",
      "Lungi Coetzee",
      "Tabraiz Shamsi",
      "Ottneil Baartman",
    ]),
  },
  {
    name: "Sydney Sharks",
    shortName: "SYD",
    primaryColor: "#EC4899",
    players: makeRoster([
      "Josh Philippe",
      "Daniel Hughes",
      "Moises Henriques",
      "Jordan Silk",
      "Hayden Kerr",
      "Sean Abbott",
      "Jack Edwards",
      "Ben Dwarshuis",
      "Todd Murphy",
      "Jackson Bird",
      "Mitchell Perry",
    ]),
  },
] as const;

const MATCHES_DATA = [
  {
    id: "demo",
    title: "Bengaluru Strikers vs Mumbai Mariners",
    venue: "Emerald Stadium, Bengaluru",
    format: "T20 · Club",
    oversPerInnings: 20,
    maxOversPerBowler: 4,
    homeShort: "BLR",
    awayShort: "MUM",
  },
  {
    id: "bhr-aur-odi",
    title: "Bharat Lions vs Aurelia Republic",
    venue: "Southern Cross Ground, Melbourne",
    format: "ODI · Country",
    oversPerInnings: 50,
    maxOversPerBowler: 10,
    homeShort: "BHR",
    awayShort: "AUR",
  },
  {
    id: "alb-ind-t20",
    title: "Albion Knights vs Indus Eagles",
    venue: "Thames Park Oval, London",
    format: "T20I · Country",
    oversPerInnings: 20,
    maxOversPerBowler: 4,
    homeShort: "ALB",
    awayShort: "IND",
  },
  {
    id: "cap-syd-club",
    title: "Cape Titans vs Sydney Sharks",
    venue: "Harbor View Arena, Cape Town",
    format: "T20 · Club",
    oversPerInnings: 20,
    maxOversPerBowler: 4,
    homeShort: "CAP",
    awayShort: "SYD",
  },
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

  // 2. Upsert all teams & players
  const teamByShort = new Map<string, string>();
  for (const t of TEAMS_DATA) {
    const team = await prisma.team.upsert({
      where: { shortName: t.shortName },
      update: { name: t.name, primaryColor: t.primaryColor },
      create: {
        name: t.name,
        shortName: t.shortName,
        primaryColor: t.primaryColor,
      },
    });
    teamByShort.set(t.shortName, team.id);

    for (const p of t.players) {
      await prisma.player.upsert({
        where: { teamId_name: { teamId: team.id, name: p.name } },
        update: { role: p.role, battingOrder: p.battingOrder },
        create: {
          teamId: team.id,
          name: p.name,
          role: p.role,
          battingOrder: p.battingOrder,
        },
      });
    }
  }

  // 3. Upsert all live matches & initial innings
  for (const m of MATCHES_DATA) {
    const homeTeamId = teamByShort.get(m.homeShort)!;
    const awayTeamId = teamByShort.get(m.awayShort)!;

    await prisma.match.upsert({
      where: { id: m.id },
      update: {
        title: m.title,
        venue: m.venue,
        format: m.format,
        oversPerInnings: m.oversPerInnings,
        maxOversPerBowler: m.maxOversPerBowler,
        homeTeamId,
        awayTeamId,
      },
      create: {
        id: m.id,
        title: m.title,
        venue: m.venue,
        format: m.format,
        oversPerInnings: m.oversPerInnings,
        maxOversPerBowler: m.maxOversPerBowler,
        status: "live",
        homeTeamId,
        awayTeamId,
        currentGame: 1,
        currentInnings: 1,
        lastSeq: 0,
      },
    });

    await prisma.innings.upsert({
      where: {
        matchId_inningsNumber: {
          matchId: m.id,
          inningsNumber: 1,
        },
      },
      update: {},
      create: {
        matchId: m.id,
        inningsNumber: 1,
        gameNumber: 1,
        battingTeamId: homeTeamId,
        bowlingTeamId: awayTeamId,
      },
    });
  }
}
