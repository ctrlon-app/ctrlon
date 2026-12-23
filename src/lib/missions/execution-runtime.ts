import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isMissingFunctionError, isMissingTableError } from "@/lib/server/route-utils";
import { logError, logInfo } from "@/lib/server/log";

export type ExecutionLease = {
  workerId: string;
  renew: () => Promise<boolean>;
  release: () => Promise<void>;
  stopHeartbeat: () => void;
};

export type ExecutionJobHandle = {
  jobId: string | null;
  lease: ExecutionLease | null;
  rpcAvailable: boolean;
  finish: (status: "completed" | "failed" | "cancelled", error?: string | null) => Promise<void>;
  cleanup: () => Promise<void>;
};

export type PrepareExecutionResult =
  | { ok: true; handle: ExecutionJobHandle }
  | { ok: false; reason: "busy" | "error" };

const LEASE_TTL_SECONDS = 300;
const JOB_LEASE_SECONDS = 300;

function safeUnref(timer: ReturnType<typeof setInterval>) {
  const candidate = timer as unknown as { unref?: () => void };
  if (typeof candidate.unref === "function") candidate.unref();
}

/**
 * Bereitet eine Missionsausführung mit persistenter Job-Zeile und exklusivem
 * Lease vor. Dadurch sind parallele Doppelausführungen ausgeschlossen und
 * abgebrochene Läufe können sauber wiederaufgenommen werden.
 *
 * Falls die Produktionskern-Migration fehlt, wird ohne Lease/Job ausgeführt
 * (Rückwärtskompatibilität), `rpcAvailable` ist dann false.
 */
export async function prepareExecutionJob(
  admin: SupabaseClient,
  input: { missionId: string; userId: string }
): Promise<PrepareExecutionResult> {
  const workerId = `worker-${randomUUID()}`;

  const { data: leaseData, error: leaseError } = await admin.rpc(
    "ctrlon_acquire_mission_lease",
    {
      p_mission_id: input.missionId,
      p_user_id: input.userId,
      p_holder: workerId,
      p_ttl_seconds: LEASE_TTL_SECONDS,
    }
  );

  if (leaseError) {
    if (isMissingFunctionError(leaseError)) {
      // Ohne Migration weiterhin synchron ausführbar (Altverhalten).
      const fallbackHandle: ExecutionJobHandle = {
        jobId: null,
        lease: null,
        rpcAvailable: false,
        finish: async () => {},
        cleanup: async () => {},
      };
      return { ok: true, handle: fallbackHandle };
    }
    logError("mission.lease.acquire_failed", {
      missionId: input.missionId,
      code: leaseError.code ?? "unknown",
    });
    return { ok: false, reason: "error" };
  }

  if (leaseData !== true) {
    return { ok: false, reason: "busy" };
  }

  const renewLease = async (): Promise<boolean> => {
    try {
      const { data, error } = await admin.rpc("ctrlon_renew_mission_lease", {
        p_mission_id: input.missionId,
        p_holder: workerId,
        p_ttl_seconds: LEASE_TTL_SECONDS,
      });
      return !error && data === true;
    } catch {
      return false;
    }
  };

  const releaseLease = async (): Promise<void> => {
    try {
      await admin.rpc("ctrlon_release_mission_lease", {
        p_mission_id: input.missionId,
        p_holder: workerId,
      });
    } catch {
      // Lease läuft ohnehin ab.
    }
  };

  const heartbeat = setInterval(() => {
    void renewLease();
  }, Math.max(10, Math.floor(LEASE_TTL_SECONDS / 3)) * 1000);
  safeUnref(heartbeat);

  const lease: ExecutionLease = {
    workerId,
    renew: renewLease,
    release: releaseLease,
    stopHeartbeat: () => clearInterval(heartbeat),
  };

  // Hängengebliebene 'running'-Schritte nach einem Absturz zurücksetzen,
  // damit die Wiederaufnahme idempotent fortsetzen kann.
  const { error: resetError } = await admin.rpc("ctrlon_reset_stale_steps", {
    p_mission_id: input.missionId,
    p_user_id: input.userId,
    p_holder: workerId,
  });
  if (resetError && !isMissingFunctionError(resetError)) {
    console.error("STALE STEP RESET ERROR", resetError.code ?? "unknown");
  }

  const tryClaim = async (): Promise<string | null> => {
    const { data, error } = await admin.rpc("ctrlon_claim_execution_job", {
      p_worker: workerId,
      p_lease_seconds: JOB_LEASE_SECONDS,
      p_user_id: input.userId,
      p_mission_id: input.missionId,
    });
    if (error || !data) return null;
    const rows = Array.isArray(data) ? data : [data];
    const first = rows[0] as { id?: string } | undefined;
    return first?.id ?? null;
  };

  let jobId = await tryClaim();

  if (!jobId) {
    // Kein fälliger Job: entweder läuft bereits einer (Lock) oder es gibt
    // noch gar keinen – dann anlegen und erneut atomar anfordern.
    const { data: existing, error: existingError } = await admin
      .from("execution_jobs")
      .select("id, status")
      .eq("mission_id", input.missionId)
      .in("status", ["queued", "running"])
      .maybeSingle();

    if (existingError && !isMissingTableError(existingError)) {
      console.error("EXECUTION JOB LOAD ERROR", existingError.code ?? "unknown");
      lease.stopHeartbeat();
      await lease.release();
      return { ok: false, reason: "error" };
    }

    if (existing) {
      lease.stopHeartbeat();
      await lease.release();
      return { ok: false, reason: "busy" };
    }

    const { error: insertError } = await admin.from("execution_jobs").insert({
      user_id: input.userId,
      mission_id: input.missionId,
      kind: "mission_execute",
      status: "queued",
      max_attempts: 5,
    });

    if (insertError) {
      // Unique-Index-Verletzung bedeutet: paralleler Start war schneller.
      if (insertError.code !== "23505") {
        logError("mission.job.create_failed", {
          missionId: input.missionId,
          code: insertError.code ?? "unknown",
        });
      }
      lease.stopHeartbeat();
      await lease.release();
      return { ok: false, reason: insertError.code === "23505" ? "busy" : "error" };
    }

    jobId = await tryClaim();
    if (!jobId) {
      lease.stopHeartbeat();
      await lease.release();
      return { ok: false, reason: "busy" };
    }
  }

  const jobIdValue = jobId;
  logInfo("mission.job.claimed", {
    missionId: input.missionId,
    jobId: jobIdValue,
  });

  const handle: ExecutionJobHandle = {
    jobId: jobIdValue,
    lease,
    rpcAvailable: true,
    finish: async (status, error) => {
      try {
        const { error: finishError } = await admin.rpc(
          "ctrlon_finish_execution_job",
          {
            p_job_id: jobIdValue,
            p_status: status,
            p_error: error ?? null,
          }
        );
        if (finishError && !isMissingFunctionError(finishError)) {
          console.error("EXECUTION JOB FINISH ERROR", finishError.code ?? "unknown");
        }
      } catch {
        console.error("EXECUTION JOB FINISH EXCEPTION");
      }
    },
    cleanup: async () => {
      lease.stopHeartbeat();
      await lease.release();
    },
  };

  return { ok: true, handle };
}
