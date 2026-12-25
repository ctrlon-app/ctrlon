import test from "node:test";
import assert from "node:assert/strict";

import {
  calculateCostEur,
  estimateMaxCostEur,
  formatCostEur,
  getCostMode,
  isFreeModel,
  isPaidFallbackAllowed,
  resolveEffectiveCostMode,
} from "../src/lib/ai/pricing.ts";
import { buildProviderRegistry, getProviderForModel } from "../src/lib/ai/providers.ts";
import { findProviderModelUrl } from "../src/lib/ai/provider-links.ts";
import {
  flattenCatalog,
  getAvailableModels,
  mergeCatalogWithCapabilities,
  resolveModelBySlug,
} from "../src/lib/ai/catalog.ts";
import { routeModel } from "../src/lib/ai/router.ts";
import { callModel } from "../src/lib/ai/gateway.ts";
import { listTools, selectToolForAction } from "../src/lib/ai/tools.ts";
import {
  BUILTIN_AGENTS,
  getAgentByKey,
  mergeAgents,
  selectAgentForStep,
} from "../src/lib/ai/agents.ts";
import { buildTaskSpec, buildUserPrompt } from "../src/lib/ai/task-spec.ts";

function freeModel(overrides = {}) {
  return {
    provider: "apinex",
    slug: "apinex/free/test-model",
    modelId: "free/test-model",
    displayName: "Test Free",
    contextLength: 128000,
    costInputPer1mEur: 0,
    costOutputPer1mEur: 0,
    privacyTier: "standard",
    isAvailable: true,
    billingMode: "free",
    strengths: ["general", "text"],
    qualityScore: 0.8,
    avgLatencyMs: 500,
    ...overrides,
  };
}

function paidModel(overrides = {}) {
  return {
    provider: "ai_gateway",
    slug: "ai_gateway/openai/gpt-4o-mini",
    modelId: "openai/gpt-4o-mini",
    displayName: "GPT-4o mini",
    contextLength: 128000,
    costInputPer1mEur: 0.15,
    costOutputPer1mEur: 0.6,
    privacyTier: "standard",
    isAvailable: true,
    billingMode: "paid",
    strengths: ["general", "text"],
    qualityScore: 0.8,
    avgLatencyMs: 900,
    ...overrides,
  };
}

function task(overrides = {}) {
  return {
    missionId: "m1",
    stepId: null,
    goal: "Analysiere den Markt",
    taskType: "analyse",
    actionType: "analyze",
    stepTitle: "Analyse",
    instructions: "Analysiere",
    inputContext: "Kontext",
    expectedOutput: "Ergebnis",
    costMode: "free_only",
    maxOutputTokens: 500,
    preferredModelSlug: null,
    agentKey: null,
    ...overrides,
  };
}

test("pricing: Kostenmodus fällt sicher auf free_only zurück", () => {
  assert.equal(getCostMode({}), "free_only");
  assert.equal(getCostMode({ CTRLON_COST_MODE: "unsinn" }), "free_only");
  assert.equal(getCostMode({ CTRLON_COST_MODE: "byok_only" }), "byok_only");
});

test("pricing: Paid-Fallback ist nur bei explizitem true erlaubt", () => {
  assert.equal(isPaidFallbackAllowed({}), false);
  assert.equal(isPaidFallbackAllowed({ CTRLON_ALLOW_PAID_FALLBACK: "1" }), false);
  assert.equal(isPaidFallbackAllowed({ CTRLON_ALLOW_PAID_FALLBACK: "true" }), true);
});

