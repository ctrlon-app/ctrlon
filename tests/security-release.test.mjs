import test from "node:test";
import assert from "node:assert/strict";

import {
  isPublicIpAddress,
  validateResolvedProviderHost,
} from "../src/lib/ai/egress.ts";
import {
  evaluateActionPolicy,
  evaluateMissionBudget,
} from "../src/lib/missions/action-control.ts";
import { logEvent } from "../src/lib/server/log.ts";

test("egress: blockiert private, reservierte und Metadaten-Adressen", () => {
  for (const address of [
    "127.0.0.1",
    "10.0.0.5",
    "172.16.0.1",
    "192.168.1.20",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "fe80::1",
    "fd00::1",
    "::ffff:127.0.0.1",
    "64:ff9b::1",
  ]) {
    assert.equal(isPublicIpAddress(address), false, address);
  }
});

test("egress: erlaubt öffentliche Adressen", () => {
  assert.equal(isPublicIpAddress("8.8.8.8"), true);
  assert.equal(isPublicIpAddress("1.1.1.1"), true);
  assert.equal(isPublicIpAddress("2606:4700:4700::1111"), true);
});

test("egress: direkte private IP-Literale werden abgelehnt", async () => {
  const result = await validateResolvedProviderHost("https://127.0.0.1/v1");
  assert.equal(result.ok, false);
});

test("egress: non-HTTPS und ungültige URLs werden abgelehnt", async () => {
  assert.equal((await validateResolvedProviderHost("http://api.example.com/v1")).ok, false);
  assert.equal((await validateResolvedProviderHost("nicht-eine-url")).ok, false);
});

test("egress: DNS-Rebinding auf private Adresse wird blockiert", async () => {
  const lookupFn = async () => [
    { address: "93.184.216.34", family: 4 },
    { address: "10.0.0.7", family: 4 },
  ];
  const result = await validateResolvedProviderHost(
    "https://api.example.com/v1",
    lookupFn
  );
  assert.equal(result.ok, false);
});

test("egress: öffentliche DNS-Antworten werden akzeptiert", async () => {
  const lookupFn = async () => [{ address: "93.184.216.34", family: 4 }];
  const result = await validateResolvedProviderHost(
    "https://api.example.com/v1",
    lookupFn
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.addresses, ["93.184.216.34"]);
});

test("egress: leerer DNS-Antwort verweigert", async () => {
  const result = await validateResolvedProviderHost(
    "https://api.example.com/v1",
    async () => []
  );
  assert.equal(result.ok, false);
});

const baseEvaluation = {
  actionType: "generate_result",
  costMode: "free_only",
  estimatedCostEur: 0,
  hasExplicitApproval: false,
  hasDocumentPermission: false,
  usesExternalModel: false,
  policies: [],
};

test("autonomy: assisted erzwingt Freigabe für jeden Schritt", () => {
  const result = evaluateActionPolicy({
    ...baseEvaluation,
    autonomyLevel: "assisted",
  });
  assert.equal(result.allowed, false);
  assert.equal(result.requiresApproval, true);
});

test("autonomy: controlled erlaubt risikoarme Modellschritte", () => {
  const result = evaluateActionPolicy({
    ...baseEvaluation,
    autonomyLevel: "controlled",
  });
  assert.equal(result.allowed, true);
  assert.equal(result.requiresApproval, false);
});

test("autonomy: extended lockert Approval-Policy nur für Low-Risk", () => {
  const policies = [
    {
      id: "p1",
      ruleType: "approval",
      name: "Freigabe generate_result",
      isActive: true,
      config: { requireApprovalForActions: ["generate_result"] },
    },
  ];
  const low = evaluateActionPolicy({
    ...baseEvaluation,
    autonomyLevel: "extended",
    policies,
  });
  assert.equal(low.allowed, true);
  assert.equal(low.requiresApproval, false);

  const critical = evaluateActionPolicy({
    ...baseEvaluation,
    actionType: "send_email",
    autonomyLevel: "extended",
    policies: [
      {
        id: "p2",
        ruleType: "approval",
        name: "Freigabe send_email",
        isActive: true,
        config: { requireApprovalForActions: ["send_email"] },
      },
    ],
  });
  assert.equal(critical.allowed, false);
  assert.equal(critical.requiresApproval, true);
});

test("budget: missionsweites Kostenlimit wird berücksichtigt", () => {
  const policies = [
    {
      id: "c1",
      ruleType: "cost",
      name: "Budget",
      isActive: true,
      config: { maxCostEurPerMission: 1 },
    },
  ];
  assert.equal(
    evaluateMissionBudget({
      policies,
      currentCostEur: 0.4,
      nextEstimatedEur: 0.5,
    }).allowed,
    true
  );
  const exceeded = evaluateMissionBudget({
    policies,
    currentCostEur: 0.9,
    nextEstimatedEur: 0.2,
  });
  assert.equal(exceeded.allowed, false);
  assert.equal(exceeded.limitEur, 1);
});

test("budget: ohne Kostenpolicy unbegrenzt, strengste Policy gewinnt", () => {
  assert.equal(
    evaluateMissionBudget({ policies: [], currentCostEur: 100, nextEstimatedEur: 5 })
      .allowed,
    true
  );
  const strict = evaluateMissionBudget({
    policies: [
      { id: "a", ruleType: "cost", name: "A", isActive: true, config: { maxCostEurPerMission: 5 } },
      { id: "b", ruleType: "cost", name: "B", isActive: true, config: { maxCostEurPerMission: 2 } },
    ],
    currentCostEur: 1.5,
    nextEstimatedEur: 1,
  });
  assert.equal(strict.allowed, false);
  assert.equal(strict.policyName, "B");
});

test("logging: sensible Schlüssel werden redigiert", () => {
  const original = console.log;
  let captured = "";
  console.log = (line) => {
    captured = String(line);
  };
  try {
    logEvent("info", "test.event", {
      userId: "u1",
      api_key: "secret-value",
      nested: { authorization: "Bearer abc", count: 2 },
    });
  } finally {
    console.log = original;
  }
  const parsed = JSON.parse(captured);
  assert.equal(parsed.event, "test.event");
  assert.equal(parsed.api_key, "[redacted]");
  assert.equal(parsed.nested.authorization, "[redacted]");
  assert.equal(parsed.nested.count, 2);
  assert.equal(captured.includes("secret-value"), false);
  assert.equal(captured.includes("Bearer abc"), false);
});
