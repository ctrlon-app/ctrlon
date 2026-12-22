import test from "node:test";
import assert from "node:assert/strict";
import { OpenRouterClient, OpenRouterError } from "../dist/index.js";

test("public catalog access works without an API key", async () => {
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
