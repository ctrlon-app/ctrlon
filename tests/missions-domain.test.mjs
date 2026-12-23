import test from "node:test";
import assert from "node:assert/strict";

import {
  assertTransition,
  canTransition,
  getAllowedTransitions,
  isTerminalStatus,
} from "../src/lib/missions/state-machine.ts";
import { evaluateActionPolicy } from "../src/lib/missions/action-control.ts";
import { applyMissionSafetyGuards } from "../src/lib/missions/policy-guard.ts";
import {
  buildStoredStepInput,
  readStepCostAndPermission,
} from "../src/lib/missions/step-input.ts";

test("state machine: erlaubt nur definierte Übergänge", () => {
  assert.equal(canTransition("draft", "planning"), true);
  assert.equal(canTransition("draft", "completed"), false);
  assert.equal(canTransition("awaiting_confirmation", "running"), true);
  assert.equal(canTransition("completed", "running"), false);
  assert.deepEqual(getAllowedTransitions("completed"), []);
});

test("state machine: Terminalstatus korrekt erkannt", () => {
  assert.equal(isTerminalStatus("completed"), true);
  assert.equal(isTerminalStatus("failed"), true);
  assert.equal(isTerminalStatus("cancelled"), true);
  assert.equal(isTerminalStatus("running"), false);
  assert.equal(isTerminalStatus("awaiting_approval"), false);
});

test("state machine: assertTransition wirft bei ungültigem Übergang", () => {
  assert.equal(assertTransition("paused", "running"), "running");
  assert.throws(
    () => assertTransition("draft", "running"),
    /Ungültiger Missions-Zustandsübergang/
  );
});

const baseInput = {
  actionType: "analyze",
  costMode: "free_only",
  estimatedCostEur: 0,
  hasExplicitApproval: false,
  policies: [],
};

test("action control: risikoarme Aktion ist erlaubt", () => {
  const decision = evaluateActionPolicy(baseInput);
  assert.equal(decision.allowed, true);
  assert.equal(decision.riskLevel, "low");
});

test("action control: free_only blockiert kostenpflichtige Aktionen auch mit Freigabe", () => {
  const decision = evaluateActionPolicy({
    ...baseInput,
    actionType: "paid_service",
    estimatedCostEur: 0.01,
    hasExplicitApproval: true,
  });
  assert.equal(decision.allowed, false);
  assert.equal(decision.blockedByPolicy, true);
});

test("action control: user_approved_paid verlangt ausdrückliche Freigabe", () => {
  const withoutApproval = evaluateActionPolicy({
    ...baseInput,
    costMode: "user_approved_paid",
    actionType: "paid_service",
    estimatedCostEur: 1,
  });
  assert.equal(withoutApproval.allowed, false);
  assert.equal(withoutApproval.requiresApproval, true);

  const withApproval = evaluateActionPolicy({
    ...baseInput,
    costMode: "user_approved_paid",
    actionType: "paid_service",
    estimatedCostEur: 1,
    hasExplicitApproval: true,
  });
  assert.equal(withApproval.allowed, true);
});

test("action control: kritische Aktionen benötigen immer Freigabe", () => {
  for (const actionType of [
    "modify_data",
    "send_email",
    "paid_service",
    "enable_integration",
  ]) {
    const decision = evaluateActionPolicy({ ...baseInput, actionType });
    assert.equal(decision.allowed, false, actionType);
    assert.equal(decision.requiresApproval, true, actionType);
  }
});

test("action control: Dokumentanalyse benötigt Dokumentberechtigung", () => {
  const denied = evaluateActionPolicy({
    ...baseInput,
    actionType: "read_document",
  });
  assert.equal(denied.allowed, false);

  const allowed = evaluateActionPolicy({
    ...baseInput,
    actionType: "read_document",
    hasDocumentPermission: true,
  });
  assert.equal(allowed.allowed, true);
});

test("action control: Kosten-Policy blockiert über dem Limit", () => {
  const decision = evaluateActionPolicy({
    ...baseInput,
    actionType: "analyze",
    estimatedCostEur: 2,
    policies: [
      {
        id: "p1",
        ruleType: "cost",
        name: "Kostenlimit",
        isActive: true,
        config: { maxCostEurPerStep: 1 },
      },
    ],
  });
  assert.equal(decision.allowed, false);
  assert.equal(decision.blockedByPolicy, true);
});

