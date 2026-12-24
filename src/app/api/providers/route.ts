import { getAuth } from "@/lib/server/core";
import { loadUserAIContext } from "@/lib/server/context";
import { getCostMode, isPaidFallbackAllowed } from "@/lib/ai/pricing";

/**
 * Liefert den Provider-/Modellstatus für die UI.
 * Es werden ausschließlich Namen, Status und Kostenmetadaten ausgegeben –
 * niemals Secrets oder Env-Werte.
 */
export async function GET() {
  const auth = await getAuth();
  if (!auth.ok) return auth.response;

  const context = await loadUserAIContext(auth.supabase, auth.user.id);

  return Response.json({
    cost_mode: getCostMode(),
    allow_paid_fallback: isPaidFallbackAllowed(),
    connected_provider_count: context.connectedProviderCount,
    has_connected_model: context.hasConnectedModel,
    privacy_requirement_active: context.requireEuOrZeroRetention,
    providers: context.providers.map((provider) => ({
      key: provider.key,
      is_custom: provider.isCustom === true,
      display_name: provider.displayName,
      kind: provider.kind,
      is_connected: provider.isConnected,
      billing_mode: provider.billingMode,
      privacy_tier: provider.privacyTier,
      model_count: provider.models.length,
      models: provider.models.map((model) => ({
        slug: model.slug,
        display_name: model.displayName,
        cost_input_per_1m_eur: model.costInputPer1mEur,
        cost_output_per_1m_eur: model.costOutputPer1mEur,
        privacy_tier: model.privacyTier,
        is_available: model.isAvailable,
        billing_mode: model.billingMode,
        strengths: model.strengths,
        quality_score: model.qualityScore,
      })),
    })),
  });
}
