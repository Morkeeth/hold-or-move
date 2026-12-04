// Local app: serves the four screens and runs the agent steps behind them.
// Usage: EXEC_RPC=... run src/server.ts   then open http://localhost:4173
import { createServer } from "node:http";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { extname, join } from "node:path";
import { decideFor, approve, execute, peek } from "./agent.ts";
import { EXEC_RPC } from "./config.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PORT = Number(process.env.PORT ?? 4173);
const isFork = EXEC_RPC.includes("127.0.0.1") || EXEC_RPC.includes("localhost");
const types: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png" };

function receipts() {
  const dir = join(ROOT, "receipts");
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith(".json")).sort().reverse().map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));
}
function positions() {
  const f = join(ROOT, "deployments", isFork ? "fork.json" : "sepolia.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;
}

let busy = false;
createServer(async (req, res) => {
  const send = (code: number, body: unknown, type = "application/json") => {
    res.writeHead(code, { "content-type": type, "cache-control": "no-store" });
    res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  try {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/api/state") return send(200, { live: true, deployment: positions(), receipts: receipts() });
    if (req.method === "POST" && url.pathname.startsWith("/api/")) {
      // Only this app's own page may ask the agent to act: same host, same origin, JSON body.
      const host = req.headers.host ?? "", origin = req.headers.origin ?? "";
      const allowed = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
      if (!allowed.includes(host) || !allowed.some((h) => origin === `http://${h}`) || !(req.headers["content-type"] ?? "").startsWith("application/json"))
        return send(403, { error: "refused" });
      if (busy) return send(409, { error: "The agent is already working." });
      busy = true;
      try {
        const body = JSON.parse((await new Promise<string>((ok, bad) => {
          let s = "";
          const timer = setTimeout(() => bad(new Error("request body timed out")), 5000);
          req.on("data", (c) => { s += c; if (s.length > 4096) { clearTimeout(timer); bad(new Error("request body too large")); req.destroy(); } });
          req.on("end", () => { clearTimeout(timer); ok(s); });
          req.on("error", (e) => { clearTimeout(timer); bad(e); });
        })) || "{}");
        const step = url.pathname.slice(5);
        if (step === "decide" && !/^\d{1,12}$/.test(String(body.tokenId))) return send(400, { error: "bad tokenId" });
        const out =
          step === "decide" ? await decideFor(BigInt(body.tokenId)) :
          step === "approve" ? await approve(body.id) :
          step === "execute" ? await execute(body.id) : null;
        return out ? send(200, out) : send(404, { error: "unknown step" });
      } finally { busy = false; }
    }
    if (url.pathname === "/api/position") {
      const id = url.searchParams.get("tokenId") ?? "";
      if (!/^\d{1,12}$/.test(id)) return send(400, { error: "bad tokenId" });
      return send(200, await peek(BigInt(id)));
    }
    const path = join(ROOT, "web", url.pathname === "/" ? "index.html" : url.pathname);
    if (!path.startsWith(join(ROOT, "web") + "/") || !existsSync(path)) return send(404, "not found", "text/plain");
    return send(200, readFileSync(path), types[extname(path)] ?? "application/octet-stream");
  } catch (e: any) {
    return send(500, { error: String(e?.shortMessage ?? e?.message ?? e) });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`http://localhost:${PORT}  (${isFork ? "Sepolia fork" : "Sepolia"}), this machine only`));
