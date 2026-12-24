import { getAuth } from "@/lib/server/core";

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ providerKey: string }> }
) {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const { providerKey } = await context.params;
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(providerKey)) {
    return Response.json({ error: "Provider-Schlüssel ist ungültig." }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc("ctrlon_delete_provider_connection", {
    p_provider_key: providerKey,
  });
  if (error) {
    console.error("PROVIDER CONNECTION DELETE ERROR", error.code ?? "unknown");
    return Response.json({ error: "Provider-Verbindung konnte nicht entfernt werden." }, { status: 500 });
  }
  if (data !== true) {
    return Response.json({ error: "Provider-Verbindung wurde nicht gefunden." }, { status: 404 });
  }

  return Response.json({ ok: true, disconnected: true });
}