test("action control: Approval-Policy verlangt Freigabe", () => {
  const decision = evaluateActionPolicy({
    ...baseInput,
    actionType: "analyze",
    policies: [
      {
        id: "p2",
        ruleType: "approval",
        name: "Analyse freigeben",
        isActive: true,
        config: { requireApprovalForActions: ["analyze"] },
      },
    ],
  });
  assert.equal(decision.allowed, false);
  assert.equal(decision.requiresApproval, true);
});

test("action control: Source-Policy untersagt externe Websuche", () => {
  const decision = evaluateActionPolicy({
    ...baseInput,
    actionType: "web_search",
    policies: [
      {
        id: "p3",
        ruleType: "source",
        name: "Keine externe Suche",
        isActive: true,
        config: { allowExternalWebSearch: false },
      },
    ],
  });
  assert.equal(decision.allowed, false);
  assert.equal(decision.blockedByPolicy, true);
});

test("action control: inaktive Policies werden ignoriert", () => {
  const decision = evaluateActionPolicy({
    ...baseInput,
    actionType: "web_search",
    policies: [
      {
        id: "p4",
        ruleType: "source",
        name: "Inaktiv",
        isActive: false,
        config: { allowExternalWebSearch: false },
      },
    ],
  });
  assert.equal(decision.allowed, true);
});

test("step-input: liest Kosten und Dokumentberechtigung defensiv", () => {
  assert.deepEqual(readStepCostAndPermission(null), {
    estimatedCostEur: 0,
    hasDocumentPermission: false,
  });
  assert.deepEqual(
    readStepCostAndPermission({
      estimated_cost_eur: 2.5,
      has_document_permission: true,
    }),
    { estimatedCostEur: 2.5, hasDocumentPermission: true }
  );
  assert.deepEqual(
    readStepCostAndPermission({
      estimated_cost_eur: "9",
      has_document_permission: "true",
    }),
    { estimatedCostEur: 0, hasDocumentPermission: false }
  );
  assert.deepEqual(readStepCostAndPermission({ estimated_cost_eur: -1 }), {
    estimatedCostEur: 0,
    hasDocumentPermission: false,
  });
});

test("step-input: serverseitig validierte Werte überschreiben Eingaben", () => {
  assert.deepEqual(
    buildStoredStepInput(
      { estimated_cost_eur: 999, has_document_permission: true, note: "x" },
      1.5,
      false
    ),
    {
      note: "x",
      estimated_cost_eur: 1.5,
      has_document_permission: false,
    }
  );
});

test("policy-guard: byok_only verlangt Freigabe bei Kosten", () => {
  const input = {
    ...baseInput,
    costMode: "byok_only",
    actionType: "analyze",
    estimatedCostEur: 0.5,
  };
  const decision = applyMissionSafetyGuards(
    input,
    evaluateActionPolicy(input)
  );
  assert.equal(decision.allowed, false);
  assert.equal(decision.requiresApproval, true);
});

test("policy-guard: externe Modelle unter EU-/Zero-Retention-Policy benötigen Freigabe", () => {
  const input = {
    ...baseInput,
    actionType: "analyze",
    usesExternalModel: true,
    policies: [
      {
        id: "p5",
        ruleType: "privacy",
        name: "EU/Zero-Retention",
        isActive: true,
        config: { requireEuOrZeroRetention: true },
      },
    ],
  };
  const decision = applyMissionSafetyGuards(
    input,
    evaluateActionPolicy(input)
  );
  assert.equal(decision.allowed, false);
  assert.equal(decision.requiresApproval, true);
});

test("policy-guard: externe Modelle ohne Privacy-Policy bleiben erlaubt", () => {
  const input = {
    ...baseInput,
    actionType: "analyze",
    usesExternalModel: true,
  };
  const decision = applyMissionSafetyGuards(
    input,
    evaluateActionPolicy(input)
  );
  assert.equal(decision.allowed, true);
});
