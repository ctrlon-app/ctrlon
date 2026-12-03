import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getPluginDefinition, pluginCatalog } from "@/lib/plugins/registry";

const registerPluginSchema = z.object({
  pluginKey: z.string().trim().min(2).max(80),
});

export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const { data, error } = await supabase
    .from("plugin_integrations")
    .select("id,plugin_key,display_name,transport,status,granted_capabilities,require_approval,created_at,updated_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });

  if (error) return NextResponse.json({ error: "Plugin-Integrationen konnten nicht geladen werden." }, { status: 500 });

  return NextResponse.json({
    catalog: pluginCatalog,
    integrations: data ?? [],
    executionEnabled: false,
  });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const body: unknown = await request.json().catch(() => null);
  const parsed = registerPluginSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Ungültige Plugin-Auswahl." }, { status: 400 });

  const definition = getPluginDefinition(parsed.data.pluginKey);
  if (!definition) return NextResponse.json({ error: "Dieses Plugin ist nicht im freigegebenen Katalog enthalten." }, { status: 404 });

  const { data: existing } = await supabase
    .from("plugin_integrations")
    .select("id,status")
    .eq("user_id", user.id)
    .eq("plugin_key", definition.key)
    .maybeSingle();

  if (existing) {
    return NextResponse.json({ error: "Diese Integration ist bereits registriert.", integrationId: existing.id, status: existing.status }, { status: 409 });
  }

  const { data, error } = await supabase
    .from("plugin_integrations")
    .insert({
      user_id: user.id,
      plugin_key: definition.key,
      display_name: definition.name,
      transport: definition.transport,
      status: "pending_setup",
      granted_capabilities: [],
      require_approval: true,
      config: {},
    })
    .select("id,plugin_key,display_name,transport,status,granted_capabilities,require_approval,created_at")
    .single();

  if (error || !data) return NextResponse.json({ error: "Plugin konnte nicht registriert werden." }, { status: 500 });

  return NextResponse.json({
    integration: data,
    message: "Plugin vorgemerkt. Eine echte Verbindung und die Freigabe einzelner Fähigkeiten sind noch einzurichten.",
  }, { status: 201 });
}
