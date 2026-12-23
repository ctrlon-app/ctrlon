import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingTableError } from "@/lib/server/route-utils";
import { logError } from "@/lib/server/log";

export type NotificationKind =
  | "approval_required"
  | "mission_completed"
  | "mission_failed"
  | "mission_awaiting_approval"
  | "system";

/**
 * Legt eine In-App-Benachrichtigung an (best effort, service_role).
 * Fehlt die Migration, wird still übersprungen, damit der Missionsablauf
 * dadurch nicht scheitert.
 */
export async function createNotification(
  admin: SupabaseClient,
  input: {
    userId: string;
    missionId?: string | null;
    approvalId?: string | null;
    kind: NotificationKind;
    title: string;
    body?: string;
  }
): Promise<boolean> {
  try {
    const { error } = await admin.from("notifications").insert({
      user_id: input.userId,
      mission_id: input.missionId ?? null,
      approval_id: input.approvalId ?? null,
      kind: input.kind,
      title: input.title.slice(0, 200),
      body: (input.body ?? "").slice(0, 2000),
    });
    if (error) {
      if (!isMissingTableError(error)) {
        logError("notification.insert_failed", {
          code: error.code ?? "unknown",
          kind: input.kind,
        });
      }
      return false;
    }
    return true;
  } catch {
    logError("notification.insert_exception", { kind: input.kind });
    return false;
  }
}
