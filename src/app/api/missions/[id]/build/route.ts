import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AIProviderError, createOpenRouterCompletion, getVerifiedFreeChatModel } from "@/lib/ai/openrouter";
import { siteConfigSchema, type SiteConfig } from "@/lib/sites/schema";
import { renderSiteHtml } from "@/lib/sites/render-html";

export const maxDuration = 40;

function parseJson(content: string): unknown {
  const clean = content.trim().replace(/^\x60{3}(?:json)?\s*/i, "").replace(/\s*\x60{3}$/i, "");
  const first = clean.indexOf("{");
  const last = clean.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("Die KI hat kein gültiges Website-Modell geliefert.");
  return JSON.parse(clean.slice(first, last + 1));
}

function buildFallbackSite(projectName: string, goal: string) {
  const name = projectName.trim().slice(0, 80) || "Dein neues Projekt";
  const rawBrief = goal.trim().replace(/\s+/g, " ").slice(0, 360);
  const brief = rawBrief.length >= 20 ? rawBrief : (rawBrief ? rawBrief + " – ein digitaler Auftritt, der das Vorhaben verständlich präsentiert." : "Eine klare digitale Lösung für die täglichen Aufgaben.");
  const theme = {
    background: "#0B1020",
    surface: "#141C30",
    text: "#F4F7FF",
    muted: "#A7B2C9",
    accent: "#8B7CFF",
    font: "DM Sans" as const,
  };
  return siteConfigSchema.parse({
    name,
    theme,
    blocks: [
      { type: "navbar", props: { brand: name, links: [{ label: "Leistungen", href: "#leistungen" }, { label: "Über uns", href: "#leistungen" }, { label: "Kontakt", href: "#kontakt" }], cta: "Gespräch vereinbaren" } },
      { type: "hero", props: { eyebrow: "Eine klare Idee. Ein starker Auftritt.", headline: name + " – weniger Komplexität, mehr Wirkung.", subheadline: brief, primaryCta: "Projekt besprechen", secondaryCta: "Leistungen entdecken" } },
      { type: "features", props: { title: "Was wir möglich machen", subtitle: "Ein fokussierter Überblick über den Nutzen und die nächsten Schritte.", items: [
        { title: "Klarer Fokus", description: "Wir richten den Auftritt konsequent am eigentlichen Ziel und an den Menschen aus, die ihn nutzen." },
        { title: "Durchdachte Umsetzung", description: "Inhalte, Struktur und Gestaltung greifen ineinander und führen Besucher verständlich zum nächsten Schritt." },
        { title: "Bereit zum Wachsen", description: "Die Grundlage bleibt flexibel und kann mit neuen Angeboten, Inhalten und Anforderungen erweitert werden." },
      ] } },
      { type: "stats", props: { items: [{ value: "01", label: "Ein klares Ziel" }, { value: "02", label: "Ein nachvollziehbarer Weg" }, { value: "03", label: "Ein messbares Ergebnis" }] } },
      { type: "testimonials", props: { title: "Was einen guten Auftritt ausmacht", items: [{ quote: "Ein überzeugender digitaler Auftritt erklärt auf den ersten Blick, wem er hilft und welchen nächsten Schritt Besucher gehen können.", name: "Leitgedanke", role: "Gestaltungsprinzip" }] } },
      { type: "faq", props: { title: "Häufige Fragen", items: [
        { question: "Was ist der erste Schritt?", answer: "Wir klären Zielgruppe, Angebot und das gewünschte Ergebnis. Daraus entsteht eine konkrete Seitenstruktur." },
        { question: "Kann die Website später erweitert werden?", answer: "Ja. Die Struktur ist modular aufgebaut und lässt sich um weitere Inhalte und Seiten ergänzen." },
        { question: "Ist die Seite bereits veröffentlicht?", answer: "Dies ist eine gespeicherte Vorschau. Domain, Inhalte und Veröffentlichung werden anschließend abgestimmt." },
      ] } },
      { type: "cta", props: { headline: "Lass uns aus der Idee einen konkreten Auftritt machen.", subheadline: "Der nächste Schritt beginnt mit einem kurzen Gespräch über dein Vorhaben.", buttonText: "Kontakt aufnehmen" } },
      { type: "footer", props: { brand: name, text: "Eine erste Website-Vorschau von CTRLON. Inhalte und Kontaktdaten vor Veröffentlichung ergänzen.", links: [{ label: "Leistungen", href: "#leistungen" }, { label: "Kontakt", href: "#kontakt" }] } },
    ],
  });
}

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: "Nicht angemeldet." }, { status: 401 });

  const { id } = await context.params;
  const { data: mission, error } = await supabase.from("missions")
    .select("id,title,goal,status,result")
    .eq("id", id).eq("user_id", user.id).maybeSingle();

  if (error || !mission) return NextResponse.json({ error: "Projekt nicht gefunden." }, { status: 404 });
  if (mission.result && typeof mission.result === "object" && (mission.result as { artifactType?: string }).artifactType === "website") {
    return NextResponse.json({ status: "completed", result: mission.result });
  }
  if (mission.status !== "draft") {
    return NextResponse.json({ error: "Nur ein neuer Entwurf kann als Website erstellt werden." }, { status: 409 });
  }

  try {
    let model: string | null = null;
    let generationMode: "model" | "template_fallback" = "model";
    let generationWarning: string | null = null;
    let siteConfig: SiteConfig;

    try {
      const selectedModel = await getVerifiedFreeChatModel();
      model = selectedModel.id;
      const completion = await createOpenRouterCompletion({
        model,
        maxTokens: 6500,
        reasoningEffort: "low",
        responseFormat: "json_object",
        messages: [
          {
            role: "system",
            content: [
              "Du bist CTRLON Studio, ein erfahrener Digitaldesigner und Web-Konzeptioner.",
              "Erzeuge eine hochwertige, eigenständige Website als JSON-Dokument. Liefere konkreten, glaubwürdigen deutschen Inhalt passend zur Beschreibung.",
              "Antworte ausschließlich mit JSON. Keine Markdown-Codeblöcke, keine Einleitung.",
              "Das JSON muss exakt dem Schema entsprechen:",
              '{"name":"string","theme":{"background":"#RRGGBB","surface":"#RRGGBB","text":"#RRGGBB","muted":"#RRGGBB","accent":"#RRGGBB","font":"Inter|DM Sans|Manrope|Space Grotesk|Plus Jakarta Sans|Sora"},"blocks":[...]}',
              "Erzeuge exakt 8 Blöcke in dieser Reihenfolge: navbar, hero, features, stats, testimonials, faq, cta, footer.",
              "navbar.props: brand, links [{label,href}], cta. hero.props: eyebrow optional, headline, subheadline, primaryCta, secondaryCta optional.",
              "features.props: title, subtitle optional, items [{title,description,icon?}] (3-6 Items). stats.props: items [{value,label}] (2-4 Items).",
              "testimonials.props: title, items [{quote,name,role?}] (1-3 Items). faq.props: title, items [{question,answer}] (3-6 Items).",
              "cta.props: headline, subheadline optional, buttonText, optional email. Set email only if the user explicitly provided a contact email. If no email was provided, omit it. footer.props: brand,text,links [{label,href}].",
              "Verwende keine erfundenen Kundenlogos, konkreten Auszeichnungen, überprüfbaren Marktanteile oder falschen Kundenbewertungen. Testimonials müssen als illustrative Beispieltexte formuliert sein, wenn keine echten Stimmen vorliegen.",
              "Vermeide Platzhaltertexte. Nutze eine klare visuelle Idee, präzise Headlines und ausreichend Weißraum. Wähle eine passende Palette und Schrift.",
              "Externe Links nur als https:// oder interne Anker wie #kontakt. Keine Skripte oder HTML-Tags im JSON.",
            ].join("\n"),
          },
          { role: "user", content: JSON.stringify({ projectName: mission.title, goal: mission.goal, output: "A polished, mobile-responsive website ready for preview and standalone HTML export." }) },
        ],
      });
      const parsed = siteConfigSchema.safeParse(parseJson(completion.content));
      if (!parsed.success) throw new AIProviderError("Die KI lieferte keine gültige Website-Struktur.", 502, "invalid_site_config");
      siteConfig = parsed.data;
    } catch (error) {
      generationMode = "template_fallback";
      generationWarning = error instanceof AIProviderError
        ? error.code
        : error instanceof Error && error.name === "AbortError"
          ? "provider_timeout"
          : "model_generation_unavailable";
      siteConfig = buildFallbackSite(mission.title, mission.goal);
    }

    const html = renderSiteHtml(siteConfig);
    const result = {
      artifactType: "website",
      title: siteConfig.name,
      siteConfig,
      html,
      generatedAt: new Date().toISOString(),
      model,
      generationMode,
      verification: {
        schemaValid: true,
        renderer: "ctrlon-static-renderer-v1",
        scriptsExecuted: false,
        checks: ["typed schema", "safe text escaping", "validated color tokens", "responsive layout"],
        notice: generationMode === "template_fallback" ? "Deterministische Vorlage: Inhalt vor Veröffentlichung vervollständigen und fachlich prüfen." : "KI-generierte Struktur: Inhalt vor Veröffentlichung prüfen.",
      },
      generationWarning,
    };

    const { data: saved, error: saveError } = await supabase.from("missions")
      .update({
        status: "completed",
        result,
        completed_at: new Date().toISOString(),
        input_context: { artifact_type: "website", generation_model: model, generation_mode: generationMode, generation_warning: generationWarning },
      })
      .eq("id", mission.id).eq("user_id", user.id).eq("status", "draft")
      .select("id").maybeSingle();

    if (saveError || !saved) return NextResponse.json({ error: "Die Website wurde erzeugt, konnte aber nicht dauerhaft gespeichert werden." }, { status: 500 });

    await supabase.from("mission_events").insert({
      mission_id: mission.id,
      user_id: user.id,
      event_type: "mission.website_created",
      payload: { model, generation_mode: generationMode, block_count: siteConfig.blocks.length, html_bytes: new TextEncoder().encode(html).length },
    });

    return NextResponse.json({ status: "completed", result });
  } catch (caught) {
    if (caught instanceof AIProviderError) return NextResponse.json({ error: caught.message, code: caught.code }, { status: caught.status });
    return NextResponse.json({
      error: caught instanceof Error ? caught.message : "Die Website konnte nicht erstellt werden.",
      code: "website_generation_failed",
    }, { status: 502 });
  }
}
