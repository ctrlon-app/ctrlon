import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { AIProviderError, createFreeOpenRouterCompletion, getVerifiedFreeChatModel } from "@/lib/ai/openrouter";

const requestSchema = z.object({ stepId: z.string().uuid() });
const LEASE_DURATION_MS = 90_000;
const reviewSchema = z.object({
  summary: z.string().trim().min(1).max(1200),
  findings: z.array(z.object({
    claim: z.string().trim().min(1).max(500),
    assessment: z.enum(["supported", "partially_supported", "unsupported", "not_verifiable"]),
    evidence: z.string().trim().min(1).max(1000),
    sourceUrls: z.array(z.string().url()).max(5),
  })).min(1).max(8),
  limitations: z.array(z.string().trim().min(1).max(500)).max(8),
});

function parseJson(content: string): unknown {
  const clean = content.trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/i, "");
  const first = clean.indexOf("{");
  const last = clean.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("Das Prüfmodell hat kein gültiges JSON geliefert.");
  return JSON.parse(clean.slice(first, last + 1));
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const { id: missionId } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Ungültiger Arbeitsschritt." }, { status: 400 });

  const { data: mission } = await supabase
    .from("missions")
    .select("id,title,goal,status")
    .eq("id", missionId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!mission) return NextResponse.json({ error: "Mission nicht gefunden." }, { status: 404 });
  if (mission.status !== "ready" && mission.status !== "running") return NextResponse.json({ error: "Die Mission muss zuerst geplant sein." }, { status: 409 });
  const { data: activeJobs, error: activeJobsError } = await supabase.rpc("list_my_mission_jobs", { p_mission_ids: [missionId] });
  if (activeJobsError) return NextResponse.json({ error: "Der Ausführungsstatus konnte nicht geprüft werden." }, { status: 503 });
  if ((activeJobs ?? []).some((job: { status: string }) => job.status === "queued" || job.status === "running")) {
    return NextResponse.json({ error: "Diese Mission wird bereits über die Hintergrundwarteschlange ausgeführt.", code: "mission_queue_active" }, { status: 409 });
  }

  const { data: step } = await supabase
    .from("mission_steps")
    .select("id,title,description,status,output,verification,started_at")
    .eq("id", parsed.data.stepId)
    .eq("mission_id", mission.id)
    .maybeSingle();
  if (!step) return NextResponse.json({ error: "Arbeitsschritt nicht gefunden." }, { status: 404 });

  const output = step.output && typeof step.output === "object" ? step.output as Record<string, unknown> : {};
  const research = output.research as {
    query?: string;
    results?: Array<{ title?: string; url?: string; excerpt?: string; publishedAt?: string | null }>;
  } | undefined;
  if (!research?.results?.length) {
    return NextResponse.json({ error: "Für diesen Schritt liegen keine Recherchequellen zur Prüfung vor." }, { status: 409 });
  }
  const existingVerification = step.verification && typeof step.verification === "object"
    ? step.verification as Record<string, unknown>
    : {};
  if (existingVerification.status === "model_reviewed") {
    return NextResponse.json({ error: "Dieser Arbeitsschritt wurde bereits geprüft.", code: "step_already_reviewed" }, { status: 409 });
  }

  // Claim the verification pass atomically. A stale running claim can be
  // recovered after a function timeout without allowing two live reviewers.
  const leaseToken = randomUUID();
  const now = new Date();
  const staleBefore = new Date(now.getTime() - LEASE_DURATION_MS).toISOString();
  const { data: claimedStep, error: claimError } = await supabase
    .from("mission_steps")
    .update({
      status: "running",
      started_at: now.toISOString(),
      verification: {
        ...existingVerification,
        execution_lease: leaseToken,
        lease_started_at: now.toISOString(),
      },
    })
    .eq("id", step.id)
    .eq("mission_id", mission.id)
    .or(`status.eq.ready,and(status.eq.running,started_at.lt.${staleBefore})`)
    .select("id")
    .maybeSingle();

  if (claimError) {
    return NextResponse.json({ error: "Die Quellenprüfung konnte nicht reserviert werden." }, { status: 500 });
  }
  if (!claimedStep) {
    return NextResponse.json({ error: "Dieser Arbeitsschritt wird bereits bearbeitet.", code: "verification_step_already_claimed" }, { status: 409 });
  }

  try {
    const freeModel = await getVerifiedFreeChatModel();

    const reviewInput = {
      mission: { title: mission.title, goal: mission.goal },
      step: { title: step.title, description: step.description },
      researchQuery: research.query ?? "",
      sources: research.results.slice(0, 5).map((source) => ({
        title: source.title ?? "",
        url: source.url ?? "",
        excerpt: source.excerpt ?? "",
        publishedAt: source.publishedAt ?? null,
      })),
    };

    const completion = await createFreeOpenRouterCompletion({
      preferredModel: freeModel.id,
      maxTokens: 2200,
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { AIProviderError, createFreeOpenRouterCompletion, getVerifiedFreeChatModel } from "@/lib/ai/openrouter";

const requestSchema = z.object({ stepId: z.string().uuid() });
const LEASE_DURATION_MS = 90_000;
const reviewSchema = z.object({
  summary: z.string().trim().min(1).max(1200),
  findings: z.array(z.object({
    claim: z.string().trim().min(1).max(500),
    assessment: z.enum(["supported", "partially_supported", "unsupported", "not_verifiable"]),
    evidence: z.string().trim().min(1).max(1000),
    sourceUrls: z.array(z.string().url()).max(5),
  })).min(1).max(8),
  limitations: z.array(z.string().trim().min(1).max(500)).max(8),
});

function parseJson(content: string): unknown {
  const clean = content.trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/i, "");
  const first = clean.indexOf("{");
  const last = clean.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("Das Prüfmodell hat kein gültiges JSON geliefert.");
  return JSON.parse(clean.slice(first, last + 1));
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const { id: missionId } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Ungültiger Arbeitsschritt." }, { status: 400 });

  const { data: mission } = await supabase
    .from("missions")
    .select("id,title,goal,status")
    .eq("id", missionId)
    .eq("user_id", user.id)
    .maybeSingle();
  if (!mission) return NextResponse.json({ error: "Mission nicht gefunden." }, { status: 404 });
  if (mission.status !== "ready" && mission.status !== "running") return NextResponse.json({ error: "Die Mission muss zuerst geplant sein." }, { status: 409 });
  const { data: activeJobs, error: activeJobsError } = await supabase.rpc("list_my_mission_jobs", { p_mission_ids: [missionId] });
  if (activeJobsError) return NextResponse.json({ error: "Der Ausführungsstatus konnte nicht geprüft werden." }, { status: 503 });
  if ((activeJobs ?? []).some((job: { status: string }) => job.status === "queued" || job.status === "running")) {
    return NextResponse.json({ error: "Diese Mission wird bereits über die Hintergrundwarteschlange ausgeführt.", code: "mission_queue_active" }, { status: 409 });
  }

  const { data: step } = await supabase
    .from("mission_steps")
    .select("id,title,description,status,output,verification,started_at")
    .eq("id", parsed.data.stepId)
    .eq("mission_id", mission.id)
    .maybeSingle();
  if (!step) return NextResponse.json({ error: "Arbeitsschritt nicht gefunden." }, { status: 404 });

  const output = step.output && typeof step.output === "object" ? step.output as Record<string, unknown> : {};
  const research = output.research as {
    query?: string;
    results?: Array<{ title?: string; url?: string; excerpt?: string; publishedAt?: string | null }>;
  } | undefined;
  if (!research?.results?.length) {
    return NextResponse.json({ error: "Für diesen Schritt liegen keine Recherchequellen zur Prüfung vor." }, { status: 409 });
  }
  const existingVerification = step.verification && typeof step.verification === "object"
    ? step.verification as Record<string, unknown>
    : {};
  if (existingVerification.status === "model_reviewed") {
    return NextResponse.json({ error: "Dieser Arbeitsschritt wurde bereits geprüft.", code: "step_already_reviewed" }, { status: 409 });
  }

  // Claim the verification pass atomically. A stale running claim can be
  // recovered after a function timeout without allowing two live reviewers.
  const leaseToken = randomUUID();
  const now = new Date();
  const staleBefore = new Date(now.getTime() - LEASE_DURATION_MS).toISOString();
  const { data: claimedStep, error: claimError } = await supabase
    .from("mission_steps")
    .update({
      status: "running",
      started_at: now.toISOString(),
      verification: {
        ...existingVerification,
        execution_lease: leaseToken,
        lease_started_at: now.toISOString(),
      },
    })
    .eq("id", step.id)
    .eq("mission_id", mission.id)
    .or(`status.eq.ready,and(status.eq.running,started_at.lt.${staleBefore})`)
    .select("id")
    .maybeSingle();

  if (claimError) {
    return NextResponse.json({ error: "Die Quellenprüfung konnte nicht reserviert werden." }, { status: 500 });
  }
  if (!claimedStep) {
    return NextResponse.json({ error: "Dieser Arbeitsschritt wird bereits bearbeitet.", code: "verification_step_already_claimed" }, { status: 409 });
  }

  try {
    const freeModel = await getVerifiedFreeChatModel();

    const reviewInput = {
      mission: { title: mission.title, goal: mission.goal },
      step: { title: step.title, description: step.description },
      researchQuery: research.query ?? "",
      sources: research.results.slice(0, 5).map((source) => ({
        title: source.title ?? "",
        url: source.url ?? "",
        excerpt: source.excerpt ?? "",
        publishedAt: source.publishedAt ?? null,
      })),
    };

    const completion = await createFreeOpenRouterCompletion({
      preferredModel: freeModel.id,
      maxTokens: 2200,
