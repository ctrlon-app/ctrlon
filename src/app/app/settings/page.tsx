"use client";

import { useRouter } from "next/navigation";
import { findProviderModelUrl } from "@/lib/ai/provider-links";
import { useCallback, useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";

const ACTION_TYPES = [
  "analyze",
  "plan",
  "select_model",
  "read_document",
  "generate_result",
  "web_search",
  "modify_data",
  "send_email",
  "paid_service",
  "enable_integration",
] as const;

const ACTION_LABELS: Record<string, string> = {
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

const RULE_TYPE_LABELS: Record<string, string> = {
  privacy: "Datenschutz",
  cost: "Kosten",
  approval: "Freigaben",
  source: "Quellen",
};

interface PolicyRow {
  id: string;
  rule_type: string;
  name: string;
  config_json: Record<string, unknown>;
  is_active: boolean;
}

interface ProvidersResponse {
  cost_mode: string;
  allow_paid_fallback: boolean;
  connected_provider_count: number;
  has_connected_model: boolean;
  privacy_requirement_active: boolean;
  providers: Array<{
    key: string;
    is_custom?: boolean;
    display_name: string;
    kind: string;
    is_connected: boolean;
    billing_mode: string;
    privacy_tier: string;
    model_count: number;
    website_url?: string | null;
    provider_page_url?: string | null;
    key_help_url?: string | null;
    models: Array<{
      slug: string;
      url?: string | null;
      display_name: string;
      cost_input_per_1m_eur: number;
      cost_output_per_1m_eur: number;
      privacy_tier: string;
      is_available: boolean;
      billing_mode: string;
      strengths: string[];
      quality_score: number;
    }>;
  }>;
}

interface FreeCatalogProvider {
  slug: string;
  name: string;
  base_url: string;
  website_url: string | null;
  provider_page_url: string | null;
  key_help_url: string | null;
  models: Array<{ id: string; name: string; url: string | null; context_tokens: number | null; vision: boolean | null }>;
  rate_limit: string | null;
  daily_limit: string | null;
}
interface FreeCatalogResponse {
  providers: FreeCatalogProvider[];
  provider_count: number;
}
interface Profile {
  display_name: string | null;
  company: string | null;
  locale: string;
  timezone: string;
  autonomy_level: string;
}

interface OrganizationRow {
  id: string;
  name: string;
  owner_id: string;
  created_at: string;
  members: Array<{ organization_id: string; user_id: string; role: string }>;
}

const AUTONOMY_OPTIONS: Array<{ value: string; label: string; description: string }> = [
  {
    value: "assisted",
    label: "Assistiert",
    description: "Jeder Schritt ohne ausdrückliche Freigabe wird freigabepflichtig.",
  },
  {
    value: "controlled",
    label: "Kontrolliert",
    description: "Standard: Regeln, Risikostufen und Freigabe-Gates der Plattform greifen.",
  },
  {
    value: "extended",
    label: "Erweitert",
    description: "Freigaberegeln entfallen nur für risikoarme Aktionen; kritische Aktionen und Datenschutz-/Kostenregeln bleiben verbindlich.",
  },
];

function summarizeConfig(config: Record<string, unknown>): string {
  const parts: string[] = [];
  if (config.requireEuOrZeroRetention === true) {
    parts.push("EU-/Zero-Retention erforderlich");
  }
  if (typeof config.maxCostEurPerStep === "number") {
    parts.push(`Max. ${config.maxCostEurPerStep} €/Schritt`);
  }
  if (typeof config.maxCostEurPerMission === "number") {
    parts.push(`Max. ${config.maxCostEurPerMission} €/Mission`);
  }
  if (Array.isArray(config.requireApprovalForActions)) {
    parts.push(
      `Freigabe für: ${(config.requireApprovalForActions as string[]).join(", ")}`
    );
  }
  if (config.allowExternalWebSearch === false) {
    parts.push("Externe Websuche untersagt");
  }
  if (config.allowExternalWebSearch === true) {
    parts.push("Externe Websuche erlaubt");
  }
  if (config.requireSources === true) {
    parts.push("Quellenangaben erforderlich");
  }
  if (config.allowDocumentAnalysis === false) {
    parts.push("Dokumentanalyse untersagt");
  }
  return parts.length > 0 ? parts.join(" · ") : "Keine Bedingungen";
}

export default function SettingsPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile>({
    display_name: "",
    company: "",
    locale: "de",
    timezone: "Europe/Berlin",
    autonomy_level: "controlled",
  });
  const [organizations, setOrganizations] = useState<OrganizationRow[]>([]);
  const [orgName, setOrgName] = useState("");
  const [orgBusy, setOrgBusy] = useState<string | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [accountBusy, setAccountBusy] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [profileAvailable, setProfileAvailable] = useState(true);
  const [profileBusy, setProfileBusy] = useState(false);

  const [policies, setPolicies] = useState<PolicyRow[]>([]);
  const [policyBusy, setPolicyBusy] = useState<string | null>(null);
  const [ruleType, setRuleType] = useState("privacy");
  const [policyName, setPolicyName] = useState("");
  const [requireEu, setRequireEu] = useState(true);
  const [maxCostStep, setMaxCostStep] = useState("");
  const [maxCostMission, setMaxCostMission] = useState("");
  const [approvalActions, setApprovalActions] = useState<string[]>([]);
  const [allowWebSearch, setAllowWebSearch] = useState(true);
  const [requireSources, setRequireSources] = useState(false);

  const [providers, setProviders] = useState<ProvidersResponse | null>(null);
  const [freeCatalog, setFreeCatalog] = useState<FreeCatalogResponse | null>(null);
  const [selectedProvider, setSelectedProvider] = useState("");
  const [selectedModels, setSelectedModels] = useState<string[]>([]);
  const [providerApiKey, setProviderApiKey] = useState("");
  const [providerBusy, setProviderBusy] = useState(false);
  const [providerLink, setProviderLink] = useState<{ title: string; url: string } | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setError(null);
    const [profileRes, policiesRes, providersRes, orgsRes, catalogRes] = await Promise.allSettled([
      fetch("/api/profile", { headers: { Accept: "application/json" } }),
      fetch("/api/policies", { headers: { Accept: "application/json" } }),
      fetch("/api/providers", { headers: { Accept: "application/json" } }),
      fetch("/api/organizations", { headers: { Accept: "application/json" } }),
      fetch("/api/providers/catalog", { headers: { Accept: "application/json" } }),
    ]);

    if (profileRes.status === "fulfilled") {
      const res = profileRes.value;
      const payload = await res.json().catch(() => null);
      if (res.ok && payload?.profile) {
        setProfile({
          display_name: payload.profile.display_name ?? "",
          company: payload.profile.company ?? "",
          locale: payload.profile.locale ?? "de",
          timezone: payload.profile.timezone ?? "Europe/Berlin",
          autonomy_level: payload.profile.autonomy_level ?? "controlled",
        });
        setEmail(payload.email ?? null);
        setProfileAvailable(true);
      } else {
        setProfileAvailable(false);
        if (typeof payload?.error === "string") setNotice(payload.error);
      }
    }

    if (policiesRes.status === "fulfilled") {
      const res = policiesRes.value;
      const payload = await res.json().catch(() => null);
      if (res.ok) {
        setPolicies(payload?.policies ?? []);
      } else if (typeof payload?.error === "string") {
        setError(payload.error);
      }
    }

    if (providersRes.status === "fulfilled") {
      const res = providersRes.value;
      const payload = await res.json().catch(() => null);
      if (res.ok) setProviders(payload as ProvidersResponse);
    }

    if (orgsRes.status === "fulfilled") {
      const res = orgsRes.value;
      const payload = await res.json().catch(() => null);
      if (res.ok) setOrganizations(payload?.organizations ?? []);
    }

    if (catalogRes.status === "fulfilled") {
      const res = catalogRes.value;
      const payload = await res.json().catch(() => null);
      if (res.ok) setFreeCatalog(payload as FreeCatalogResponse);
    }
  }, []);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      await loadAll();
      if (active) setLoading(false);
    }
    load();
    return () => {
      active = false;
    };
  }, [loadAll]);

  async function handleProfileSave(event: React.FormEvent) {
    event.preventDefault();
    setProfileBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          display_name: profile.display_name?.trim() ?? "",
          company: profile.company?.trim() ?? "",
          locale: profile.locale.trim(),
          timezone: profile.timezone.trim(),
          autonomy_level: profile.autonomy_level,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Profil konnte nicht gespeichert werden."
        );
      }
      setNotice("Profil gespeichert.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Profil konnte nicht gespeichert werden."
      );
    } finally {
      setProfileBusy(false);
    }
  }

  function buildConfig(): Record<string, unknown> | null {
    const config: Record<string, unknown> = {};
    if (ruleType === "privacy") {
      if (!requireEu) return null;
      config.requireEuOrZeroRetention = true;
    } else if (ruleType === "cost") {
      const step = Number(maxCostStep);
      const mission = Number(maxCostMission);
      if (maxCostStep.trim().length > 0 && Number.isFinite(step) && step >= 0) {
        config.maxCostEurPerStep = step;
      }
      if (
        maxCostMission.trim().length > 0 &&
        Number.isFinite(mission) &&
        mission >= 0
      ) {
        config.maxCostEurPerMission = mission;
      }
      if (Object.keys(config).length === 0) return null;
    } else if (ruleType === "approval") {
      if (approvalActions.length === 0) return null;
      config.requireApprovalForActions = approvalActions;
    } else if (ruleType === "source") {
      config.allowExternalWebSearch = allowWebSearch;
      config.requireSources = requireSources;
    }
    return config;
  }

  async function handleCreatePolicy(event: React.FormEvent) {
    event.preventDefault();
    setPolicyBusy("create");
    setError(null);
    setNotice(null);
    try {
      const config = buildConfig();
      if (!config) {
        throw new Error("Bitte konfiguriere mindestens eine Bedingung.");
      }
      const res = await fetch("/api/policies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rule_type: ruleType,
          name: policyName.trim(),
          config_json: config,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Regel konnte nicht erstellt werden."
        );
      }
      setPolicyName("");
      setApprovalActions([]);
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Regel konnte nicht erstellt werden."
      );
    } finally {
      setPolicyBusy(null);
    }
  }

  async function handleTogglePolicy(policy: PolicyRow) {
    setPolicyBusy(`toggle-${policy.id}`);
    setError(null);
    try {
      const res = await fetch(`/api/policies/${policy.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !policy.is_active }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Regel konnte nicht aktualisiert werden."
        );
      }
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Regel konnte nicht aktualisiert werden."
      );
    } finally {
      setPolicyBusy(null);
    }
  }

  async function handleDeletePolicy(policy: PolicyRow) {
    if (!window.confirm(`Regel "${policy.name}" wirklich löschen?`)) return;
    setPolicyBusy(`delete-${policy.id}`);
    setError(null);
    try {
      const res = await fetch(`/api/policies/${policy.id}`, {
        method: "DELETE",
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Regel konnte nicht gelöscht werden."
        );
      }
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Regel konnte nicht gelöscht werden."
      );
    } finally {
      setPolicyBusy(null);
    }
  }

  async function handleCreateOrganization(event: React.FormEvent) {
    event.preventDefault();
    setOrgBusy("create");
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: orgName.trim() }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Organisation konnte nicht erstellt werden."
        );
      }
      setOrgName("");
      setNotice("Organisation erstellt.");
      await loadAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Organisation konnte nicht erstellt werden."
      );
    } finally {
      setOrgBusy(null);
    }
  }

  function openProviderLink(title: string, url?: string | null) {
    if (!url) return;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password) return;
      setProviderLink({ title, url: parsed.toString() });
      setLinkCopied(false);
    } catch {
      setError("Der hinterlegte Anbieter-Link ist ungültig.");
    }
  }

  async function copyProviderLink() {
    if (!providerLink) return;
    try {
      await navigator.clipboard.writeText(providerLink.url);
      setLinkCopied(true);
    } catch {
      setError("Der Link konnte nicht automatisch kopiert werden.");
    }
  }

  async function handleConnectProvider(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedProvider || !providerApiKey || selectedModels.length === 0) {
      setError("Bitte Provider, API-Schlüssel und mindestens ein Modell auswählen.");
      return;
    }
    setProviderBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/providers/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider_key: selectedProvider,
          api_key: providerApiKey,
          models: selectedModels,
        }),
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error ?? "Provider konnte nicht verbunden werden.");
      setProviderApiKey("");
      setSelectedModels([]);
      setNotice(`${payload.display_name} wurde sicher verbunden.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Provider konnte nicht verbunden werden.");
    } finally {
      setProviderBusy(false);
    }
  }

  async function handleDisconnectProvider(providerKey: string) {
    if (!window.confirm("Provider-Verbindung und gespeicherten API-Schlüssel wirklich entfernen?")) return;
    setProviderBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/providers/${encodeURIComponent(providerKey)}`, { method: "DELETE" });
      const payload = await res.json().catch(() => null);
      if (!res.ok) throw new Error(payload?.error ?? "Provider konnte nicht getrennt werden.");
      setNotice("Provider-Verbindung und gespeicherter Schlüssel wurden entfernt.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Provider konnte nicht getrennt werden.");
    } finally {
      setProviderBusy(false);
    }
  }

  async function handleDeleteAccount(event: React.FormEvent) {
    event.preventDefault();
    if (deleteConfirm !== "DELETE") return;
    if (
      !window.confirm(
        "Konto und alle zugehörigen Daten wirklich unwiderruflich löschen?"
      )
    ) {
      return;
    }
    setAccountBusy("delete");
    setError(null);
    try {
      const res = await fetch("/api/account/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: deleteConfirm }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(
          typeof payload?.error === "string"
            ? payload.error
            : "Konto konnte nicht gelöscht werden."
        );
      }
      router.push("/");
      router.refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Konto konnte nicht gelöscht werden."
      );
      setAccountBusy(null);
    }
  }

  return (
    <main className="relative min-h-screen overflow-hidden bg-[#0B0820] px-6 pb-16 text-white">
      <div className="pointer-events-none absolute left-1/2 top-[-160px] h-[700px] w-[1000px] -translate-x-1/2 rounded-full bg-violet-600/50 blur-[140px]" />
      <div className="pointer-events-none absolute right-[-180px] top-1/3 h-[600px] w-[600px] rounded-full bg-fuchsia-600/25 blur-[140px]" />
      <div className="pointer-events-none absolute left-[-180px] top-2/3 h-[600px] w-[600px] rounded-full bg-indigo-600/30 blur-[140px]" />

      <AppHeader />

      <section className="relative z-10 mx-auto w-full max-w-6xl">
        <div className="mb-8">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.3em] text-violet-300/70">
            Kontrolle
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Deine{" "}
            <span className="bg-gradient-to-r from-violet-400 to-fuchsia-400 bg-clip-text text-transparent">
              Einstellungen
            </span>
          </h1>
          <p className="mt-2 text-sm text-white/60">
            Profil, Regeln für Datenschutz, Kosten und Freigaben sowie
            Provider-Status.
          </p>
        </div>

        {error ? (
          <div
            role="alert"
            className="mb-6 rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-300"
          >
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="mb-6 rounded-xl border border-amber-300/30 bg-amber-500/10 p-4 text-sm text-amber-200">
            {notice}
          </div>
        ) : null}

        {loading ? (
          <p className="text-sm text-white/50">Einstellungen werden geladen …</p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="mb-4 text-lg font-semibold">Profil</h2>
              {!profileAvailable ? (
                <p className="text-sm text-amber-200">
                  Profil ist verfügbar, sobald die vorbereitete Migration
                  angewendet wurde.
                </p>
              ) : (
                <form onSubmit={handleProfileSave} className="space-y-3">
                  {email ? (
                    <p className="text-xs text-white/40">
                      Angemeldet als {email}
                    </p>
                  ) : null}
                  <div>
                    <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                      Anzeigename
                    </label>
                    <input
                      value={profile.display_name ?? ""}
                      onChange={(e) =>
                        setProfile({ ...profile, display_name: e.target.value })
                      }
                      className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                      Unternehmen
                    </label>
                    <input
                      value={profile.company ?? ""}
                      onChange={(e) =>
                        setProfile({ ...profile, company: e.target.value })
                      }
                      className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                    />
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                        Sprache
                      </label>
                      <input
                        value={profile.locale}
                        onChange={(e) =>
                          setProfile({ ...profile, locale: e.target.value })
                        }
                        className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                        Zeitzone
                      </label>
                      <input
                        value={profile.timezone}
                        onChange={(e) =>
                          setProfile({ ...profile, timezone: e.target.value })
                        }
                        className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="autonomy-level"
                      className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70"
                    >
                      Autonomiestufe
                    </label>
                    <select
                      id="autonomy-level"
                      value={profile.autonomy_level}
                      onChange={(e) =>
                        setProfile({ ...profile, autonomy_level: e.target.value })
                      }
                      className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                    >
                      {AUTONOMY_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value} className="bg-[#0F0A26]">
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 text-xs text-white/50">
                      {AUTONOMY_OPTIONS.find(
                        (option) => option.value === profile.autonomy_level
                      )?.description ?? ""}
                    </p>
                  </div>
                  <button
                    type="submit"
                    disabled={profileBusy}
                    className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-40"
                  >
                    {profileBusy ? "Speichert…" : "Profil speichern"}
                  </button>
                </form>
              )}
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="mb-4 text-lg font-semibold">Provider & Kostenmodus</h2>
              {providers ? (
                <>
                  <div className="mb-4 space-y-1 text-sm text-white/70">
                    <p>
                      Kostenmodus:{" "}
                      <span className="font-semibold text-white">
                        {providers.cost_mode}
                      </span>
                    </p>
                    <p>
                      Paid-Fallback:{" "}
                      <span className="font-semibold text-white">
                        {providers.allow_paid_fallback ? "erlaubt" : "gesperrt"}
                      </span>
                    </p>
                    <p>
                      Verbundene Provider:{" "}
                      {providers.connected_provider_count}
                      {providers.has_connected_model
                        ? ""
                        : " (kein ausführbares Modell)"}
                    </p>
                  </div>
                  <div className="space-y-3">
                    {providers.providers.map((provider) => {
                      const providerSource = freeCatalog?.providers.find((item) => item.slug === provider.key);
                      return (
                      <details
                        key={provider.key}
                        className="rounded-xl border border-violet-300/10 bg-white/5 p-3"
                      >
                        <summary className="cursor-pointer list-none text-sm">
                          <span className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-medium">
                              {provider.display_name}
                            </span>
                            <span className="flex items-center gap-2 text-xs text-white/50">
                              {provider.model_count} Modelle ·{" "}
                              {provider.is_connected ? "Verbunden" : "Nicht verbunden"}
                              {provider.is_custom ? (
                                <button type="button" disabled={providerBusy} onClick={(event) => { event.preventDefault(); event.stopPropagation(); void handleDisconnectProvider(provider.key); }} className="rounded-lg border border-red-300/20 px-2 py-1 text-red-200 hover:bg-red-500/10 disabled:opacity-40">Trennen</button>
                              ) : null}
                            </span>
                          </span>
                        </summary>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {providerSource?.website_url ? <button type="button" onClick={() => openProviderLink(provider.display_name + " · Anbieterwebsite", providerSource.website_url)} className="rounded-lg border border-violet-300/20 px-2.5 py-1 text-xs text-violet-200 hover:bg-white/10">Anbieterwebsite öffnen</button> : null}
                          {providerSource?.key_help_url ? <button type="button" onClick={() => openProviderLink(provider.display_name + " · API-Key", providerSource.key_help_url)} className="rounded-lg border border-violet-300/20 px-2.5 py-1 text-xs text-violet-200 hover:bg-white/10">API-Key beziehen</button> : null}
                          {providerSource?.provider_page_url ? <button type="button" onClick={() => openProviderLink(provider.display_name + " · Anbieterprofil", providerSource.provider_page_url)} className="rounded-lg border border-white/10 px-2.5 py-1 text-xs text-white/60 hover:bg-white/10">Anbieterprofil</button> : null}
                        </div>
                        <ul className="mt-3 space-y-2 text-xs text-white/60">
                          {provider.models.map((model) => (
                            <li key={model.slug} className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2">
                              <span>{model.display_name || model.slug}</span>
                              <span className="text-white/40">{model.is_available ? "verfügbar" : "nicht verfügbar"} · {model.cost_input_per_1m_eur} / {model.cost_output_per_1m_eur} € pro 1M · {model.privacy_tier}</span>
                              <button type="button" onClick={() => openProviderLink(model.display_name + " · Modellinformationen", findProviderModelUrl(providerSource?.models, model.slug) ?? providerSource?.provider_page_url ?? providerSource?.website_url ?? providerSource?.key_help_url)} className="rounded-lg border border-violet-300/20 px-2 py-1 text-xs text-violet-200 hover:bg-white/10">Modellinfos / API-Link</button>
                            </li>
                          ))}
                        </ul>
                      </details>
                      );
                    })}
                  </div>
                  <div className="mt-5 border-t border-violet-300/15 pt-5">
                    <h3 className="mb-2 text-sm font-semibold">Kostenfreien Provider verbinden</h3>
                    <p className="mb-3 text-xs text-white/50">Aus dem verifizierten Free-LLM-Katalog. Dein Schlüssel wird verschlüsselt in Supabase Vault gespeichert und nie im Browser dauerhaft abgelegt.</p>
                    <form onSubmit={handleConnectProvider} className="space-y-3">
                      <label className="block text-xs text-white/70">
                        Provider
                        <select value={selectedProvider} onChange={(event) => { setSelectedProvider(event.target.value); setSelectedModels([]); }} className="mt-1 w-full rounded-xl border border-violet-300/20 bg-[#17102f] px-3 py-2 text-sm text-white">
                          <option value="">Provider auswählen</option>
                          {(freeCatalog?.providers ?? []).map((item) => <option key={item.slug} value={item.slug}>{item.name}</option>)}
                        </select>
                      </label>
                      {selectedProvider && freeCatalog?.providers.find((item) => item.slug === selectedProvider) ? (() => {
                        const item = freeCatalog.providers.find((provider) => provider.slug === selectedProvider)!;
                        return (
                          <>
                            <div className="flex flex-wrap gap-2 rounded-xl border border-violet-300/15 bg-white/[0.03] p-3">
                              {item.website_url ? <button type="button" onClick={() => openProviderLink(item.name + " · Anbieterwebsite", item.website_url)} className="rounded-lg border border-violet-300/20 px-2.5 py-1.5 text-xs text-violet-200 hover:bg-white/10">Website öffnen</button> : null}
                              {item.key_help_url ? <button type="button" onClick={() => openProviderLink(item.name + " · API-Key", item.key_help_url)} className="rounded-lg border border-violet-300/20 px-2.5 py-1.5 text-xs text-violet-200 hover:bg-white/10">API-Key holen</button> : null}
                              {item.provider_page_url ? <button type="button" onClick={() => openProviderLink(item.name + " · Anbieterprofil", item.provider_page_url)} className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-white/60 hover:bg-white/10">Anbieterprofil</button> : null}
                            </div>
                            <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl border border-violet-300/15 p-3">
                              {item.models.map((model) => (
                                <div key={model.id} className="flex flex-wrap items-center justify-between gap-2">
                                  <label className="flex min-w-0 flex-1 items-center gap-2 text-xs text-white/70">
                                    <input type="checkbox" checked={selectedModels.includes(model.id)} onChange={(event) => setSelectedModels((current) => event.target.checked ? [...current, model.id] : current.filter((id) => id !== model.id))} />
                                    <span>{model.name}</span>
                                  </label>
                                  <button type="button" onClick={() => openProviderLink(model.name + " · Modell/API-Link", model.url ?? item.provider_page_url ?? item.website_url ?? item.key_help_url)} className="rounded-lg border border-violet-300/20 px-2 py-1 text-[11px] text-violet-200 hover:bg-white/10">Modell-Link</button>
                                </div>
                              ))}
                            </div>
                          </>
                        );
                      })() : null}
                      <label className="block text-xs text-white/70">
                        API-Schlüssel
                        <input type="password" autoComplete="new-password" value={providerApiKey} onChange={(event) => setProviderApiKey(event.target.value)} placeholder="Provider-API-Key" className="mt-1 w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-violet-400" />
                      </label>
                      <button type="submit" disabled={providerBusy || !selectedProvider || !providerApiKey || selectedModels.length === 0} className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{providerBusy ? "Prüft Verbindung…" : "Provider sicher verbinden"}</button>
                      <p className="text-[11px] text-white/40">CTRLON prüft den Schlüssel am /models-Endpunkt. Nur bestätigte Modelle werden aktiviert. Im Kostenmodus free_only erfolgt kein kostenpflichtiger Fallback.</p>
                    </form>
                  </div>
                  <div className="mt-5 border-t border-violet-300/15 pt-5">
                    <h3 className="mb-2 text-sm font-semibold">Kostenfreien Provider verbinden</h3>
                    <p className="mb-3 text-xs text-white/50">Aus dem verifizierten Free-LLM-Katalog. Dein Schlüssel wird verschlüsselt in Supabase Vault gespeichert und nie im Browser dauerhaft abgelegt.</p>
                    <form onSubmit={handleConnectProvider} className="space-y-3">
                      <label className="block text-xs text-white/70">
                        Provider
                        <select value={selectedProvider} onChange={(event) => { setSelectedProvider(event.target.value); setSelectedModels([]); }} className="mt-1 w-full rounded-xl border border-violet-300/20 bg-[#17102f] px-3 py-2 text-sm text-white">
                          <option value="">Provider auswählen</option>
                          {(freeCatalog?.providers ?? []).map((item) => <option key={item.slug} value={item.slug}>{item.name}</option>)}
                        </select>
                      </label>
                      {selectedProvider && freeCatalog?.providers.find((item) => item.slug === selectedProvider) ? (
                        <div className="max-h-44 space-y-2 overflow-y-auto rounded-xl border border-violet-300/15 p-3">
                          {freeCatalog.providers.find((item) => item.slug === selectedProvider)!.models.map((model) => (
                            <label key={model.id} className="flex items-center gap-2 text-xs text-white/70">
                              <input type="checkbox" checked={selectedModels.includes(model.id)} onChange={(event) => setSelectedModels((current) => event.target.checked ? [...current, model.id] : current.filter((id) => id !== model.id))} />
                              <span>{model.name}</span>
                            </label>
                          ))}
                        </div>
                      ) : null}
                      <label className="block text-xs text-white/70">
                        API-Schlüssel
                        <input type="password" autoComplete="new-password" value={providerApiKey} onChange={(event) => setProviderApiKey(event.target.value)} placeholder="Provider-API-Key" className="mt-1 w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-violet-400" />
                      </label>
                      <button type="submit" disabled={providerBusy || !selectedProvider || !providerApiKey || selectedModels.length === 0} className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">{providerBusy ? "Prüft Verbindung…" : "Provider sicher verbinden"}</button>
                      <p className="text-[11px] text-white/40">CTRLON prüft den Schlüssel am /models-Endpunkt. Nur bestätigte Modelle werden aktiviert. Im Kostenmodus free_only erfolgt kein kostenpflichtiger Fallback.</p>
                    </form>
                  </div>
                </>
              ) : (
                <p className="text-sm text-white/50">
                  Provider-Status nicht verfügbar.
                </p>
              )}
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6 lg:col-span-2">
              <h2 className="mb-4 text-lg font-semibold">Regeln & Freigaben</h2>

              <form
                onSubmit={handleCreatePolicy}
                className="mb-6 rounded-xl border border-violet-300/15 bg-white/5 p-4"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                      Regeltyp
                    </label>
                    <select
                      value={ruleType}
                      onChange={(e) => setRuleType(e.target.value)}
                      className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                    >
                      {Object.entries(RULE_TYPE_LABELS).map(([value, label]) => (
                        <option key={value} value={value} className="bg-[#0F0A26]">
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs uppercase tracking-wider text-violet-300/70">
                      Name
                    </label>
                    <input
                      value={policyName}
                      onChange={(e) => setPolicyName(e.target.value)}
                      placeholder="z. B. Datenschutz streng"
                      className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                    />
                  </div>
                </div>

                <div className="mt-3 space-y-2 text-sm">
                  {ruleType === "privacy" ? (
                    <label className="flex items-center gap-2 text-white/70">
                      <input
                        type="checkbox"
                        checked={requireEu}
                        onChange={(e) => setRequireEu(e.target.checked)}
                        className="h-4 w-4 accent-violet-500"
                      />
                      Externe Modelle nur mit EU-/Zero-Retention-Eignung (sonst
                      Einzelfreigabe)
                    </label>
                  ) : null}

                  {ruleType === "cost" ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs text-white/50">
                          Max. Kosten pro Schritt (€)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={maxCostStep}
                          onChange={(e) => setMaxCostStep(e.target.value)}
                          className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-xs text-white/50">
                          Max. Kosten pro Mission (€)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={maxCostMission}
                          onChange={(e) => setMaxCostMission(e.target.value)}
                          className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                        />
                      </div>
                    </div>
                  ) : null}

                  {ruleType === "approval" ? (
                    <div className="flex flex-wrap gap-2">
                      {ACTION_TYPES.map((action) => {
                        const checked = approvalActions.includes(action);
                        return (
                          <label
                            key={action}
                            className="flex items-center gap-1.5 rounded-lg border border-violet-300/15 bg-white/5 px-2 py-1 text-xs text-white/70"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setApprovalActions((current) =>
                                  e.target.checked
                                    ? [...current, action]
                                    : current.filter((item) => item !== action)
                                )
                              }
                              className="h-3.5 w-3.5 accent-violet-500"
                            />
                            {ACTION_LABELS[action]}
                          </label>
                        );
                      })}
                    </div>
                  ) : null}

                  {ruleType === "source" ? (
                    <div className="space-y-2">
                      <label className="flex items-center gap-2 text-white/70">
                        <input
                          type="checkbox"
                          checked={allowWebSearch}
                          onChange={(e) => setAllowWebSearch(e.target.checked)}
                          className="h-4 w-4 accent-violet-500"
                        />
                        Externe Websuche erlauben
                      </label>
                      <label className="flex items-center gap-2 text-white/70">
                        <input
                          type="checkbox"
                          checked={requireSources}
                          onChange={(e) => setRequireSources(e.target.checked)}
                          className="h-4 w-4 accent-violet-500"
                        />
                        Quellenangaben für Ergebnisse verlangen
                      </label>
                    </div>
                  ) : null}
                </div>

                <button
                  type="submit"
                  disabled={policyBusy !== null || !policyName.trim()}
                  className="mt-4 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-40"
                >
                  {policyBusy === "create" ? "Wird erstellt…" : "Regel anlegen"}
                </button>
              </form>

              {policies.length === 0 ? (
                <p className="text-sm text-white/50">
                  Noch keine Regeln definiert. Ohne Regeln gelten die
                  Standard-Sicherheitsvorgaben von CTRLON.
                </p>
              ) : (
                <ul className="space-y-3">
                  {policies.map((policy) => (
                    <li
                      key={policy.id}
                      className="rounded-xl border border-violet-300/15 bg-white/5 p-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="font-medium">{policy.name}</p>
                          <p className="mt-1 text-xs text-white/40">
                            {RULE_TYPE_LABELS[policy.rule_type] ??
                              policy.rule_type}{" "}
                            · {policy.is_active ? "Aktiv" : "Inaktiv"}
                          </p>
                          <p className="mt-1 text-xs text-white/50">
                            {summarizeConfig(policy.config_json)}
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleTogglePolicy(policy)}
                            disabled={policyBusy !== null}
                            className="rounded-lg border border-violet-300/20 bg-white/5 px-3 py-1 text-xs text-violet-200 disabled:opacity-40"
                          >
                            {policy.is_active ? "Deaktivieren" : "Aktivieren"}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeletePolicy(policy)}
                            disabled={policyBusy !== null}
                            className="rounded-lg border border-rose-300/30 bg-rose-500/10 px-3 py-1 text-xs text-rose-200 disabled:opacity-40"
                          >
                            Löschen
                          </button>
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-violet-300/20 bg-[#0F0A26]/95 p-6">
              <h2 className="mb-4 text-lg font-semibold">Organisationen & Teams</h2>
              <form onSubmit={handleCreateOrganization} className="mb-4 flex flex-col gap-2 sm:flex-row">
                <input
                  value={orgName}
                  onChange={(e) => setOrgName(e.target.value)}
                  placeholder="Name der Organisation"
                  aria-label="Name der Organisation"
                  minLength={2}
                  maxLength={160}
                  required
                  className="flex-1 rounded-xl border border-violet-300/20 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400"
                />
                <button
                  type="submit"
                  disabled={orgBusy !== null || orgName.trim().length < 2}
                  className="rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-40"
                >
                  {orgBusy === "create" ? "Wird erstellt…" : "Organisation anlegen"}
                </button>
              </form>
              {organizations.length === 0 ? (
                <p className="text-sm text-white/50">
                  Noch keine Organisation angelegt.
                </p>
              ) : (
                <ul className="space-y-2">
                  {organizations.map((org) => (
                    <li
                      key={org.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-violet-300/10 bg-white/5 p-3 text-sm"
                    >
                      <span className="font-medium">{org.name}</span>
                      <span className="text-xs text-white/50">
                        {org.members.length} Mitglied(er) ·{" "}
                        {org.owner_id ? "Eigentümer vorhanden" : "—"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-rose-300/25 bg-[#0F0A26]/95 p-6">
              <h2 className="mb-4 text-lg font-semibold">Konto & Daten</h2>
              <p className="mb-3 text-sm text-white/60">
                Du kannst deine gespeicherten Daten als JSON exportieren.
              </p>
              <a
                href="/api/account/export"
                className="inline-block rounded-xl border border-violet-300/20 bg-white/5 px-4 py-2 text-sm text-violet-200 transition hover:bg-white/10"
              >
                Daten exportieren (.json)
              </a>
              <div className="mt-6 border-t border-rose-300/20 pt-4">
                <h3 className="mb-2 text-sm font-semibold text-rose-200">
                  Konto löschen
                </h3>
                <p className="mb-3 text-xs text-white/50">
                  Diese Aktion löscht das Konto und alle zugehörigen Daten
                  unwiderruflich. Gib zur Bestätigung DELETE ein.
                </p>
                <form onSubmit={handleDeleteAccount} className="flex flex-col gap-2 sm:flex-row">
                  <input
                    value={deleteConfirm}
                    onChange={(e) => setDeleteConfirm(e.target.value)}
                    placeholder="DELETE"
                    aria-label="Bestätigung der Kontolöschung"
                    className="flex-1 rounded-xl border border-rose-300/25 bg-white/5 px-3 py-2 text-sm outline-none focus:border-rose-400"
                  />
                  <button
                    type="submit"
                    disabled={accountBusy !== null || deleteConfirm !== "DELETE"}
                    className="rounded-xl border border-rose-300/30 bg-rose-500/15 px-4 py-2 text-sm font-semibold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-40"
                  >
                    {accountBusy === "delete" ? "Wird gelöscht…" : "Konto unwiderruflich löschen"}
                  </button>
                </form>
              </div>
            </section>
          </div>
        )}
      </section>
      {providerLink ? (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={providerLink.title}>
          <div className="flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-violet-300/30 bg-[#100b27] shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 p-3 sm:p-4">
              <div className="min-w-0"><h2 className="truncate text-sm font-semibold text-white">{providerLink.title}</h2><p className="mt-1 truncate text-xs text-white/45">{providerLink.url}</p></div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void copyProviderLink()} className="rounded-lg border border-violet-300/25 px-3 py-2 text-xs text-violet-200 hover:bg-white/10">{linkCopied ? "Link kopiert" : "Link kopieren"}</button>
                <a href={providerLink.url} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-white/15 px-3 py-2 text-xs text-white/70 hover:bg-white/10">Extern öffnen</a>
                <button type="button" onClick={() => setProviderLink(null)} className="rounded-lg bg-white/10 px-3 py-2 text-xs text-white hover:bg-white/20">Schließen</button>
              </div>
            </div>
            <iframe src={providerLink.url} title={providerLink.title} className="min-h-0 flex-1 bg-white" referrerPolicy="no-referrer" sandbox="allow-forms allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" />
            <p className="border-t border-white/10 px-4 py-2 text-[11px] text-white/45">Falls der Anbieter das Einbetten blockiert, nutze „Extern öffnen“ oder „Link kopieren“.</p>
          </div>
        </div>
      ) : null}
    </main>
  );
}
