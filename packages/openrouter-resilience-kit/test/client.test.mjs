import test from "node:test";
import assert from "node:assert/strict";
import { OpenRouterClient, OpenRouterError } from "../dist/index.js";

test("lists models using injected credentials and fetch", async () => {
  let requestedUrl = "";
  let authorization = "";
  const client = new OpenRouterClient({
    apiKey: "test-key",
    fetch: async (input, init) => {
      requestedUrl = String(input);
      authorization = new Headers(init?.headers).get("Authorization") ?? "";
      return new Response(JSON.stringify({
        data: [
          { id: "openai/gpt-test", name: "GPT Test" },
          { id: 7, name: "Invalid" },
        ],
      }), { status: 200 });
    },
  });

  const models = await client.listModels("test");

  assert.equal(authorization, "Bearer test-key");
  assert.match(requestedUrl, /q=test/);
  assert.deepEqual(models, [{ id: "openai/gpt-test", name: "GPT Test" }]);
});

test("preserves the provider and model path segments for endpoint lookups", async () => {
  let requestedUrl = "";
  const client = new OpenRouterClient({
    apiKey: "test-key",
    fetch: async (input) => {
      requestedUrl = String(input);
      return new Response(JSON.stringify({ data: { endpoints: [] } }), { status: 200 });
    },
  });

  await client.listEndpoints("openai/gpt-test");

  assert.match(requestedUrl, /\/models\/openai\/gpt-test\/endpoints$/);
});

test("returns parsed chat completion text", async () => {
  const client = new OpenRouterClient({
    apiKey: "test-key",
    fetch: async (_input, init) => {
      const body = JSON.parse(String(init?.body));
      assert.equal(body.model, "openai/gpt-test");
      return new Response(JSON.stringify({
        id: "completion-1",
        model: "openai/gpt-test",
        choices: [{ message: { content: "Hello" }, finish_reason: "stop" }],
        usage: { total_tokens: 4 },
      }), { status: 200 });
    },
  });

  const result = await client.createChatCompletion({
    model: "openai/gpt-test",
    messages: [{ role: "user", content: "Hi" }],
  });

  assert.equal(result.content, "Hello");
  assert.equal(result.id, "completion-1");
  assert.equal(result.usage.total_tokens, 4);
});

test("maps provider rate limits to a typed error", async () => {
  const client = new OpenRouterClient({
    apiKey: "test-key",
    fetch: async () => new Response(JSON.stringify({
      error: { message: "Too many requests" },
    }), { status: 429 }),
  });

  await assert.rejects(
    () => client.listModels(),
    (error) => error instanceof OpenRouterError && error.code === "rate_limited" && error.status === 429,
  );
});

test("retries an explicitly retryable rate limit when configured", async () => {
  let calls = 0;
  const client = new OpenRouterClient({
    apiKey: "test-key",
    fetch: async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: { message: "Rate limited" } }), { status: 429 });
      }
      return new Response(JSON.stringify({
        choices: [{ message: { content: "Recovered" }, finish_reason: "stop" }],
      }), { status: 200 });
    },
  });

  const result = await client.createChatCompletionWithFallback(
    { model: "openai/primary", messages: [{ role: "user", content: "Hi" }] },
    { maxAttemptsPerModel: 2, retryDelayMs: 0 },
  );

  assert.equal(calls, 2);
  assert.equal(result.content, "Recovered");
});

test("uses only explicitly configured fallback models", async () => {
  const requestedModels = [];
  const client = new OpenRouterClient({
    apiKey: "test-key",
    fetch: async (_input, init) => {
      const body = JSON.parse(String(init?.body));
      requestedModels.push(body.model);
      if (body.model === "openai/primary") {
        return new Response(JSON.stringify({ error: { message: "Temporarily unavailable" } }), { status: 503 });
      }
      return new Response(JSON.stringify({
        model: body.model,
        choices: [{ message: { content: "Fallback response" }, finish_reason: "stop" }],
      }), { status: 200 });
    },
  });

  const result = await client.createChatCompletionWithFallback(
    { model: "openai/primary", messages: [{ role: "user", content: "Hi" }] },
    { fallbackModels: ["anthropic/backup"] },
  );

  assert.deepEqual(requestedModels, ["openai/primary", "anthropic/backup"]);
  assert.equal(result.model, "anthropic/backup");
});

test("does not retry network failures that may have been billed", async () => {
  let calls = 0;
  const client = new OpenRouterClient({
    apiKey: "test-key",
    fetch: async () => {
      calls += 1;
      throw new TypeError("connection reset");
    },
  });

  await assert.rejects(() => client.createChatCompletionWithFallback(
    { model: "openai/primary", messages: [{ role: "user", content: "Hi" }] },
    { maxAttemptsPerModel: 4, fallbackModels: ["anthropic/backup"] },
  ));

  assert.equal(calls, 1);
});

test("allows public catalog requests without an API key", async () => {
  let authorization;
  const client = new OpenRouterClient({
    fetch: async (_input, init) => {
      authorization = new Headers(init?.headers).get("Authorization");
      return new Response(JSON.stringify({ data: [{ id: "openai/public", name: "Public model" }] }), { status: 200 });
    },
  });

  const models = await client.listModels();

  assert.equal(authorization, null);
  assert.equal(models[0].id, "openai/public");
  await assert.rejects(
    () => client.getKeyUsage(),
    (error) => error instanceof OpenRouterError && error.code === "api_key_missing",
  );
});

test("classifies reasoning-only responses for caller-controlled recovery", async () => {
  const client = new OpenRouterClient({
    apiKey: "test-key",
    fetch: async () => new Response(JSON.stringify({
      choices: [{
        message: { content: "", reasoning: "internal reasoning" },
        finish_reason: "stop",
      }],
    }), { status: 200 }),
  });

  await assert.rejects(
    () => client.createChatCompletion({
      model: "openai/reasoning",
      messages: [{ role: "user", content: "Hi" }],
    }),
    (error) => error instanceof OpenRouterError && error.code === "reasoning_without_text",
  );
});
