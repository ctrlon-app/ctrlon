import test from "node:test";
import assert from "node:assert/strict";

import { selectChatModel } from "../src/lib/ai/chat-policy.ts";
import { buildProviderRegistry } from "../src/lib/ai/providers.ts";
import { flattenCatalog } from "../src/lib/ai/catalog.ts";

function build(env, customRows = []) {
  const providers = buildProviderRegistry(env, customRows);
  const catalog = flattenCatalog(providers);
  return { providers, catalog };
}

test("chat-policy: free_only ignoriert kostenpflichtiges konfiguriertes Modell und nutzt freies Modell", () => {
  const env = {
    APINEX_API_KEY: "test-key",
    CTRLON_APINEX_MODELS: "free/deepseek-v4.1-flash,free/glm-5.3-flash,free/qwen-3.8-max,free/kimi-k3",
    AI_GATEWAY_API_KEY: "test-gateway-key",
    CTRLON_CHAT_MODEL: "openai/gpt-4o-mini",
    CTRLON_COST_MODE: "free_only",
  };
  const { providers, catalog } = build(env);
  const selection = selectChatModel({ env, providers, catalog });
  assert.equal(selection.ok, true);
  assert.equal(selection.costMode, "free_only");
  assert.equal(selection.model.provider, "apinex");
  assert.equal(selection.model.billingMode, "free");
  assert.match(selection.configuredModelRejected ?? "", /kostenpflichtig/);
  assert.notEqual(selection.model.provider, "ai_gateway");
});

test("chat-policy: free_only ohne freies Modell blockiert ehrlich statt Paid-Fallback", () => {
  const env = {
    AI_GATEWAY_API_KEY: "test-gateway-key",
    CTRLON_CHAT_MODEL: "openai/gpt-4o-mini",
    CTRLON_COST_MODE: "free_only",
    CTRLON_ALLOW_PAID_FALLBACK: "false",
  };
  const { providers, catalog } = build(env);
  const selection = selectChatModel({ env, providers, catalog });
  assert.equal(selection.ok, false);
  assert.equal(selection.code, "no_free_model");
  assert.match(selection.error, /free_only/);
  assert.match(selection.error, /kostenpflichtig/);
});

test("chat-policy: CTRLON_ALLOW_PAID_FALLBACK=true umgeht keine Kostenregeln", () => {
  for (const costMode of ["free_only", "byok_only", "user_approved_paid"]) {
    const env = {
      AI_GATEWAY_API_KEY: "test-gateway-key",
      CTRLON_CHAT_MODEL: "openai/gpt-4o-mini",
      CTRLON_COST_MODE: costMode,
      CTRLON_ALLOW_PAID_FALLBACK: "true",
    };
    const { providers, catalog } = build(env);
    const selection = selectChatModel({ env, providers, catalog });
    assert.equal(selection.ok, false, `Modus ${costMode} darf nicht auf Paid fallbacken`);
    assert.equal(selection.code, "no_free_model");
  }
});

test("chat-policy: ungültiger Kostenmodus fällt sicher auf free_only zurück", () => {
  const env = {
    AI_GATEWAY_API_KEY: "test-gateway-key",
    CTRLON_COST_MODE: "unlimited_paid",
  };
  const { providers, catalog } = build(env);
  const selection = selectChatModel({ env, providers, catalog });
  assert.equal(selection.ok, false);
  assert.equal(selection.code, "no_free_model");
  assert.match(selection.error, /free_only/);
});

test("chat-policy: konfiguriertes freies Modell wird bevorzugt", () => {
  const env = {
    APINEX_API_KEY: "test-key",
    CTRLON_APINEX_MODELS: "free/deepseek-v4.1-flash,free/glm-5.3-flash,free/qwen-3.8-max,free/kimi-k3",
    OPENROUTER_API_KEY: "test-or-key",
    CTRLON_CHAT_MODEL: "free/kimi-k3",
  };
  const { providers, catalog } = build(env);
  const selection = selectChatModel({ env, providers, catalog });
  assert.equal(selection.ok, true);
  assert.equal(selection.model.slug, "apinex/free/kimi-k3");
  assert.equal(selection.configuredModelRejected, null);
});

