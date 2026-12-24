import test from "node:test";
import assert from "node:assert/strict";

import { createOpenAICompatibleChatModel } from "../src/lib/ai/openai-compatible-model.ts";
import { buildProviderRegistry } from "../src/lib/ai/providers.ts";

function apinexSetup() {
  const env = { APINEX_API_KEY: "test-secret-key", CTRLON_APINEX_MODELS: "free/test-model" };
  const providers = buildProviderRegistry(env);
  const provider = providers.find((item) => item.key === "apinex");
  const model = provider.models[0];
  return { env, provider, model };
}

function sseResponse(chunks) {
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

test("chat-model: doStream übersetzt SSE in Text-Stream-Parts", async () => {
  const { env, provider, model } = apinexSetup();
  let capturedUrl = "";
  let capturedAuth = "";
  let capturedBody = null;

  const chatModel = createOpenAICompatibleChatModel({
    provider,
    model,
    env,
    fetchImpl: async (url, init) => {
      capturedUrl = String(url);
      capturedAuth = init.headers.Authorization;
      capturedBody = JSON.parse(init.body);
      return sseResponse([
        'data: {"choices":[{"delta":{"content":"Hallo"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":" Welt"}}]}\n\n',
        'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":7,"completion_tokens":2}}\n\n',
        "data: [DONE]\n\n",
      ]);
    },
  });

  const result = await chatModel.doStream({
    prompt: [
      { role: "system", content: "System" },
      {
        role: "user",
        content: [{ type: "text", text: "Frage" }],
      },
    ],
    maxOutputTokens: 64,
    temperature: 0.1,
  });

  const parts = [];
  const reader = result.stream.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
  }

  assert.match(capturedUrl, /https:\/\/api\.apinex\.bond\/v1\/chat\/completions$/);
  assert.equal(capturedAuth, "Bearer test-secret-key");
  assert.equal(capturedBody.model, model.modelId);
  assert.equal(capturedBody.stream, true);
  assert.equal(capturedBody.max_tokens, 64);
  assert.deepEqual(capturedBody.messages, [
    { role: "system", content: "System" },
    { role: "user", content: "Frage" },
  ]);

  const deltas = parts
    .filter((part) => part.type === "text-delta")
    .map((part) => part.delta);
  assert.deepEqual(deltas, ["Hallo", " Welt"]);
  assert.equal(parts.some((part) => part.type === "text-start"), true);
  assert.equal(parts.some((part) => part.type === "text-end"), true);
  const finish = parts.find((part) => part.type === "finish");
  assert.equal(finish.finishReason.unified, "stop");
  assert.equal(finish.usage.inputTokens.total, 7);
  assert.equal(finish.usage.outputTokens.total, 2);
  assert.equal(JSON.stringify(parts).includes("test-secret-key"), false);
});

test("chat-model: Provider-Fehler wirft generische Meldung ohne Secret", async () => {
  const { env, provider, model } = apinexSetup();
  const chatModel = createOpenAICompatibleChatModel({
    provider,
    model,
    env,
    fetchImpl: async () =>
      new Response("unauthorized", { status: 401 }),
  });

  await assert.rejects(
    () =>
      chatModel.doStream({
        prompt: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
      }),
    (error) => {
      assert.match(String(error.message), /Status 401/);
      assert.equal(String(error.message).includes("test-secret-key"), false);
      return true;
    }
  );
});

test("chat-model: doGenerate liefert Text und Usage", async () => {
  const { env, provider, model } = apinexSetup();
  const chatModel = createOpenAICompatibleChatModel({
    provider,
    model,
    env,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          model: model.modelId,
          choices: [{ message: { content: "Antwort" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 3, completion_tokens: 4 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      ),
  });

  const result = await chatModel.doGenerate({
    prompt: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
  });
  assert.equal(result.content[0].text, "Antwort");
  assert.equal(result.finishReason.unified, "stop");
  assert.equal(result.usage.inputTokens.total, 3);
  assert.equal(result.usage.outputTokens.total, 4);
});

test("chat-model: nicht zulässige Provider-Konfiguration wird abgelehnt", () => {
  const { env, provider, model } = apinexSetup();
  assert.throws(() =>
    createOpenAICompatibleChatModel({
      provider: { ...provider, apiKeyEnv: "SUPABASE_SERVICE_ROLE_KEY" },
      model,
      env,
    })
  );
  assert.throws(() =>
    createOpenAICompatibleChatModel({
      provider: { ...provider, baseUrl: "http://insecure.test/v1" },
      model,
      env,
    })
  );
  assert.throws(() =>
    createOpenAICompatibleChatModel({
      provider: { ...provider, baseUrl: "https://127.0.0.1/v1" },
      model,
      env,
    })
  );
});


test("chat-model: Vault-backed custom provider uses injected server credential", async () => {
  const { env, provider, model } = apinexSetup();
  const customProvider = { ...provider, key: "vault_provider", apiKeyEnv: "", isCustom: true };
  const customModel = { ...model, provider: "vault_provider", slug: `vault_provider/${model.modelId}` };
  let capturedAuth = "";
  const chatModel = createOpenAICompatibleChatModel({
    provider: customProvider,
    model: customModel,
    env: {},
    apiKey: "vault-chat-test-key",
    fetchImpl: async (_url, init) => {
      capturedAuth = init.headers.Authorization;
      return new Response(JSON.stringify({
        choices: [{ message: { content: "Vault chat" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 1, completion_tokens: 1 },
      }), { status: 200, headers: { "Content-Type": "application/json" } });
    },
  });
  const result = await chatModel.doGenerate({
    prompt: [{ role: "user", content: [{ type: "text", text: "Hi" }] }],
  });
  assert.equal(result.content[0].text, "Vault chat");
  assert.equal(capturedAuth, "Bearer vault-chat-test-key");
});