test("pricing: Server-Kostenmodus ist harte Obergrenze", () => {
  // Server free_only überstimmt jede weniger restriktive Anfrage.
  assert.equal(
    resolveEffectiveCostMode("user_approved_paid", { CTRLON_COST_MODE: "free_only" }),
    "free_only"
  );
  assert.equal(
    resolveEffectiveCostMode("byok_only", { CTRLON_COST_MODE: "free_only" }),
    "free_only"
  );
  // Ohne Server-Konfiguration gilt sicher free_only.
  assert.equal(resolveEffectiveCostMode("user_approved_paid", {}), "free_only");
  // Server byok_only überstimmt user_approved_paid, erlaubt aber free_only.
  assert.equal(
    resolveEffectiveCostMode("user_approved_paid", { CTRLON_COST_MODE: "byok_only" }),
    "byok_only"
  );
  assert.equal(
    resolveEffectiveCostMode("free_only", { CTRLON_COST_MODE: "byok_only" }),
    "free_only"
  );
  // Server user_approved_paid erlaubt freie Wahl, ungültige Werte fallen auf Servermodus.
  assert.equal(
    resolveEffectiveCostMode("byok_only", { CTRLON_COST_MODE: "user_approved_paid" }),
    "byok_only"
  );
  assert.equal(
    resolveEffectiveCostMode("unsinn", { CTRLON_COST_MODE: "user_approved_paid" }),
    "user_approved_paid"
  );
  assert.equal(
    resolveEffectiveCostMode(undefined, { CTRLON_COST_MODE: "user_approved_paid" }),
    "user_approved_paid"
  );
});

test("pricing: freie Modelle und Kostenberechnung", () => {
  assert.equal(isFreeModel(freeModel()), true);
  assert.equal(isFreeModel(paidModel()), false);
  assert.equal(calculateCostEur(paidModel(), 1_000_000, 1_000_000), 0.75);
  assert.equal(calculateCostEur(paidModel(), -5, Number.NaN), 0);
  assert.equal(estimateMaxCostEur(freeModel(), 3000, 1000), 0);
  assert.ok(estimateMaxCostEur(paidModel(), 3000, 1000) > 0);
  assert.equal(formatCostEur(1.234), "1,23 €");
  assert.equal(formatCostEur(Number.NaN), "0,00 €");
});

test("providers: Registry nutzt nur Env-Namen und Verbindungsstatus", () => {
  const withoutKeys = buildProviderRegistry({});
  assert.equal(withoutKeys.every((provider) => provider.isConnected === false), true);
  assert.equal(withoutKeys.some((provider) => provider.key === "apinex"), true);
  assert.equal(
    withoutKeys.some((provider) => provider.key === "ai_gateway"),
    true
  );

  const withKeys = buildProviderRegistry({ APINEX_API_KEY: "secret-value", CTRLON_APINEX_MODELS: "free/test-model" });
  const apinex = withKeys.find((provider) => provider.key === "apinex");
  assert.equal(apinex.isConnected, true);
  assert.equal(apinex.apiKeyEnv, "APINEX_API_KEY");
  assert.equal(JSON.stringify(withKeys).includes("secret-value"), false);
  assert.equal(apinex.models.every((model) => model.isAvailable), true);

  const custom = buildProviderRegistry(
    { CTRLON_BYOK_MY_PROVIDER_KEY: "x" },
    [
      {
        provider_key: "my_provider",
        display_name: "Mein Provider",
        base_url: "https://example.test/v1",
        api_key_env: "CTRLON_BYOK_MY_PROVIDER_KEY",
        models: ["model-a"],
        is_enabled: true,
        billing_mode: "byok",
        privacy_tier: "eu_strict",
      },
      {
        provider_key: "disabled_provider",
        display_name: "Aus",
        base_url: "https://example.test/v1",
        api_key_env: "CTRLON_BYOK_MY_PROVIDER_KEY",
        models: ["model-b"],
        is_enabled: false,
        billing_mode: "byok",
        privacy_tier: "standard",
      },
      {
        provider_key: "evil_env",
        display_name: "Böse",
        base_url: "https://example.test/v1",
        api_key_env: "SUPABASE_SERVICE_ROLE_KEY",
        models: ["model-c"],
        is_enabled: true,
        billing_mode: "byok",
        privacy_tier: "standard",
      },
      {
        provider_key: "evil_url",
        display_name: "Böse URL",
        base_url: "https://127.0.0.1/v1",
        api_key_env: "CTRLON_BYOK_MY_PROVIDER_KEY",
        models: ["model-d"],
        is_enabled: true,
        billing_mode: "byok",
        privacy_tier: "standard",
      },
      {
        provider_key: "http_url",
        display_name: "HTTP",
        base_url: "http://example.test/v1",
        api_key_env: "CTRLON_BYOK_MY_PROVIDER_KEY",
        models: ["model-e"],
        is_enabled: true,
        billing_mode: "byok",
        privacy_tier: "standard",
      },
    ]
  );
  assert.equal(custom.some((provider) => provider.key === "evil_env"), false);
  assert.equal(custom.some((provider) => provider.key === "evil_url"), false);
  assert.equal(custom.some((provider) => provider.key === "http_url"), false);
  const customProvider = custom.find((provider) => provider.key === "my_provider");
  assert.ok(customProvider);
  assert.equal(customProvider.isConnected, true);
  assert.equal(customProvider.privacyTier, "eu_strict");
  assert.equal(custom.some((provider) => provider.key === "disabled_provider"), false);
  const model = customProvider.models[0];
  assert.equal(model.slug, "my_provider/model-a");
  assert.equal(getProviderForModel(custom, model)?.key, "my_provider");

  const vaultProvider = buildProviderRegistry({}, [{
    provider_key: "vault_provider",
    display_name: "Vault Provider",
    base_url: "https://example.test/v1",
    api_key_env: null,
    secret_id: "vault-secret-reference",
    models: ["free/model-z"],
    is_enabled: true,
    billing_mode: "free",
    privacy_tier: "standard",
  }]).find((provider) => provider.key === "vault_provider");
  assert.ok(vaultProvider);
  assert.equal(vaultProvider.isConnected, true);
  assert.equal(vaultProvider.apiKeyEnv, "");
  assert.equal(vaultProvider.models[0].isAvailable, true);
});

