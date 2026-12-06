import { test } from "node:test";
import assert from "node:assert/strict";
import { refusal } from "../src/identity.ts";

const AGENT = "0x37Bec7930DD8e03dc6c243f7cfDed07c36B8f3a7", OWNER = "0x2E0000a9e4F78810C3208837518CAcbD55897aE5";
const lp = { name: "holdormove-lp.eth", address: AGENT, role: "LP agent. Sends only moves the orchestrator signed." };
const orch = { name: "holdormove-orchestrator.eth", address: OWNER, role: "Orchestrator. Signs or refuses the LP agent's plans." };
const expect = { agentAddress: AGENT, ownerAddress: OWNER };

test("both names match their keys and roles: go ahead", () => {
  assert.equal(refusal({ agent: lp, orchestrator: orch }, { agentAddress: AGENT.toLowerCase(), ownerAddress: OWNER }), null);
});
test("the agent's name points elsewhere: refuse", () => {
  assert.match(refusal({ agent: { ...lp, address: OWNER }, orchestrator: orch }, expect)!, /not this agent/);
});
test("the orchestrator's name points elsewhere: refuse", () => {
  assert.match(refusal({ agent: lp, orchestrator: { ...orch, address: AGENT } }, expect)!, /not the owner/);
});
test("names swapped: refuse", () => {
  assert.ok(refusal({ agent: orch, orchestrator: lp }, expect));
});
test("right address, wrong or blank role record: refuse", () => {
  assert.match(refusal({ agent: { ...lp, role: "Orchestrator. Signs." }, orchestrator: orch }, expect)!, /not "LP agent"/);
  assert.match(refusal({ agent: lp, orchestrator: { ...orch, role: "" } }, expect)!, /role "none"/);
});

test("an unregistered name: refuse, and say it has no address", () => {
  assert.match(refusal({ agent: { name: "nobody.eth", address: "", role: "" }, orchestrator: orch }, expect)!, /no address/);
});
