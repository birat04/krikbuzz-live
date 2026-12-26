import { WebSocket } from "ws";

function parseArg(name, fallback) {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  if (!found) return fallback;
  const val = Number(found.slice(prefix.length));
  return Number.isFinite(val) && val > 0 ? val : fallback;
}

const clientsCount = parseArg("clients", 50);
const durationMs = parseArg("duration", 8) * 1000;
const apiUrl = process.env.API_URL || "http://localhost:4000";
const wsUrl = process.env.WS_URL || "ws://localhost:4000";

async function main() {
  const matchRes = await fetch(`${apiUrl}/api/matches/demo`);
  if (!matchRes.ok) {
    throw new Error(`Failed to fetch demo match: ${matchRes.status}`);
  }
  const matchJson = await matchRes.json();
  const startSeq = matchJson.match.lastSeq;

  console.log(
    `Starting load test: ${clientsCount} WS clients for ${durationMs / 1000}s (since=${startSeq})`
  );

  let connected = 0;
  let totalBalls = 0;
  let duplicates = 0;
  let outOfOrder = 0;
  let gaps = 0;
  let errors = 0;

  const sockets = Array.from({ length: clientsCount }, (_, idx) => {
    let lastSeq = startSeq;
    const ws = new WebSocket(`${wsUrl}/ws?matchId=demo&since=${startSeq}`);

    ws.on("open", () => {
      connected += 1;
    });

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === "ball" && typeof msg.seq === "number") {
          totalBalls += 1;
          if (msg.seq <= lastSeq) {
            duplicates += 1;
          } else if (msg.seq > lastSeq + 1) {
            gaps += 1;
          }
          if (msg.seq < lastSeq) {
            outOfOrder += 1;
          }
          if (msg.seq > lastSeq) {
            lastSeq = msg.seq;
          }
        }
      } catch {
        errors += 1;
      }
    });

    ws.on("error", () => {
      errors += 1;
    });

    return { idx, ws };
  });

  await new Promise((resolve) => setTimeout(resolve, durationMs));

  for (const s of sockets) {
    if (s.ws.readyState === WebSocket.OPEN) {
      s.ws.close();
    }
  }

  const summary = {
    clientsRequested: clientsCount,
    clientsConnected: connected,
    totalBallsReceived: totalBalls,
    duplicates,
    outOfOrder,
    gaps,
    errors,
  };

  console.log("Load test summary:", JSON.stringify(summary, null, 2));

  if (
    connected < clientsCount ||
    duplicates > 0 ||
    outOfOrder > 0 ||
    gaps > 0 ||
    errors > 0
  ) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Load test failed:", err);
  process.exit(1);
});
