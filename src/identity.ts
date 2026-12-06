// The match check that gates a move, with no network and no Node imports, so the agent and the demo page run
// the same code. Given the two names as resolved now, it returns the reason to refuse, or null to go ahead.
export type Identity = { name: string; address: string; role: string };

/** Each role record must start with this label. A swapped or blank record refuses the move. */
export const ROLE = { agent: "LP agent", orchestrator: "Orchestrator" } as const;

export function refusal(
  ids: { agent: Identity; orchestrator: Identity },
  expect: { agentAddress: string; ownerAddress: string },
): string | null {
  const { agent, orchestrator } = ids;
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  if (!same(agent.address, expect.agentAddress)) return `${agent.name} resolves to ${agent.address || "no address"}, not this agent ${expect.agentAddress}`;
  if (!same(orchestrator.address, expect.ownerAddress)) return `${orchestrator.name} resolves to ${orchestrator.address || "no address"}, not the owner in policy.json`;
  if (!agent.role.startsWith(ROLE.agent)) return `${agent.name} has role "${agent.role || "none"}", not "${ROLE.agent}"`;
  if (!orchestrator.role.startsWith(ROLE.orchestrator)) return `${orchestrator.name} has role "${orchestrator.role || "none"}", not "${ROLE.orchestrator}"`;
  return null;
}
