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
