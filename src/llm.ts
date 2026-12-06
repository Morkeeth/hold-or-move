// The admin note: after the verdict is final, one model call writes the owner a short log entry.
// It runs after decide() and after the receipt is saved. Nothing it returns reaches the decision,
// the plan or the signed struct. Its token use and price are measured and shown beside gas.
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export type Brief = {
  measured: boolean;
  model?: string;
  text?: string;
  tokensIn?: number; // everything the model read: our prompt plus the CLI's own fixed prompt
  tokensOut?: number;
  tokensDetail?: { input: number; cacheWrite: number; cacheRead: number };
  thinkingTokens?: number | null; // part of tokensOut, when the CLI reports it
  usd?: number; // list price for the measured tokens, as reported by the CLI
  ms?: number;
  measuredAt?: string;
  source?: string;
  why?: string; // when not measured
};

/** A digest of the receipt: the facts the note may use, nothing secret, nothing the model could act on. */
export function digest(r: any) {
  return {
    verdict: r.decision.verdict, netUsd: r.decision.netUsd, reason: r.decision.reason,
    position: { id: r.position.tokenId, valueUsd: r.position.valueUsd, inRange: r.position.inRange, lowUsd: r.position.lowUsd, highUsd: r.position.highUsd },
    ethUsd: r.market.execUsd, holdFeesUsd: r.hold.feesUsd, moveFeesUsd: r.move.feesUsd,
    swapCostUsd: r.swap.costUsd, gasUsd: r.gas.usd, gasGwei: r.gas.gwei, floorUsd: r.policy.minNetUsd,
    swapsReplayed: r.market.window.swaps, status: r.status,
  };
}

const SYSTEM = "You keep the books for a Uniswap liquidity position. You do not decide anything; the verdict is final. Write two plain sentences for the owner's log: what was checked and why the verdict came out this way, then the one figure to watch before the next check. No advice to trade. No em dashes.";

export type Runner = (system: string, prompt: string, model: string) => Promise<any>;

/** The real runner: the Claude Code CLI in print mode, no tools, no settings, from an empty folder. */
export const cliRunner: Runner = (system, prompt, model) => new Promise((ok, fail) => {
  const cwd = mkdtempSync(join(tmpdir(), "hom-llm-"));
  const p = execFile("claude", ["-p", "--model", model, "--system-prompt", system, "--tools", "", "--strict-mcp-config", "--setting-sources", "", "--output-format", "json"],
    { cwd, timeout: 120_000, maxBuffer: 4 << 20 }, (err, out) => {
      rmSync(cwd, { recursive: true, force: true });
      if (err) return fail(err);
      try { ok(JSON.parse(out)); } catch (e) { fail(e); }
    });
  p.stdin?.on("error", fail); // a child that exits early must not crash the agent
  p.stdin?.end(prompt);
});

export async function brief(r: any, run: Runner = cliRunner): Promise<Brief> {
  if (process.env.LLM === "off") return { measured: false, why: "turned off (LLM=off)" };
  const model = process.env.LLM_MODEL ?? "claude-sonnet-5-5";
  const t0 = Date.now();
  try {
    const j = await run(SYSTEM, JSON.stringify(digest(r)), model);
    const u = j.usage ?? {};
    const detail = { input: u.input_tokens ?? 0, cacheWrite: u.cache_creation_input_tokens ?? 0, cacheRead: u.cache_read_input_tokens ?? 0 };
    if (j.is_error || typeof j.result !== "string") throw new Error("model returned no text");
    const n = (x: unknown) => { if (typeof x !== "number" || !Number.isFinite(x) || x < 0) throw new Error("usage field missing"); return x; };
    n(u.input_tokens); n(u.output_tokens); n(j.total_cost_usd);
    return {
      measured: true, model, text: j.result.trim(),
      tokensIn: detail.input + detail.cacheWrite + detail.cacheRead, tokensOut: u.output_tokens ?? 0, tokensDetail: detail,
      usd: j.total_cost_usd, thinkingTokens: u.output_tokens_details?.thinking_tokens ?? null,
      ms: Date.now() - t0, measuredAt: new Date().toISOString(),
      source: "Claude Code CLI usage and total_cost_usd fields for this one call. Dollars are list price for these tokens; a subscription is not billed per call.",
    };
  } catch (e: any) {
    return { measured: false, why: `model unavailable: ${String(e?.message ?? e).slice(0, 120)}` };
  }
}

/** Data bought for this decision. None: every input is a public RPC read. */
export const DATA_COST = {
  x402: null as null,
  usd: 0,
  note: "No x402 payment was made. Swaps, quotes and gas come from public Ethereum RPC reads; their cost is not measured.",
};

/** Attach the note to a finished receipt. Only the new fields change. */
export async function withBrief(r: any, run: Runner = cliRunner) {
  return { ...r, ai: await brief(r, run), data: DATA_COST };
}