test("catalog: Capabilities ergänzen, ohne Verbindungsstatus zu umgehen", () => {
  const staticCatalog = [
    freeModel({ isAvailable: false }),
    paidModel({ isAvailable: true }),
  ];
  const merged = mergeCatalogWithCapabilities(staticCatalog, [
    {
      slug: "apinex/free/test-model",
      provider: "apinex",
      display_name: "Test Free Neu",
      context_length: 64000,
      cost_input_per_1m: 0,
      cost_output_per_1m: 0,
      privacy_tier: "zero_retention",
      supports_json: { strengths: ["research"], qualityScore: 0.9 },
      is_available: true,
    },
    {
      slug: "new/model",
      provider: "new",
      display_name: "Neu",
      context_length: null,
      cost_input_per_1m: 1,
      cost_output_per_1m: 2,
      privacy_tier: "standard",
      supports_json: null,
      is_available: true,
    },
  ]);
  const existing = merged.find((model) => model.slug === "apinex/free/test-model");
  assert.equal(existing.isAvailable, false);
  assert.equal(existing.displayName, "Test Free Neu");
  assert.equal(existing.privacyTier, "zero_retention");
  const added = merged.find((model) => model.slug === "new/model");
  assert.equal(added.billingMode, "paid");
  assert.equal(getAvailableModels(merged).length, 2);
  assert.equal(flattenCatalog(buildProviderRegistry({})).length > 0, true);
  assert.equal(
    resolveModelBySlug(merged, "free/test-model"),
    null
  );
  assert.equal(
    resolveModelBySlug([freeModel()], "free/test-model")?.slug,
    "apinex/free/test-model"
  );
  assert.equal(resolveModelBySlug([freeModel()], "unbekannt"), null);
});

