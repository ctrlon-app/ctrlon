import { z } from "zod";
import { getAuth, getAdminClient } from "@/lib/server/core";
import { isAllowedCustomBaseUrl } from "@/lib/ai/providers";
import { validateResolvedProviderHost } from "@/lib/ai/egress";

export const maxDuration = 15;

const bodySchema = z.object({
  provider_key: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/),
  api_key: z.string().min(8).max(4096),
  models: z.array(z.string().min(1).max(160).regex(/^[a-zA-Z0-9._:/-]+$/)).min(1).max(50),
});

type CatalogProvider = {
  slug?: unknown;
  name?: unknown;
  free_tier?: unknown;
  verified?: unknown;
  openai_compatible?: unknown;
  openai_base_url?: unknown;
  base_url?: unknown;
  models?: Array<{ key?: unknown; id?: unknown; kind?: unknown }>;
};

export async function POST(req: Request) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return Response.json({ error: "Ungültige Anfrage." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json({ error: "Provider-Daten sind ungültig." }, { status: 400 });
  }

  const admin = getAdminClient();
  if (!admin) {
    return Response.json({ error: "Sichere Provider-Verbindungen sind derzeit nicht verfügbar." }, { status: 503 });
  }

  try {
    const catalogResponse = await fetch("https://free-llm.com/catalog.json", {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!catalogResponse.ok) {
      return Response.json({ error: "Free-LLM-Katalog ist derzeit nicht erreichbar." }, { status: 503 });
    }
    const catalogPayload: unknown = await catalogResponse.json();
    if (!catalogPayload || typeof catalogPayload !== "object" || !Array.isArray((catalogPayload as {providers?:unknown}).providers)) {
      return Response.json({ error: "Free-LLM-Katalog hat ein ungültiges Format." }, { status: 502 });
    }

    const provider = (catalogPayload as {providers:CatalogProvider[]}).providers.find((item) => item?.slug === parsed.data.provider_key);
    if (!provider || provider.verified !== true || provider.openai_compatible !== true || provider.free_tier !== "truly_free") {
      return Response.json({ error: "Provider ist nicht als verifizierter, kostenfreier OpenAI-kompatibler Anbieter freigegeben." }, { status: 422 });
    }

    const baseUrl = typeof provider.openai_base_url === "string"
      ? provider.openai_base_url
      : typeof provider.base_url === "string" ? provider.base_url : "";
    const displayName = typeof provider.name === "string" ? provider.name.slice(0, 160) : parsed.data.provider_key;
    if (!baseUrl || !isAllowedCustomBaseUrl(baseUrl)) {
      return Response.json({ error: "Provider-URL ist nicht zulässig." }, { status: 422 });
    }

    const availableModels = (provider.models ?? [])
      .filter((model) => model && model.kind === "chat")
      .map((model) => typeof model.key === "string" ? model.key : typeof model.id === "string" ? model.id : "")
      .filter(Boolean);
    const requestedModels = [...new Set(parsed.data.models)];
    if (requestedModels.some((id) => !availableModels.includes(id))) {
      return Response.json({ error: "Mindestens ein ausgewähltes Modell ist nicht im aktuellen Provider-Katalog enthalten." }, { status: 422 });
    }

    const hostCheck = await validateResolvedProviderHost(baseUrl);
    if (!hostCheck.ok) {
      return Response.json({ error: hostCheck.error }, { status: 422 });
    }

    // Verify the credential before storing it. Redirects are rejected so an
    // untrusted endpoint cannot redirect the credential to another host.
    const modelsResponse = await fetch(`${baseUrl.replace(/\/$/, "")}/models`, {
      method: "GET",
      headers: { Authorization: `Bearer ${parsed.data.api_key}`, Accept: "application/json" },
      signal: AbortSignal.timeout(8000),
      redirect: "error",
      cache: "no-store",
    });
    if (!modelsResponse.ok) {
      return Response.json({ error: "Provider-Schlüssel konnte nicht verifiziert werden." }, { status: 422 });
    }
    const modelsPayload: unknown = await modelsResponse.json();
    const returnedIds = modelsPayload && typeof modelsPayload === "object" && Array.isArray((modelsPayload as {data?:unknown}).data)
      ? (modelsPayload as {data:Array<{id?:unknown}>}).data.map((item) => item?.id).filter((id): id is string => typeof id === "string")
      : [];
    if (!requestedModels.some((id) => returnedIds.includes(id))) {
      return Response.json({ error: "Provider-Schlüssel ist gültig, aber die ausgewählten Modelle wurden vom Provider nicht bestätigt." }, { status: 422 });
    }

    const { data, error } = await auth.supabase.rpc("ctrlon_save_provider_connection", {
      p_provider_key: parsed.data.provider_key,
      p_display_name: displayName,
      p_base_url: baseUrl,
      p_models: requestedModels,
      p_api_key: parsed.data.api_key,
    });
    if (error || !data || typeof data !== "object" || (data as {ok?:unknown}).ok !== true) {
      console.error("PROVIDER CONNECTION SAVE ERROR", error?.code ?? "unknown");
      return Response.json({ error: "Provider-Verbindung konnte nicht sicher gespeichert werden." }, { status: 500 });
    }

    return Response.json({
      ok: true,
      provider_key: parsed.data.provider_key,
      display_name: displayName,
      model_count: requestedModels.length,
      billing_mode: "free",
      connected: true,
    });
  } catch {
    return Response.json({ error: "Provider konnte nicht sicher überprüft werden." }, { status: 503 });
  }
}