test("chat-policy: ohne Konfiguration deterministische Auswahl nach Qualität", () => {
  const env = { APINEX_API_KEY: "test-key", CTRLON_APINEX_MODELS: "free/deepseek-v4.1-flash,free/glm-5.3-flash,free/qwen-3.8-max,free/kimi-k3" };
  const { providers, catalog } = build(env);
  const selection = selectChatModel({ env, providers, catalog });
  assert.equal(selection.ok, true);
  assert.equal(selection.model.slug, "apinex/free/deepseek-v4.1-flash");
});

test("chat-policy: billingMode=paid gilt nie als kostenfrei", () => {
  const env = { APINEX_API_KEY: "test-key", CTRLON_APINEX_MODELS: "free/deepseek-v4.1-flash,free/glm-5.3-flash,free/qwen-3.8-max,free/kimi-k3" };
  const providers = [
    {
      key: "apinex",
      displayName: "APInex",
      kind: "openai-compatible",
      baseUrl: "https://api.apinex.bond/v1",
      apiKeyEnv: "APINEX_API_KEY",
      requiresKey: true,
      isConnected: true,
      billingMode: "free",
      privacyTier: "standard",
      models: [],
    },
  ];
  const catalog = [
    {
      provider: "apinex",
      slug: "apinex/free/paid-flag",
      modelId: "free/paid-flag",
      displayName: "Paid Flag",
      contextLength: 128000,
      costInputPer1mEur: 0,
      costOutputPer1mEur: 0,
      privacyTier: "standard",
      isAvailable: true,
      billingMode: "paid",
      strengths: ["general"],
      qualityScore: 0.9,
      avgLatencyMs: null,
    },
  ];
  const selection = selectChatModel({ env, providers, catalog });
  assert.equal(selection.ok, false);
});

test("chat-policy: EU-/Zero-Retention-Policy blockiert Standard-Provider", () => {
  const env = { APINEX_API_KEY: "test-key", CTRLON_APINEX_MODELS: "free/deepseek-v4.1-flash,free/glm-5.3-flash,free/qwen-3.8-max,free/kimi-k3" };
  const { providers, catalog } = build(env);
  const blocked = selectChatModel({
    env,
    providers,
    catalog,
    requireEuOrZeroRetention: true,
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, "privacy_blocked");

  const customEnv = {
    APINEX_API_KEY: "test-key",
    CTRLON_APINEX_MODELS: "free/deepseek-v4.1-flash,free/glm-5.3-flash,free/qwen-3.8-max,free/kimi-k3",
    CTRLON_BYOK_EU_KEY: "test-eu-key",
  };
  const custom = build(customEnv, [
    {
      provider_key: "eu_provider",
      display_name: "EU Provider",
      base_url: "https://eu.example.test/v1",
      api_key_env: "CTRLON_BYOK_EU_KEY",
      models: ["eu-free-model"],
      is_enabled: true,
      billing_mode: "byok",
      privacy_tier: "eu_strict",
    },
  ]);
  const allowed = selectChatModel({
    env: customEnv,
    providers: custom.providers,
    catalog: custom.catalog,
    requireEuOrZeroRetention: true,
  });
  assert.equal(allowed.ok, true);
  assert.equal(allowed.provider.key, "eu_provider");
  assert.equal(allowed.model.privacyTier, "eu_strict");
});

test("chat-policy: manipulierte Zusatzparameter im Input ändern die Modellwahl nicht", () => {
  const env = {
    APINEX_API_KEY: "test-key",
    CTRLON_APINEX_MODELS: "free/deepseek-v4.1-flash,free/glm-5.3-flash,free/qwen-3.8-max,free/kimi-k3",
    AI_GATEWAY_API_KEY: "test-gateway-key",
  };
  const { providers, catalog } = build(env);
  const selection = selectChatModel({
    env,
    providers,
    catalog,
    model: "openai/gpt-4o-mini",
    provider: "ai_gateway",
    costMode: undefined,
  });
  assert.equal(selection.ok, true);
  assert.equal(selection.model.provider, "apinex");
});