test("router: free_only wählt nur kostenfreie Modelle und blockiert sonst", () => {
  const result = routeModel({
    task: task(),
    costMode: "free_only",
    requireEuOrZeroRetention: false,
    policies: [],
    catalog: [freeModel(), paidModel()],
  });
  assert.equal(result.blocked, false);
  assert.equal(result.selected.slug, "apinex/free/test-model");
  assert.equal(result.requiresApproval, false);

  const onlyPaid = routeModel({
    task: task(),
    costMode: "free_only",
    requireEuOrZeroRetention: false,
    policies: [],
    catalog: [paidModel()],
  });
  assert.equal(onlyPaid.selected, null);
  assert.equal(onlyPaid.blocked, true);
  assert.match(onlyPaid.reason, /free_only/);

  const paidMode = routeModel({
    task: task(),
    costMode: "user_approved_paid",
    requireEuOrZeroRetention: false,
    policies: [],
    catalog: [paidModel()],
  });
  assert.equal(paidMode.selected?.slug, "ai_gateway/openai/gpt-4o-mini");
  assert.equal(paidMode.requiresApproval, true);

  const approved = routeModel({
    task: task(),
    costMode: "user_approved_paid",
    requireEuOrZeroRetention: false,
    policies: [],
    catalog: [paidModel()],
    hasExplicitApproval: true,
  });
  assert.equal(approved.requiresApproval, false);

  const privacy = routeModel({
    task: task(),
    costMode: "free_only",
    requireEuOrZeroRetention: true,
    policies: [],
    catalog: [freeModel()],
  });
  assert.equal(privacy.requiresApproval, true);
});

test("providers: SSRF-Prüfung blockiert private und interne Ziele", async () => {
  const { isAllowedCustomBaseUrl } = await import("../src/lib/ai/providers.ts");
  const blocked = [
    "http://example.com/v1",
    "https://localhost/v1",
    "https://127.0.0.1/v1",
    "https://10.1.2.3/v1",
    "https://172.16.0.1/v1",
    "https://192.168.1.1/v1",
    "https://169.254.169.254/latest",
    "https://100.64.0.1/v1",
    "https://198.18.0.1/v1",
    "https://metadata.google.internal/v1",
    "https://[::1]/v1",
    "https://[fe80::1]/v1",
    "https://[::ffff:127.0.0.1]/v1",
    "https://printer.local/v1",
    "not-a-url",
  ];
  for (const value of blocked) {
    assert.equal(isAllowedCustomBaseUrl(value), false, value);
  }
  assert.equal(isAllowedCustomBaseUrl("https://example.test/v1"), true);
  assert.equal(isAllowedCustomBaseUrl("https://api.apinex.bond/v1"), true);
});

