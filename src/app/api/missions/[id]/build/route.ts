import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AIProviderError, createOpenRouterCompletion, getVerifiedFreeChatModel } from "@/lib/ai/openrouter";
import { siteConfigSchema } from "@/lib/sites/schema";
import { renderSiteHtml } from "@/lib/sites/render-html";

export const maxDuration = 60;

function parseJson(content: string): unknown {
  const clean = content.trim().replace(/^`{3}(?:json)?s*/i, "").replace(/s*`{3}$/i, "");
  const first = clean.indexOf("{");
  const last = clean.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("Die KI hat kein gültiges Website-Modell geliefert.");
  return JSON.parse(clean.slice(first, last + 1));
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
    const model = await getVerifiedFreeChatModel();
    const completion = await createOpenRouterCompletion({
      model: model.id,
      maxTokens: 6500,
      reasoningEffort: "low",
      messages: [
        {
          role: "system",
          content: [
            "Du bist CTRLON Studio, ein erfahrener Digitaldesigner und Web-Konzeptioner.",
            "Erzeuge eine hochwertige, eigenständige Website als JSON-Dokument. Liefere konkreten, glaubwürdigen deutschen Inhalt passend zur Beschreibung.",
            "Antworte ausschließlich mit JSON. Keine Markdown-Codeblöcke, keine Einleitung.",
            "Das JSON muss exakt dem Schema entsprechen:",
            '{"name":"string","theme":{"background":"#RRGGBB","surface":"#RRGGBB","text":"#RRGGBB","muted":"#RRGGBB","accent":"#RRGGBB","font":"Inter|DM Sans|Manrope|Space Grotesk|Plus Jakarta Sans|Sora"},"blocks":[...]}',
            "Erzeuge exakt 7 Blöcke in dieser Reihenfolge: navbar, hero, features, stats, testimonials, faq, cta, footer (acht Blöcke sind erlaubt).",
            "navbar.props: brand, links [{label,href}], cta. hero.props: eyebrow optional, headline, subheadline, primaryCta, secondaryCta optional.",
            "features.props: title, subtitle optional, items [{title,description,icon?}] (3-6 Items). stats.props: items [{value,label}] (2-4 Items).",
            "testimonials.props: title, items [{quote,name,role?}] (1-3 Items). faq.props: title, items [{question,answer}] (3-6 Items).",
            "cta.props: headline, subheadline optional, buttonText. footer.props: brand,text,links [{label,href}].",
            "Verwende keine erfundenen Kundenlogos, konkreten Auszeichnungen, überprüfbaren Marktanteile oder falschen Kundenbewertungen. Testimonials müssen als illustrative Beispieltexte formuliert sein, wenn keine echten Stimmen vorliegen.",
            "Vermeide Platzhaltertexte. Nutze eine klare visuelle Idee, präzise Headlines und ausreichend Weißraum. Wähle eine passende Palette und Schrift.",
            "Externe Links nur als https:// oder interne Anker wie #kontakt. Keine Skripte oder HTML-Tags im JSON.",
          ].join("\n"),
        },
        {
          role: "user",
          content: JSON.stringify({ projectName: mission.title, goal: mission.goal, output: "A polished, mobile-responsive website ready for preview and standalone HTML export." }),
        },
      ],
    });

    const parsed = siteConfigSchema.safeParse(parseJson(completion.content));
    if (!parsed.success) {
      return NextResponse.json({
        error: "Die Website-Struktur war unvollständig. Bitte ändere die Beschreibung oder starte einen neuen Entwurf.",
        code: "invalid_site_config",
        details: parsed.error.issues.slice(0, 5).map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      }, { status: 502 });
    }

    const html = renderSiteHtml(parsed.data);
    const result = {
      artifactType: "website",
      title: parsed.data.name,
      siteConfig: parsed.data,
      html,
      generatedAt: new Date().toISOString(),
      model: model.id,
      verification: {
        schemaValid: true,
        renderer: "ctrlon-static-renderer-v1",
        scriptsExecuted: false,
        checks: ["typed schema", "safe text escaping", "validated color tokens", "responsive layout"],
      },
    };

    const { data: saved, error: saveError } = await supabase.from("missions")
      .update({
        status: "completed",
        result,
        completed_at: new Date().toISOString(),
        input_context: { artifact_type: "website", generation_model: model.id },
      })
      .eq("id", mission.id).eq("user_id", user.id).eq("status", "draft")
      .select("id").maybeSingle();

    if (saveError || !saved) return NextResponse.json({ error: "Die Website wurde erzeugt, konnte aber nicht dauerhaft gespeichert werden." }, { status: 500 });

    await supabase.from("mission_events").insert({
      mission_id: mission.id,
      user_id: user.id,
      event_type: "mission.website_created",
      payload: { model: model.id, block_count: parsed.data.blocks.length, html_bytes: new TextEncoder().encode(html).length },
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
