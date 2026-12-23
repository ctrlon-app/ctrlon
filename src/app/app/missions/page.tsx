"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";
import type {
  ApprovalRow,
  AuditEventRow,
  MissionDetail,
  MissionEvaluationRow,
  MissionRow,
  MissionRunLogRow,
  MissionStepRow,
} from "@/lib/missions/rows";
import { readStepCostAndPermission } from "@/lib/missions/step-input";
import {
  ACTION_TYPES,
  COST_MODES,
  MISSION_STATUSES,
  type ActionType,
  type CostMode,
  type MissionStatus,
} from "@/lib/missions/types";

type MissionListItem = Pick<
  MissionRow,
  | "id"
  | "goal"
  | "task_type"
  | "status"
  | "cost_mode"
  | "active_plan_version"
  | "created_at"
  | "updated_at"
>;

type PlanDraft = {
  key: string;
  title: string;
  action_type: ActionType;
  model_slug: string;
  estimated_cost_eur: string;
  requires_document_permission: boolean;
};

class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set("Accept", "application/json");
  if (init?.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(url, { ...init, headers });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // Keine JSON-Antwort vorhanden.
  }

  if (!res.ok) {
    const message =
      data &&
      typeof data === "object" &&
      "error" in data &&
      typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : "Die Anfrage konnte nicht verarbeitet werden.";
    throw new ApiError(message, res.status);
  }

  return data as T;
}

const STATUS_LABELS: Record<MissionStatus, string> = {
  draft: "Entwurf",
  planning: "Planung",
  awaiting_confirmation: "Bestätigung ausstehend",
  running: "Läuft",
  awaiting_approval: "Freigabe ausstehend",
  paused: "Pausiert",
  completed: "Abgeschlossen",
  failed: "Fehlgeschlagen",
  cancelled: "Abgebrochen",
};

const STATUS_CLASSES: Record<MissionStatus, string> = {
  draft: "border-violet-300/30 bg-violet-500/10 text-violet-200",
  planning: "border-violet-300/30 bg-violet-500/10 text-violet-200",
  awaiting_confirmation:
    "border-fuchsia-300/30 bg-fuchsia-500/10 text-fuchsia-200",
  running: "border-emerald-300/30 bg-emerald-500/10 text-emerald-200",
  awaiting_approval: "border-amber-300/30 bg-amber-500/10 text-amber-200",
  paused: "border-sky-300/30 bg-sky-500/10 text-sky-200",
  completed: "border-emerald-300/30 bg-emerald-500/10 text-emerald-200",
  failed: "border-rose-300/30 bg-rose-500/10 text-rose-200",
  cancelled: "border-white/20 bg-white/5 text-white/60",
};

const ACTION_LABELS: Record<ActionType, string> = {
  analyze: "Analyse",
  plan: "Planung",
  select_model: "Modellwahl",
  read_document: "Dokument lesen",
  generate_result: "Ergebnis erzeugen",
  web_search: "Websuche",
  modify_data: "Daten ändern",
  send_email: "E-Mail senden",
  paid_service: "Kostenpflichtiger Dienst",
  enable_integration: "Integration aktivieren",
};

const COST_MODE_LABELS: Record<CostMode, string> = {
  free_only: "Nur kostenlos",
  byok_only: "Nur eigene Schlüssel (BYOK)",
  user_approved_paid: "Kostenpflichtig nur mit Freigabe",
};

const RISK_LABELS: Record<string, string> = {
  low: "Niedrig",
  medium: "Mittel",
  high: "Hoch",
};

const RISK_CLASSES: Record<string, string> = {
  low: "border-emerald-300/30 bg-emerald-500/10 text-emerald-200",
  medium: "border-amber-300/30 bg-amber-500/10 text-amber-200",
  high: "border-rose-300/30 bg-rose-500/10 text-rose-200",
};

const STEP_STATUS_LABELS: Record<string, string> = {
  pending: "Offen",
  awaiting_approval: "Freigabe ausstehend",
  running: "Läuft",
  completed: "Erledigt",
  failed: "Fehlgeschlagen",
  skipped: "Übersprungen",
  cancelled: "Abgebrochen",
};

const EVENT_LABELS: Record<string, string> = {
  "mission.created": "Mission erstellt",
  "mission.plan_saved": "Plan gespeichert",
  "mission.confirmed": "Plan bestätigt",
  "mission.status_changed": "Status geändert",
  "mission.execution_started": "Ausführung gestartet",
  "mission.awaiting_approval": "Wartet auf Freigabe",
  "mission.completed": "Mission abgeschlossen",
  "mission.failed": "Mission fehlgeschlagen",
  "mission.evaluated": "Mission ausgewertet",
  "approval.requested": "Freigabe angefragt",
  "approval.approved": "Freigabe erteilt",
  "approval.denied": "Freigabe abgelehnt",
  "approval.expired": "Freigabe abgelaufen",
  "step.completed": "Schritt abgeschlossen",
  "step.failed": "Schritt fehlgeschlagen",
  "step.skipped": "Schritt übersprungen",
  "step.awaiting_approval": "Schritt wartet auf Freigabe",
  "optimizer.plan_generated": "Plan automatisch erzeugt",
  "policy.created": "Regel erstellt",
  "policy.updated": "Regel aktualisiert",
  "policy.deleted": "Regel gelöscht",
};

const LEVEL_CLASSES: Record<string, string> = {
  info: "border-violet-300/20 bg-white/5 text-white/70",
  warn: "border-amber-300/25 bg-amber-500/5 text-amber-200",
  error: "border-rose-300/25 bg-rose-500/5 text-rose-200",
};

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function stepErrorText(step: MissionStepRow): string | null {
  const error = step.error_json;
  if (!error || typeof error !== "object") return null;
  const message = asText((error as Record<string, unknown>).message);
  return message;
}