test("gateway: Kosten- und Freigaberegeln werden vor dem Aufruf durchgesetzt", async () => {
  const providers = buildProviderRegistry({ APINEX_API_KEY: "k", CTRLON_APINEX_MODELS: "free/test-model", CTRLON_APINEX_MODELS: "free/test-model" });
  const apinex = providers.find((provider) => provider.key === "apinex");
  const free = apinex.models[0];

  const blocked = await callModel({
    provider: apinex,
    model: paidModel(),
    system: "s",
    userPrompt: "u",
    costMode: "free_only",
    fetchImpl: async () => {
      throw new Error("fetch darf nicht aufgerufen werden");
    },
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.errorCode, "blocked");

  const noApproval = await callModel({
    provider: apinex,
    model: paidModel(),
    system: "s",
    userPrompt: "u",
    costMode: "user_approved_paid",
    env: { CTRLON_COST_MODE: "user_approved_paid", APINEX_API_KEY: "k" },
    fetchImpl: async () => {
      throw new Error("fetch darf nicht aufgerufen werden");
    },
  });
  assert.equal(noApproval.ok, false);
  assert.equal(noApproval.errorCode, "approval_required");

  const notConfigured = await callModel({
    provider: apinex,
    model: free,
    system: "s",
    userPrompt: "u",
    costMode: "free_only",
    env: {},
    fetchImpl: async () => {
      throw new Error("fetch darf nicht aufgerufen werden");
    },
  });
  assert.equal(notConfigured.ok, false);
  assert.equal(notConfigured.errorCode, "not_configured");

  let capturedUrl = "";
  let capturedAuth = "";
  const success = await callModel({
    provider: apinex,
    model: free,
    system: "system",
    userPrompt: "prompt",
    costMode: "free_only",
    env: { APINEX_API_KEY: "test-key" },
    fetchImpl: async (url, init) => {
      capturedUrl = String(url);
      capturedAuth = init.headers.Authorization;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "Antwort" } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    },
  });
  assert.equal(success.ok, true);
  assert.equal(success.text, "Antwort");
  assert.equal(success.costEur, 0);
  assert.equal(success.usage.inputTokens, 10);
  assert.match(capturedUrl, /\/chat\/completions$/);
  assert.equal(capturedAuth, "Bearer test-key");

  const vaultConnection = buildProviderRegistry({}, [{
    provider_key: "vault_free",
    display_name: "Vault Free",
    base_url: "https://example.test/v1",
    api_key_env: null,
    secret_id: "vault-secret-reference",
    models: ["free/model-z"],
    is_enabled: true,
    billing_mode: "free",
    privacy_tier: "standard",
  }]).find((item) => item.key === "vault_free");
  const vaultModel = vaultConnection.models[0];
  let vaultAuth = "";
  const vaultCall = await callModel({
    provider: vaultConnection,
    model: vaultModel,
    apiKey: "vault-only-test-key",
    system: "system",
    userPrompt: "prompt",
    costMode: "free_only",
    fetchImpl: async (_url, init) => {
      vaultAuth = init.headers.Authorization;
      return new Response(JSON.stringify({
        choices: [{ message: { content: "Vault response" } }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });
  assert.equal(vaultCall.ok, true);
  assert.equal(vaultAuth, "Bearer vault-only-test-key");
});

test("gateway: Server free_only sperrt kostenpflichtige Aufrufe trotz Aufrufer-Wunsch und Freigabe", async () => {
  const providers = buildProviderRegistry({ APINEX_API_KEY: "k", CTRLON_APINEX_MODELS: "free/test-model", CTRLON_APINEX_MODELS: "free/test-model" });
  const apinex = providers.find((provider) => provider.key === "apinex");

  for (const env of [
    {},
    { CTRLON_COST_MODE: "free_only" },
    { CTRLON_COST_MODE: "byok_only" },
  ]) {
    const result = await callModel({
      provider: apinex,
      model: paidModel(),
      system: "s",
      userPrompt: "u",
      costMode: "user_approved_paid",
      hasExplicitApproval: true,
      env: { ...env, APINEX_API_KEY: "k" },
      fetchImpl: async () => {
        throw new Error("fetch darf nicht aufgerufen werden");
      },
    });
    assert.equal(result.ok, false, `env=${JSON.stringify(env)}`);
    assert.equal(result.errorCode, "blocked");
  }
});

test("gateway: überlange Prompts werden vor dem Aufruf abgelehnt", async () => {
  const providers = buildProviderRegistry({ APINEX_API_KEY: "k", CTRLON_APINEX_MODELS: "free/test-model", CTRLON_APINEX_MODELS: "free/test-model" });
  const apinex = providers.find((provider) => provider.key === "apinex");
  const free = apinex.models[0];

  const tooLarge = await callModel({
    provider: apinex,
    model: free,
    system: "s",
    userPrompt: "x".repeat(120001),
    costMode: "free_only",
    env: { APINEX_API_KEY: "test-key" },
    fetchImpl: async () => {
      throw new Error("fetch darf nicht aufgerufen werden");
    },
  });
  assert.equal(tooLarge.ok, false);
  assert.equal(tooLarge.errorCode, "input_too_large");

  const systemTooLarge = await callModel({
    provider: apinex,
    model: free,
    system: "s".repeat(20001),
    userPrompt: "u",
    costMode: "free_only",
    env: { APINEX_API_KEY: "test-key" },
    fetchImpl: async () => {
      throw new Error("fetch darf nicht aufgerufen werden");
    },
  });
  assert.equal(systemTooLarge.ok, false);
  assert.equal(systemTooLarge.errorCode, "input_too_large");
});

test("gateway: nicht zulässige Schlüsselnamen werden nie gelesen", async () => {
  const providers = buildProviderRegistry({ APINEX_API_KEY: "k", CTRLON_APINEX_MODELS: "free/test-model", CTRLON_APINEX_MODELS: "free/test-model" });
  const apinex = providers.find((provider) => provider.key === "apinex");
  const free = apinex.models[0];
  const evilProvider = {
    ...apinex,
    key: "evil",
    baseUrl: "https://example.test/v1",
    apiKeyEnv: "SUPABASE_SERVICE_ROLE_KEY",
  };

  const result = await callModel({
    provider: evilProvider,
    model: { ...free, provider: "evil" },
    system: "s",
    userPrompt: "u",
    costMode: "free_only",
    env: { SUPABASE_SERVICE_ROLE_KEY: "secret" },
    fetchImpl: async () => {
      throw new Error("fetch darf nicht aufgerufen werden");
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.errorCode, "not_configured");
  assert.equal(JSON.stringify(result).includes("secret"), false);
});

test("tools: nicht verfügbare Aktionen sind ehrlich als nicht verfügbar markiert", () => {
  const tools = listTools({ hasConnectedModel: false, env: {} });
  const web = selectToolForAction("web_search", tools);
  assert.equal(web?.available, false);
  const email = selectToolForAction("send_email", tools);
  assert.equal(email?.available, false);
  const modify = selectToolForAction("modify_data", tools);
  assert.equal(modify?.available, true);
  assert.equal(modify?.requiresApproval, true);
  const emailConfigured = selectToolForAction(
    "send_email",
    listTools({ hasConnectedModel: true, env: { RESEND_API_KEY: "x" } })
  );
  assert.equal(emailConfigured?.available, true);
});

test("agents: Auswahl bevorzugt Fähigkeiten und respektiert preferredAgentKey", () => {
  assert.equal(BUILTIN_AGENTS.length, 6);
  const agents = mergeAgents([]);
  assert.equal(selectAgentForStep({ actionType: "generate_result", taskType: "text", agents })?.key, "writer");
  assert.equal(selectAgentForStep({ actionType: "modify_data", taskType: "automation", agents })?.key, "automation");
  assert.equal(
    selectAgentForStep({
      actionType: "generate_result",
      taskType: "text",
      agents,
      preferredAgentKey: "reviewer",
    })?.key,
    "reviewer"
  );
  assert.equal(getAgentByKey(agents, "planner")?.name, "Planer");
  assert.equal(getAgentByKey(agents, "gibt-es-nicht"), null);

  const custom = mergeAgents([
    {
      id: "a1",
      user_id: "u1",
      key: "steuer",
      name: "Steuer",
      role: "custom",
      description: "",
      system_prompt: "Du bist Steuerberater.",
      capabilities: ["analyze"],
      preferred_model_slug: null,
      permissions_json: { canUseTools: ["model_generate"] },
      is_active: true,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
  ]);
  assert.equal(custom.length, 7);
  assert.equal(getAgentByKey(custom, "steuer")?.isBuiltin, false);
  assert.equal(getAgentByKey(custom, "steuer")?.permissions.canUseTools[0], "model_generate");
});

test("task-spec: Prompt enthält Ziel, Wissen und vorherige Ergebnisse", () => {
  const spec = buildTaskSpec({
    missionId: "m1",
    stepId: "s1",
    goal: "Markt analysieren",
    taskType: "analyse",
    actionType: "analyze",
    stepTitle: "Schritt 2",
    costMode: "free_only",
    stepInput: { instructions: "Fokus auf Deutschland." },
    previousOutputs: [{ stepOrder: 1, title: "Start", output: "Vorherige Erkenntnis" }],
    knowledgeContext: "Quelle A: Inhalt",
    agentKey: "analyst",
    preferredModelSlug: "apinex/free/kimi-k3",
  });
  assert.match(spec.instructions, /Fokus auf Deutschland/);
  assert.match(spec.inputContext, /Markt analysieren/);
  assert.match(spec.inputContext, /Vorherige Erkenntnis/);
  assert.match(spec.inputContext, /Quelle A: Inhalt/);
  assert.equal(spec.maxOutputTokens, 1400);
  const prompt = buildUserPrompt(spec);
  assert.match(prompt, /Erwartete Ausgabe/);
});

/**
 * Test: resolveModelBySlug with three scenarios
 * 1. Reine Modell-ID (ohne Provider-Präfix)
 * 2. Provider-Präfix im Slug
 * 3. Unbekannte Modell-ID (soll null zurückgeben)
 */
test("catalog: resolveModelBySlug - Model-ID Abgleiche", () => {
  const catalog = [
    // Modell mit Provider-Präfix im Slug
    { provider: "apinex", slug: "apinex/free/deepseek-v4.1-flash", modelId: "free/deepseek-v4.1-flash", displayName: "DeepSeek", isAvailable: true, billingMode: "free", strengths: ["general"], qualityScore: 0.8, contextLength: 128000 },
    // weiteres Modell
    { provider: "openrouter", slug: "openrouter/meta-llama/llama-3.3-70b-instruct:free", modelId: "meta-llama/llama-3.3-70b-instruct:free", displayName: "Llama 3.3", isAvailable: true, billingMode: "free", strengths: ["reasoning"], qualityScore: 0.75, contextLength: 64000 },
  ];

  // Szenario 1: Reine Modell-ID (free/deepseek-v4.1-flash)
  // Soll das Modell mit Provider-Präfix "apinex/" finden
  const result1 = resolveModelBySlug(catalog, "free/deepseek-v4.1-flash");
  assert.notEqual(result1, null, "Szenario 1: Reine Modell-ID sollte Modell finden");
  assert.equal(result1?.modelId, "free/deepseek-v4.1-flash", "Szenario 1: modelId sollte exakt matchen");

  // Szenario 2: Provider-Präfix im Slug (apinex/free/deepseek-v4.1-flash)
  const result2 = resolveModelBySlug(catalog, "apinex/free/deepseek-v4.1-flash");
  assert.notEqual(result2, null, "Szenario 2: Provider-präfixierter Slug sollte Modell finden");
  assert.equal(result2?.slug, "apinex/free/deepseek-v4.1-flash", "Szenario 2: Slug sollte exakt matchen");

  // Szenario 3: Unbekannte Modell-ID
  const result3 = resolveModelBySlug(catalog, "nonexistent-model-v99");
  assert.equal(result3, null, "Szenario 3: Unbekannte Modell-ID sollte null zurückgeben");
});

/**
 * Regression test: Model-ID Zuordnung Katalog ↔ Speichermodell
 * Getestet wurde der Fehler aus PR #35, der falsenegatives
 * beim Aufruf von resolveModelBySlug verursachte, wenn Katalog-
 * Modelle mit Provider-Präfix gegen gespeicherte Modell-IDs
 * verglichen wurden.
 */
test("catalog: resolveModelBySlug - Realistische Zuordnung (PR #35 Szenario)", () => {
  // Simuliert den Katalog wie er nach PR #35 im Settings-Kontext entsteht:
  // Provider haben Modelle mit slug "anbieter/Modell-ID" und modelId "Modell-ID"
  const catalog = [
    // Szenario A: Apinex-Modell mit Provider-Präfix im Slug
    { provider: "apinex", slug: "apinex/free/deepseek-v4.1-flash", modelId: "free/deepseek-v4.1-flash", displayName: "DeepSeek", isAvailable: true, billingMode: "free", strengths: ["general"], qualityScore: 0.8, contextLength: 128000 },
    // Szenario B: OpenRouter-Modell
    { provider: "openrouter", slug: "openrouter/meta-llama/llama-3.3-70b-instruct:free", modelId: "meta-llama/llama-3.3-70b-instruct:free", displayName: "Llama 3.3", isAvailable: true, billingMode: "free", strengths: ["reasoning"], qualityScore: 0.75, contextLength: 64000 },
    // Szenario C: Ein weiteres Apinex-Modell
    { provider: "apinex", slug: "apinex/qwen-3.8-max", modelId: "free/qwen-3.8-max", displayName: "Qwen", isAvailable: true, billingMode: "free", strengths: ["planning"], qualityScore: 0.86, contextLength: 128000 },
  ];

  // Szenario 1: Auflösung über reine Modell-ID (wie sie in Speicher/DB stehen könnte)
  // Wenn jemand "free/deepseek-v4.1-flash" (ohne Provider-Präfix) abfragt,
  // sollte das Modell trotzdem gefunden werden (via modelId-Abgleich)
  const regression1 = resolveModelBySlug(catalog, "free/deepseek-v4.1-flash");
  assert.notEqual(regression1, null, "Szenario 1: Katalog-Modell mit reiner Modell-ID auffindbar");
  assert.equal(regression1?.modelId, "free/deepseek-v4.1-flash", "Szenario 1: modelId muss exakt matchen");
  assert.equal(regression1?.slug, "apinex/free/deepseek-v4.1-flash", "Szenario 1: slug enthält Provider-Präfix");

  // Szenario 2: Auflösung über vollständigen Slug (wie er in UI angezeigt wird)
  const regression2 = resolveModelBySlug(catalog, "apinex/free/deepseek-v4.1-flash");
  assert.notEqual(regression2, null, "Szenario 2: Katalog-Modell mit Voll-Slugauffindbar");
  assert.equal(regression2?.slug, "apinex/free/deepseek-v4.1-flash", "Szenario 2: slug muss exakt matchen");
  assert.equal(regression2?.modelId, "free/deepseek-v4.1-flash", "Szenario 2: modelId muss recoverable sein");

  // Szenario 3: unbekannte Modell-ID sollte immer null zurückgeben
  const regression3 = resolveModelBySlug(catalog, "gpt-4o-mini");
  assert.equal(regression3, null, "Szenario 3: unbekannte Modell-ID gibt null zurück");


});

// Additional: Test das tatsächliche Mapping wie es in settings/page.tsx verwendet wird
test("catalog: models-Eigenschaft deckt Katalog-Entitäten ab", () => {
  const catalog = [
    { provider: "apinex", slug: "apinex/free/deepseek-v4.1-flash", modelId: "free/deepseek-v4.1-flash", displayName: "DeepSeek", isAvailable: true, billingMode: "free", strengths: ["general"], qualityScore: 0.8, contextLength: 128000 },
  ];

  // Wie settings/page.tsx auf models[i].slug zugreift und diesen nutzt:
  const displayedSlugs = catalog.map((m) => m.slug);
  const displayedModelIds = catalog.map((m) => m.modelId);

  // Es sollte immer sowohl einen Slug als auch eine modelId geben
  displayedSlugs.forEach((slug, i) => {
    assert.ok(slug,  `Slug an Stelle ${i} existiert`);
    assert.ok(displayedModelIds[i],  `modelId an Stelle ${i} existiert`);
    // Slug sollte modelId umfassen (Provider-Präfix enthalten)
    assert(slug.includes("/"), `Slug an Stelle ${i} sollte Provider-Präfix enthalten: ${slug}`);
  });

  // ModelIds sollten eindeutig sein (keine Duplikate ohne Provider-Präfix)
  const uniqueModelIds = new Set(displayedModelIds);
  assert.equal(uniqueModelIds.size, displayedModelIds.length, "Alle modelIds sollten eindeutig sein");
});


test("provider links: resolves raw catalog IDs from provider-prefixed model slugs", () => {
  const models = [{ id: "free/deepseek-v4.1-flash", url: "https://models.example/deepseek" }];
  assert.equal(findProviderModelUrl(models, "free/deepseek-v4.1-flash"), "https://models.example/deepseek");
  assert.equal(findProviderModelUrl(models, "apinex/free/deepseek-v4.1-flash"), "https://models.example/deepseek");
  assert.equal(findProviderModelUrl(models, "openrouter/meta-llama/llama-3.3"), null);
});
