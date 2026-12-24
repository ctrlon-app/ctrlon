import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Resolves one tenant-owned provider credential on the server only.
 * The database RPC is executable only by service_role and checks the owner
 * connection before returning the decrypted Vault value.
 */
export async function getProviderSecret(
  admin: SupabaseClient,
  userId: string,
  providerKey: string
): Promise<string | null> {
  const { data, error } = await admin.rpc("ctrlon_get_provider_secret", {
    p_user_id: userId,
    p_provider_key: providerKey,
  });
  if (error || typeof data !== "string" || data.length === 0) return null;
  return data;
}