function stepOutputText(step: MissionStepRow): string | null {
  const output = step.output_json;
  if (!output || typeof output !== "object") return null;
  return asText((output as Record<string, unknown>).text);
}

function createDraftKey(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return Math.random().toString(36).slice(2);
}

function emptyDraft(): PlanDraft {
  return {
    key: createDraftKey(),
    title: "",
    action_type: "analyze",
    model_slug: "",
    estimated_cost_eur: "0",
    requires_document_permission: false,
  };
}

function draftsFromSteps(steps: MissionStepRow[]): PlanDraft[] {
  return [...steps]
    .sort((a, b) => a.step_order - b.step_order)
    .map((step) => {
      const { estimatedCostEur, hasDocumentPermission } =
        readStepCostAndPermission(step.input_json);
      return {
        key: step.id,
        title: step.title,
        action_type: step.action_type as ActionType,
        model_slug: step.model_slug ?? "",
        estimated_cost_eur: String(estimatedCostEur),
        requires_document_permission: hasDocumentPermission,
      };
    });
}

function draftsForDetail(data: MissionDetail): PlanDraft[] {
  const activeSteps = data.steps
    .filter((step) => step.plan_version === data.mission.active_plan_version)
    .sort((a, b) => a.step_order - b.step_order);

  if (activeSteps.length > 0) {
    return draftsFromSteps(activeSteps);
  }

  const editable =
    data.mission.status === "draft" ||
    data.mission.status === "planning" ||
    data.mission.status === "awaiting_confirmation";

  return editable ? [emptyDraft()] : [];
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("de-DE", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function buildMissionsUrl(search: string, status: string): string {
  const params = new URLSearchParams();
  if (search.trim().length > 0) params.set("q", search.trim());
  if (status.length > 0) params.set("status", status);
  const query = params.toString();
  return query.length > 0 ? `/api/missions?${query}` : "/api/missions";
}

function formatCost(value: number | string): string {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return "0,00 €";
  return `${numeric.toFixed(2).replace(".", ",")} €`;
}

export default function MissionsPage() {
  const [missions, setMissions] = useState<MissionListItem[]>([]);
  const [missionSearch, setMissionSearch] = useState("");
  const [missionStatusFilter, setMissionStatusFilter] = useState("");
  const [approvals, setApprovals] = useState<ApprovalRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<MissionDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [authExpired, setAuthExpired] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [goal, setGoal] = useState("");
  const [taskType, setTaskType] = useState("general");
  const [costMode, setCostMode] = useState<CostMode>("free_only");
  const [creating, setCreating] = useState(false);

  const [planDrafts, setPlanDrafts] = useState<PlanDraft[]>([]);

  const [rating, setRating] = useState<string>("");
  const [correctionNotes, setCorrectionNotes] = useState("");

  const handleError = useCallback((err: unknown) => {
    if (err instanceof ApiError) {
      if (err.status === 401) setAuthExpired(true);
      setError(err.message);
      return;
    }
    setError(
      "Die Anfrage konnte nicht verarbeitet werden. Bitte versuche es erneut."
    );
  }, []);

  const refreshLists = useCallback(async () => {
    const [missionsRes, approvalsRes] = await Promise.all([
      apiFetch<{ missions: MissionListItem[] }>(
        buildMissionsUrl(missionSearch, missionStatusFilter)
      ),
      apiFetch<{ approvals: ApprovalRow[] }>("/api/approvals?status=pending"),
    ]);
    setMissions(missionsRes.missions);
    setApprovals(approvalsRes.approvals);
  }, [missionSearch, missionStatusFilter]);

  const loadDetail = useCallback(async (id: string) => {
    setDetailLoading(true);
    try {
      const data = await apiFetch<MissionDetail>(`/api/missions/${id}`);
      setDetail(data);
      setPlanDrafts(draftsForDetail(data));
      const latest = data.evaluations?.[0];
      setRating(
        latest && latest.user_rating !== null ? String(latest.user_rating) : ""
      );
      setCorrectionNotes(latest?.correction_notes ?? "");
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const selectMission = useCallback(
    (id: string) => {
      if (id === selectedId) return;
      setSelectedId(id);
      setDetail(null);
      setPlanDrafts([]);
      setDetailLoading(true);
    },
    [selectedId]
  );

  const reloadAll = useCallback(
    async (missionId: string | null) => {
      await Promise.all([
        refreshLists(),
        missionId ? loadDetail(missionId) : Promise.resolve(),
      ]);
    },
    [refreshLists, loadDetail]
  );

  useEffect(() => {
    let active = true;

    async function load() {
      setLoading(true);
      try {
        const [missionsRes, approvalsRes] = await Promise.all([
          apiFetch<{ missions: MissionListItem[] }>("/api/missions"),
          apiFetch<{ approvals: ApprovalRow[] }>(
            "/api/approvals?status=pending"
          ),
        ]);
        if (!active) return;
        setMissions(missionsRes.missions);
        setApprovals(approvalsRes.approvals);
        setSelectedId(
          (current) => current ?? missionsRes.missions[0]?.id ?? null
        );
      } catch (err) {
        if (active) handleError(err);
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [handleError]);

  useEffect(() => {
    if (!selectedId) return;

    let active = true;

    async function load() {
      setDetailLoading(true);
      setError(null);
      try {
        const data = await apiFetch<MissionDetail>(`/api/missions/${selectedId}`);
        if (!active) return;
        setDetail(data);
        setPlanDrafts(draftsForDetail(data));
        const latest = data.evaluations?.[0];
        setRating(
          latest && latest.user_rating !== null
            ? String(latest.user_rating)
            : ""
        );
        setCorrectionNotes(latest?.correction_notes ?? "");
      } catch (err) {
        if (active) handleError(err);
      } finally {
        if (active) setDetailLoading(false);
      }
    }

    load();
    return () => {
      active = false;
    };
  }, [selectedId, handleError]);

  async function withBusy(key: string, action: () => Promise<void>) {
    setBusyAction(key);
    setError(null);
    try {
      await action();
    } catch (err) {
      handleError(err);
    } finally {
      setBusyAction(null);
    }



  }


  const handleSaveAsTemplate = useCallback(async () => {
    if (!detail) return;
    const templateName = window.prompt(
      "Name der Vorlage:",
      `Vorlage: ${detail.mission.goal.slice(0, 60)}`
    );
    if (!templateName || templateName.trim().length === 0) return;
    setBusyAction("save-template");
    setError(null);
    try {
      const activeSteps = detail.steps
        .filter((step) => step.plan_version === detail.mission.active_plan_version)
        .sort((a, b) => a.step_order - b.step_order);
      const res = await apiFetch<{ template: { id: string } }>("/api/templates", {
        method: "POST",
        body: JSON.stringify({
          name: templateName.trim().slice(0, 160),
          description: detail.mission.goal.slice(0, 2000),
          task_type: detail.mission.task_type,
          goal_template: detail.mission.goal,
          cost_mode: detail.mission.cost_mode,
          source_mission_id: detail.mission.id,
          steps: activeSteps.map((step) => ({
            title: step.title,
            action_type: step.action_type,
            instructions:
              typeof step.input_json?.instructions === "string"
                ? step.input_json.instructions
                : "",
            model_slug: step.model_slug,
            estimated_cost_eur: 0,
            requires_document_permission:
              step.input_json?.requires_document_permission === true,
          })),
        }),
      });
      if (!res?.template) throw new Error("Vorlage konnte nicht gespeichert werden.");
    } catch (err) {
      handleError(err);
    } finally {
      setBusyAction(null);
    }
  }, [detail, handleError]);

  async function handleCreateMission(event: React.FormEvent) {
    event.preventDefault();
    const trimmedGoal = goal.trim();
    if (trimmedGoal.length < 3) {
      setError("Bitte beschreibe dein Ziel mit mindestens 3 Zeichen.");
      return;
    }

    setCreating(true);
    setError(null);
    try {
      const data = await apiFetch<{ mission: MissionRow }>("/api/missions", {
        method: "POST",
        body: JSON.stringify({
          goal: trimmedGoal,
          task_type: taskType,
          cost_mode: costMode,
        }),
      });
      setGoal("");
      await refreshLists();
      selectMission(data.mission.id);
    } catch (err) {
      handleError(err);
    } finally {
      setCreating(false);
    }
  }

  async function handleSavePlan(event: React.FormEvent) {
    event.preventDefault();
    if (!detail) return;

    if (planDrafts.length === 0) {
      setError("Bitte füge mindestens einen Schritt hinzu.");
      return;
    }

    const steps: Array<{
      step_order: number;
      title: string;
      action_type: ActionType;
      model_slug: string | null;
      estimated_cost_eur: number;
      requires_document_permission: boolean;
      input_json: Record<string, unknown>;
    }> = [];
    for (let index = 0; index < planDrafts.length; index += 1) {
      const draft = planDrafts[index];
      const title = draft.title.trim();
      if (!title) {
        setError(`Schritt ${index + 1} benötigt einen Titel.`);
        return;
      }

      const cost = Number(draft.estimated_cost_eur || "0");
      if (!Number.isFinite(cost) || cost < 0 || cost > 10000) {
        setError(
          `Schritt ${index + 1}: Geschätzte Kosten müssen zwischen 0 und 10000 € liegen.`
        );
        return;
      }

      steps.push({
        step_order: index + 1,
        title,
        action_type: draft.action_type,
        model_slug: draft.model_slug.trim() || null,
        estimated_cost_eur: cost,
        requires_document_permission: draft.requires_document_permission,
        input_json: (() => {
          const existing = detail.steps.find((step) => step.id === draft.key);
          return existing &&
            existing.input_json &&
            typeof existing.input_json === "object"
            ? existing.input_json
            : {};
        })(),
      });
    }

    await withBusy("plan", async () => {
      await apiFetch(`/api/missions/${detail.mission.id}/plan`, {
        method: "POST",
        body: JSON.stringify({ steps }),
      });
      await reloadAll(detail.mission.id);
    });
  }

  async function handleGeneratePlan() {
    if (!detail) return;
    await withBusy("generate", async () => {
      await apiFetch(`/api/missions/${detail.mission.id}/plan/generate`, {
        method: "POST",
        body: JSON.stringify({ save: true }),
      });
      await reloadAll(detail.mission.id);
    });
  }

  async function executeMissionRaw(missionId: string): Promise<void> {
    await apiFetch(`/api/missions/${missionId}/execute`, {
      method: "POST",
    });
  }

  async function handleExecute() {
    if (!detail) return;
    const id = detail.mission.id;
    await withBusy("execute", async () => {
      await executeMissionRaw(id);
      await reloadAll(id);
    });
  }

  async function handleConfirmPlan() {
    if (!detail) return;
    const id = detail.mission.id;
    await withBusy("confirm", async () => {
      await apiFetch(`/api/missions/${id}/confirm`, {
        method: "POST",
      });
      let executeError: unknown = null;
      try {
        await executeMissionRaw(id);
      } catch (err) {
        executeError = err;
      }
      await reloadAll(id);
      if (executeError) handleError(executeError);
    });
  }

  async function handleEvaluate(event: React.FormEvent) {
    event.preventDefault();
    if (!detail) return;
    const ratingValue =
      rating.trim().length > 0 ? Number.parseInt(rating, 10) : null;
    await withBusy("evaluate", async () => {
      await apiFetch(`/api/missions/${detail.mission.id}/evaluate`, {
        method: "POST",
        body: JSON.stringify({
          user_rating:
            ratingValue !== null && Number.isFinite(ratingValue)
              ? ratingValue
              : null,
          correction_notes: correctionNotes.trim() || null,
        }),
      });
      await reloadAll(detail.mission.id);
    });
  }

  async function handleTransition(status: "paused" | "running" | "cancelled") {
    if (!detail) return;
    if (
      status === "cancelled" &&
      typeof window !== "undefined" &&
      !window.confirm("Mission wirklich abbrechen?")
    ) {
      return;
    }

    await withBusy(`transition-${status}`, async () => {
      await apiFetch(`/api/missions/${detail.mission.id}/transition`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      await reloadAll(detail.mission.id);
    });
  }

  async function handleRequestApproval(stepId: string) {
    if (!detail) return;
    await withBusy(`approval-${stepId}`, async () => {
      await apiFetch(
        `/api/missions/${detail.mission.id}/steps/${stepId}/approval`,
        { method: "POST" }
      );
      await reloadAll(detail.mission.id);
    });
  }

  async function handleDecision(
    approvalId: string,
    decision: "approved" | "denied"
  ) {
    const missionId = selectedId;
    await withBusy(`decision-${approvalId}`, async () => {
      const result = await apiFetch<{ missionStatus: MissionStatus }>(
        `/api/approvals/${approvalId}/decision`,
        {
          method: "POST",
          body: JSON.stringify({ decision }),
        }
      );
      let executeError: unknown = null;
      if (result.missionStatus === "running" && missionId) {
        try {
          await executeMissionRaw(missionId);
        } catch (err) {
          executeError = err;
        }
      }
      await reloadAll(missionId);
      if (executeError) handleError(executeError);
    });
  }

  function addPlanStep() {
    setPlanDrafts((current) => [...current, emptyDraft()]);
  }

  function removePlanStep(index: number) {
    setPlanDrafts((current) =>
      current.filter((_, itemIndex) => itemIndex !== index)
    );
  }

  function updatePlanStep(
    index: number,
    patch: Partial<Omit<PlanDraft, "key">>
  ) {
    setPlanDrafts((current) =>
      current.map((draft, itemIndex) =>
        itemIndex === index ? { ...draft, ...patch } : draft
      )
    );
  }

  const activeSteps = detail
    ? detail.steps
        .filter(
          (step) => step.plan_version === detail.mission.active_plan_version
        )
        .sort((a, b) => a.step_order - b.step_order)
    : [];

  const canEditPlan =
    detail !== null &&
    (detail.mission.status === "draft" ||
      detail.mission.status === "planning" ||
      detail.mission.status === "awaiting_confirmation");

  const canRequestApproval =
    detail !== null &&
    (detail.mission.status === "running" ||
      detail.mission.status === "awaiting_approval");

  const selectedMission =
    detail?.mission ?? missions.find((mission) => mission.id === selectedId);

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#0B0820] px-6 pb-16 text-white">
      <div className="pointer-events-none absolute left-1/2 top-[-160px] h-[700px] w-[1000px] -translate-x-1/2 rounded-full bg-violet-600/50 blur-[140px]" />
      <div className="pointer-events-none absolute right-[-180px] top-1/3 h-[600px] w-[600px] rounded-full bg-fuchsia-600/25 blur-[140px]" />
      <div className="pointer-events-none absolute left-[-180px] top-2/3 h-[600px] w-[600px] rounded-full bg-indigo-600/30 blur-[140px]" />

      <AppHeader />

      <section className="relative z-10 mx-auto w-full max-w-6xl">
        <div className="mb-8">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
            Kommandozentrale
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Deine{" "}
            <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
              Missionen
            </span>
          </h1>
          <p className="mt-2 text-sm text-white/60">
            Plane Schritte, wende Regeln an und gib kritische Aktionen bewusst
            frei.
          </p>
        </div>

        {error ? (
          <div
            role="alert"
            className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-300"
          >
            <span>{error}</span>
            <div className="flex items-center gap-3">
              {authExpired ? (
                <Link href="/login" className="font-semibold underline">
                  Neu anmelden
                </Link>
              ) : null}
              <button
                type="button"
                onClick={() => setError(null)}
                className="text-xs underline opacity-80 hover:opacity-100"
              >
                Schließen
              </button>
            </div>
          </div>
        ) : null}

        <div className="grid gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
          <div className="space-y-6">
            <section className="relative rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Neue Mission</h2>
                <Link
                  href="/app/templates"
                  className="text-xs text-violet-300 underline hover:text-violet-200"
                >
                  Aus Vorlage
                </Link>
              </div>
              <form onSubmit={handleCreateMission} className="space-y-4">
                <div>
                  <label
                    htmlFor="mission-goal"
                    className="mb-2 block text-xs font-medium uppercase tracking-wider text-violet-300/70"
                  >
                    Ziel
                  </label>
                  <textarea
                    id="mission-goal"
                    value={goal}
                    onChange={(event) => setGoal(event.target.value)}
                    rows={3}
                    placeholder="Beschreibe dein Ziel …"
                    className="w-full resize-y rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30 focus:border-violet-400"
                  />
                </div>

                <div>
                  <label
                    htmlFor="mission-task-type"
                    className="mb-2 block text-xs font-medium uppercase tracking-wider text-violet-300/70"
                  >
                    Aufgabentyp
                  </label>
                  <select
                    id="mission-task-type"
                    value={taskType}
                    onChange={(event) => setTaskType(event.target.value)}
                    className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                  >
                    <option value="general" className="bg-[#0F0A26]">
                      Allgemein
                    </option>
                    <option value="recherche" className="bg-[#0F0A26]">
                      Recherche
                    </option>
                    <option value="analyse" className="bg-[#0F0A26]">
                      Analyse
                    </option>
                    <option value="text" className="bg-[#0F0A26]">
                      Text
                    </option>
                    <option value="automatisierung" className="bg-[#0F0A26]">
                      Automatisierung
                    </option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="mission-cost-mode"
                    className="mb-2 block text-xs font-medium uppercase tracking-wider text-violet-300/70"
                  >
                    Kostenmodus
                  </label>
                  <select
                    id="mission-cost-mode"
                    value={costMode}
                    onChange={(event) =>
                      setCostMode(event.target.value as CostMode)
                    }
                    className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                  >
                    {COST_MODES.map((mode) => (
                      <option key={mode} value={mode} className="bg-[#0F0A26]">
                        {COST_MODE_LABELS[mode]}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="submit"
                  disabled={creating || !goal.trim()}
                  className="w-full rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-5 py-2.5 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-40"
                >
                  {creating ? "Wird erstellt…" : "Mission starten"}
                </button>
              </form>
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold">Deine Missionen</h2>
                <Link
                  href="/app/templates"
                  className="text-xs text-violet-300 underline hover:text-violet-200"
                >
                  Vorlagen
                </Link>
              </div>
              <div className="mb-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_150px_auto]">
                <input
                  type="search"
                  value={missionSearch}
                  onChange={(event) => setMissionSearch(event.target.value)}
                  placeholder="Missionen suchen …"
                  aria-label="Missionen suchen"
                  className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30 focus:border-violet-400"
                />
                <select
                  value={missionStatusFilter}
                  onChange={(event) => setMissionStatusFilter(event.target.value)}
                  aria-label="Status filtern"
                  className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                >
                  <option value="" className="bg-[#0F0A26]">
                    Alle Status
                  </option>
                  {MISSION_STATUSES.map((status) => (
                    <option key={status} value={status} className="bg-[#0F0A26]">
                      {STATUS_LABELS[status] ?? status}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => withBusy("filter", refreshLists)}
                  disabled={busyAction !== null}
                  className="rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-violet-200 transition hover:bg-white/10 disabled:opacity-40"
                >
                  {busyAction === "filter" ? "…" : "Filtern"}
                </button>
              </div>
              {loading ? (
                <p className="text-sm text-white/50">Missionen werden geladen …</p>
              ) : missions.length === 0 ? (
                <p className="text-sm text-white/50">
                  Noch keine Mission vorhanden. Erstelle deine erste Mission
                  links.
                </p>
              ) : (
                <ul className="space-y-3">
                  {missions.map((mission) => (
                    <li key={mission.id}>
                      <button
                        type="button"
                        onClick={() => selectMission(mission.id)}
                        className={`w-full rounded-xl border p-3 text-left transition ${
                          mission.id === selectedId
                            ? "border-violet-400/60 bg-violet-500/15"
                            : "border-violet-300/15 bg-white/5 hover:border-violet-300/40 hover:bg-white/10"
                        }`}
                      >
                        <div className="mb-2 flex items-start justify-between gap-2">
                          <span className="line-clamp-2 text-sm font-medium text-white">
                            {mission.goal}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                              STATUS_CLASSES[mission.status]
                            }`}
                          >
                            {STATUS_LABELS[mission.status]}
                          </span>
                          <span className="text-[11px] text-white/40">
                            {formatDateTime(mission.created_at)}
                          </span>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-5">
              <h2 className="mb-4 text-lg font-semibold">Offene Freigaben</h2>
              {approvals.length === 0 ? (
                <p className="text-sm text-white/50">
                  Keine offenen Freigaben.
                </p>
              ) : (
                <ul className="space-y-3">
                  {approvals.map((approval) => {
                    const mission = missions.find(
                      (item) => item.id === approval.mission_id
                    );
                    return (
                      <li
                        key={approval.id}
                        className="rounded-xl border border-amber-300/25 bg-amber-500/5 p-3"
                      >
                        <p className="text-sm font-medium text-white">
                          {ACTION_LABELS[
                            approval.action_type as ActionType
                          ] ?? approval.action_type}
                        </p>
                        <p className="mt-1 text-xs text-white/60">
                          {approval.reason}
                        </p>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-white/50">
                          <span
                            className={`rounded-full border px-2 py-0.5 font-semibold ${
                              RISK_CLASSES[approval.risk_level] ??
                              "border-white/20 bg-white/5 text-white/60"
                            }`}
                          >
                            Risiko:{" "}
                            {RISK_LABELS[approval.risk_level] ??
                              approval.risk_level}
                          </span>
                          <span>
                            {formatCost(approval.estimated_cost_eur)}
                          </span>
                          <span>
                            bis {formatDateTime(approval.expires_at)}
                          </span>
                        </div>
                        {mission ? (
                          <button
                            type="button"
                            onClick={() => selectMission(mission.id)}
                            className="mt-2 block max-w-full truncate text-left text-xs text-violet-300 underline hover:text-violet-200"
                          >
                            {mission.goal}
                          </button>
                        ) : null}
                        <div className="mt-3 flex gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handleDecision(approval.id, "approved")
                            }
                            disabled={busyAction !== null}
                            className="flex-1 rounded-lg bg-gradient-to-r from-violet-500 to-fuchsia-500 px-3 py-1.5 text-xs font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
                          >
                            Freigeben
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleDecision(approval.id, "denied")
                            }
                            disabled={busyAction !== null}
                            className="flex-1 rounded-lg border border-rose-300/30 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-40"
                          >
                            Ablehnen
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          <div className="min-w-0">
            {!selectedId ? (
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-8 text-center text-sm text-white/50">
                Wähle links eine Mission aus oder erstelle eine neue.
              </div>
            ) : detailLoading && !detail ? (
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-8 text-center text-sm text-white/50">
                Mission wird geladen …
              </div>
            ) : detail ? (
              <div className="space-y-6">
                <section className="relative rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
                        Mission
                      </p>
                      <h2 className="break-words text-xl font-semibold text-white">
                        {detail.mission.goal}
                      </h2>
                      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-white/50">
                        <span
                          className={`rounded-full border px-2.5 py-1 font-semibold ${
                            STATUS_CLASSES[detail.mission.status]
                          }`}
                        >
                          {STATUS_LABELS[detail.mission.status]}
                        </span>
                        <span>
                          Modus: {COST_MODE_LABELS[detail.mission.cost_mode]}
                        </span>
                        <span>Aufgabentyp: {detail.mission.task_type}</span>
                        <span>
                          Planversion: {detail.mission.active_plan_version}
                        </span>
                        <span>
                          Erstellt: {formatDateTime(detail.mission.created_at)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <a
                        href={`/api/missions/${detail.mission.id}/export?format=markdown`}
                        className="rounded-lg border border-violet-300/20 bg-white/5 px-4 py-2 text-sm text-violet-200 transition hover:bg-white/10"
                      >
                        Export (.md)
                      </a>
                      <a
                        href={`/api/missions/${detail.mission.id}/export?format=json`}
                        className="rounded-lg border border-violet-300/20 bg-white/5 px-4 py-2 text-sm text-violet-200 transition hover:bg-white/10"
                      >
                        Export (.json)
                      </a>
                      <button
                        type="button"
                        onClick={handleSaveAsTemplate}
                        disabled={busyAction !== null}
                        className="rounded-lg border border-violet-300/20 bg-white/5 px-4 py-2 text-sm text-violet-200 transition hover:bg-white/10 disabled:opacity-40"
                      >
                        Als Vorlage speichern
                      </button>
                      {detail.mission.status === "awaiting_confirmation" ? (
                        <button
                          type="button"
                          onClick={handleConfirmPlan}
                          disabled={busyAction !== null}
                          className="rounded-lg bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-40"
                        >
                          {busyAction === "confirm"
                            ? "Wird bestätigt…"
                            : "Plan bestätigen & ausführen"}
                        </button>
                      ) : null}

                      {detail.mission.status === "running" ? (
                        <button
                          type="button"
                          onClick={handleExecute}
                          disabled={busyAction !== null}
                          className="rounded-lg bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-40"
                        >
                          {busyAction === "execute"
                            ? "Wird ausgeführt…"
                            : "Mission ausführen"}
                        </button>
                      ) : null}

                      {detail.mission.status === "running" ||
                      detail.mission.status === "awaiting_approval" ? (
                        <button
                          type="button"
                          onClick={() => handleTransition("paused")}
                          disabled={busyAction !== null}
                          className="rounded-lg border border-violet-300/20 bg-white/5 px-4 py-2 text-sm text-violet-200 transition hover:bg-white/10 disabled:opacity-40"
                        >
                          Pausieren
                        </button>
                      ) : null}

                      {detail.mission.status === "paused" ? (
                        <button
                          type="button"
                          onClick={() => handleTransition("running")}
                          disabled={busyAction !== null}
                          className="rounded-lg bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-40"
                        >
                          Fortsetzen
                        </button>
                      ) : null}

                      {detail.mission.status !== "completed" &&
                      detail.mission.status !== "failed" &&
                      detail.mission.status !== "cancelled" ? (
                        <button
                          type="button"
                          onClick={() => handleTransition("cancelled")}
                          disabled={busyAction !== null}
                          className="rounded-lg border border-rose-300/30 bg-rose-500/10 px-4 py-2 text-sm text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-40"
                        >
                          Abbrechen
                        </button>
                      ) : null}
                    </div>
                  </div>
                </section>

                <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-lg font-semibold">Plan</h3>
                    {canEditPlan ? (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleGeneratePlan}
                          disabled={busyAction !== null}
                          className="rounded-lg border border-violet-300/20 bg-white/5 px-3 py-1.5 text-xs text-violet-200 transition hover:bg-white/10 disabled:opacity-40"
                        >
                          {busyAction === "generate"
                            ? "Plan wird erzeugt…"
                            : "Plan automatisch erzeugen"}
                        </button>
                        <button
                          type="button"
                          onClick={addPlanStep}
                          className="rounded-lg border border-violet-300/20 bg-white/5 px-3 py-1.5 text-xs text-violet-200 transition hover:bg-white/10"
                        >
                          Schritt hinzufügen
                        </button>
                      </div>
                    ) : null}
                  </div>

                  {canEditPlan ? (
                    <form onSubmit={handleSavePlan} className="space-y-4">
                      {planDrafts.map((draft, index) => (
                        <div
                          key={draft.key}
                          className="rounded-xl border border-violet-300/15 bg-white/5 p-4"
                        >
                          <div className="mb-3 flex items-center justify-between">
                            <span className="text-xs font-semibold uppercase tracking-wider text-violet-300/70">
                              Schritt {index + 1}
                            </span>
                            {planDrafts.length > 1 ? (
                              <button
                                type="button"
                                onClick={() => removePlanStep(index)}
                                className="text-xs text-rose-300 underline hover:text-rose-200"
                              >
                                Entfernen
                              </button>
                            ) : null}
                          </div>

                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="sm:col-span-2">
                              <label
                                htmlFor={`step-title-${draft.key}`}
                                className="mb-1 block text-[11px] uppercase tracking-wider text-white/40"
                              >
                                Titel
                              </label>
                              <input
                                id={`step-title-${draft.key}`}
                                type="text"
                                value={draft.title}
                                onChange={(event) =>
                                  updatePlanStep(index, {
                                    title: event.target.value,
                                  })
                                }
                                placeholder="Was soll in diesem Schritt passieren?"
                                className="w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30 focus:border-violet-400"
                              />
                            </div>

                            <div>
                              <label
                                htmlFor={`step-action-${draft.key}`}
                                className="mb-1 block text-[11px] uppercase tracking-wider text-white/40"
                              >
                                Aktion
                              </label>
                              <select
                                id={`step-action-${draft.key}`}
                                value={draft.action_type}
                                onChange={(event) =>
                                  updatePlanStep(index, {
                                    action_type: event.target.value as ActionType,
                                  })
                                }
                                className="w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                              >
                                {ACTION_TYPES.map((action) => (
                                  <option
                                    key={action}
                                    value={action}
                                    className="bg-[#0F0A26]"
                                  >
                                    {ACTION_LABELS[action]}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div>
                              <label
                                htmlFor={`step-cost-${draft.key}`}
                                className="mb-1 block text-[11px] uppercase tracking-wider text-white/40"
                              >
                                Geschätzte Kosten (€)
                              </label>
                              <input
                                id={`step-cost-${draft.key}`}
                                type="number"
                                min="0"
                                max="10000"
                                step="0.01"
                                value={draft.estimated_cost_eur}
                                onChange={(event) =>
                                  updatePlanStep(index, {
                                    estimated_cost_eur: event.target.value,
                                  })
                                }
                                className="w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                              />
                            </div>

                            <div>
                              <label
                                htmlFor={`step-model-${draft.key}`}
                                className="mb-1 block text-[11px] uppercase tracking-wider text-white/40"
                              >
                                Modell (optional)
                              </label>
                              <input
                                id={`step-model-${draft.key}`}
                                type="text"
                                value={draft.model_slug}
                                onChange={(event) =>
                                  updatePlanStep(index, {
                                    model_slug: event.target.value,
                                  })
                                }
                                placeholder="z. B. free/deepseek-v4.1-flash"
                                className="w-full rounded-lg border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30 focus:border-violet-400"
                              />
                            </div>

                            <label className="flex items-center gap-2 text-xs text-white/60 sm:col-span-2">
                              <input
                                type="checkbox"
                                checked={draft.requires_document_permission}
                                onChange={(event) =>
                                  updatePlanStep(index, {
                                    requires_document_permission:
                                      event.target.checked,
                                  })
                                }
                                className="h-4 w-4 accent-violet-500"
                              />
                              Dokumentberechtigung für diesen Schritt erteilt
                            </label>
                          </div>
                        </div>
                      ))}

                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="submit"
                          disabled={busyAction !== null}
                          className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-40"
                        >
                          {busyAction === "plan"
                            ? "Plan wird gespeichert…"
                            : "Plan speichern"}
                        </button>
                        <p className="text-xs text-white/40">
                          Kritische Schritte werden automatisch als
                          freigabepflichtig markiert.
                        </p>
                      </div>
                    </form>
                  ) : activeSteps.length === 0 ? (
                    <p className="text-sm text-white/50">
                      Für diese Planversion sind keine Schritte vorhanden.
                    </p>
                  ) : (
                    <ol className="space-y-3">
                      {activeSteps.map((step) => {
                        const stepApprovals = detail.approvals.filter(
                          (approval) => approval.step_id === step.id
                        );
                        const hasApprovedApproval = stepApprovals.some(
                          (approval) => approval.status === "approved"
                        );
                        const hasPendingApproval = stepApprovals.some(
                          (approval) => approval.status === "pending"
                        );
                        const outputText = stepOutputText(step);
                        const errorText = stepErrorText(step);

                        return (
                          <li
                            key={step.id}
                            className="rounded-xl border border-violet-300/15 bg-white/5 p-4"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-xs font-semibold uppercase tracking-wider text-violet-300/70">
                                  Schritt {step.step_order}
                                </p>
                                <h4 className="mt-1 break-words font-medium text-white">
                                  {step.title}
                                </h4>
                                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px] text-white/50">
                                  <span>
                                    {ACTION_LABELS[
                                      step.action_type as ActionType
                                    ] ?? step.action_type}
                                  </span>
                                  <span
                                    className={`rounded-full border px-2 py-0.5 font-semibold ${
                                      RISK_CLASSES[step.risk_level] ??
                                      "border-white/20 bg-white/5 text-white/60"
                                    }`}
                                  >
                                    Risiko:{" "}
                                    {RISK_LABELS[step.risk_level] ??
                                      step.risk_level}
                                  </span>
                                  <span>
                                    Status:{" "}
                                    {STEP_STATUS_LABELS[step.status] ??
                                      step.status}
                                  </span>
                                  {hasApprovedApproval ? (
                                    <span className="rounded-full border border-emerald-300/30 bg-emerald-500/10 px-2 py-0.5 font-semibold text-emerald-200">
                                      Freigegeben
                                    </span>
                                  ) : null}
                                  {step.model_slug ? (
                                    <span>Modell: {step.model_slug}</span>
                                  ) : null}
                                </div>
                              </div>

                              {canRequestApproval &&
                              step.status === "pending" &&
                              !hasApprovedApproval &&
                              !hasPendingApproval ? (
                                <button
                                  type="button"
                                  onClick={() => handleRequestApproval(step.id)}
                                  disabled={busyAction !== null}
                                  className="rounded-lg border border-violet-300/20 bg-white/5 px-3 py-1.5 text-xs text-violet-200 transition hover:bg-white/10 disabled:opacity-40"
                                >
                                  {busyAction === `approval-${step.id}`
                                    ? "Wird angefragt…"
                                    : "Freigabe anfragen"}
                                </button>
                              ) : null}
                            </div>
                            {outputText ? (
                              <div className="mt-3 rounded-lg border border-violet-300/10 bg-[#0B0820]/60 p-3">
                                <p className="mb-1 text-[11px] uppercase tracking-wider text-violet-300/60">
                                  Ergebnis
                                </p>
                                <p className="max-h-72 overflow-y-auto whitespace-pre-wrap text-sm text-white/75">
                                  {outputText}
                                </p>
                              </div>
                            ) : null}
                            {errorText ? (
                              <div className="mt-3 rounded-lg border border-rose-300/25 bg-rose-500/10 p-3 text-sm text-rose-200">
                                {errorText}
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </section>

                {detail.mission.status === "completed" ||
                detail.mission.status === "failed" ? (
                  <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                    <h3 className="mb-4 text-lg font-semibold">
                      Auswertung & Feedback
                    </h3>
                    {detail.evaluations.length > 0 ? (
                      <div className="mb-4 space-y-3">
                        {detail.evaluations.slice(0, 3).map(
                          (evaluation: MissionEvaluationRow) => (
                            <div
                              key={evaluation.id}
                              className="rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                    evaluation.passed_checks
                                      ? "border-emerald-300/30 bg-emerald-500/10 text-emerald-200"
                                      : "border-amber-300/30 bg-amber-500/10 text-amber-200"
                                  }`}
                                >
                                  {evaluation.passed_checks
                                    ? "Bestanden"
                                    : "Nicht bestanden"}
                                </span>
                                <span className="text-xs text-white/40">
                                  {formatDateTime(evaluation.created_at)}
                                </span>
                              </div>
                              <p className="mt-2 text-xs text-white/60">
                                Qualität:{" "}
                                {typeof evaluation.criteria_json?.quality_score ===
                                "number"
                                  ? evaluation.criteria_json.quality_score.toFixed(
                                      2
                                    )
                                  : "—"}
                                {evaluation.user_rating !== null
                                  ? ` · Bewertung: ${evaluation.user_rating}/5`
                                  : ""}
                              </p>
                              {Array.isArray(
                                evaluation.criteria_json?.insights
                              ) ? (
                                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-white/60">
                                  {(
                                    evaluation.criteria_json
                                      .insights as unknown[]
                                  ).map((insight, index) => (
                                    <li key={index}>{String(insight)}</li>
                                  ))}
                                </ul>
                              ) : null}
                              {evaluation.correction_notes ? (
                                <p className="mt-2 text-xs text-white/60">
                                  Korrektur: {evaluation.correction_notes}
                                </p>
                              ) : null}
                            </div>
                          )
                        )}
                      </div>
                    ) : (
                      <p className="mb-4 text-sm text-white/50">
                        Noch keine Auswertung vorhanden.
                      </p>
                    )}

                    <form onSubmit={handleEvaluate} className="space-y-3">
                      <div>
                        <label
                          htmlFor="mission-rating"
                          className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70"
                        >
                          Deine Bewertung (1–5, optional)
                        </label>
                        <select
                          id="mission-rating"
                          value={rating}
                          onChange={(event) => setRating(event.target.value)}
                          className="w-full max-w-[220px] rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-violet-400"
                        >
                          <option value="" className="bg-[#0F0A26]">
                            Keine Bewertung
                          </option>
                          {[1, 2, 3, 4, 5].map((value) => (
                            <option
                              key={value}
                              value={String(value)}
                              className="bg-[#0F0A26]"
                            >
                              {value} / 5
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="mission-correction"
                          className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70"
                        >
                          Korrekturhinweise (optional)
                        </label>
                        <textarea
                          id="mission-correction"
                          value={correctionNotes}
                          onChange={(event) =>
                            setCorrectionNotes(event.target.value)
                          }
                          rows={3}
                          placeholder="Was soll beim nächsten Mal besser laufen?"
                          className="w-full resize-y rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none placeholder:text-white/30 focus:border-violet-400"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busyAction !== null}
                        className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-40"
                      >
                        {busyAction === "evaluate"
                          ? "Wird gespeichert…"
                          : "Bewertung speichern"}
                      </button>
                    </form>
                  </section>
                ) : null}

                <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                  <h3 className="mb-4 text-lg font-semibold">
                    Ausführungsprotokoll
                  </h3>
                  {detail.runLogs.length === 0 ? (
                    <p className="text-sm text-white/50">
                      Noch keine Ausführungsprotokolle vorhanden.
                    </p>
                  ) : (
                    <ol className="space-y-2">
                      {detail.runLogs.map((log: MissionRunLogRow) => (
                        <li
                          key={log.id}
                          className={`rounded-xl border p-3 text-sm ${
                            LEVEL_CLASSES[log.level] ??
                            "border-violet-300/20 bg-white/5 text-white/70"
                          }`}
                        >
                          <p>{log.message}</p>
                          <p className="mt-1 text-[11px] opacity-70">
                            {log.level} · {log.event_type}
                            {log.agent_key ? ` · ${log.agent_key}` : ""} ·{" "}
                            {formatDateTime(log.created_at)}
                          </p>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>

                <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
                  <h3 className="mb-4 text-lg font-semibold">Protokoll</h3>
                  {detail.auditEvents.length === 0 ? (
                    <p className="text-sm text-white/50">
                      Noch keine Ereignisse vorhanden.
                    </p>
                  ) : (
                    <ol className="space-y-3">
                      {detail.auditEvents.map((event: AuditEventRow) => (
                        <li
                          key={event.id}
                          className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm"
                        >
                          <div>
                            <p className="font-medium text-white">
                              {EVENT_LABELS[event.event_type] ??
                                event.event_type}
                            </p>
                            <p className="mt-0.5 text-xs text-white/40">
                              Akteur: {event.actor}
                            </p>
                          </div>
                          <time className="text-xs text-white/40">
                            {formatDateTime(event.created_at)}
                          </time>
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              </div>
            ) : (
              <div className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-8 text-center text-sm text-white/50">
                {selectedMission
                  ? "Mission konnte nicht geladen werden."
                  : "Wähle links eine Mission aus."}
              </div>
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
