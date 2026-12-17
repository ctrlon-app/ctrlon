import { z } from "zod";

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const shortText = z.string().trim().min(1).max(240);
const item = z.object({
  title: shortText,
  description: z.string().trim().min(1).max(700),
  icon: z.string().trim().max(40).optional(),
});

export const siteBlockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("navbar"), props: z.object({ brand: shortText, links: z.array(z.object({ label: shortText, href: z.string().trim().max(160) })).max(6), cta: shortText }) }),
  z.object({ type: z.literal("hero"), props: z.object({ eyebrow: z.string().trim().max(120).optional(), headline: z.string().trim().min(8).max(220), subheadline: z.string().trim().min(20).max(700), primaryCta: shortText, secondaryCta: shortText.optional() }) }),
  z.object({ type: z.literal("features"), props: z.object({ title: shortText, subtitle: z.string().trim().max(500).optional(), items: z.array(item).min(3).max(6) }) }),
  z.object({ type: z.literal("stats"), props: z.object({ items: z.array(z.object({ value: shortText, label: shortText })).min(2).max(4) }) }),
  z.object({ type: z.literal("testimonials"), props: z.object({ title: shortText, items: z.array(z.object({ quote: z.string().trim().min(20).max(600), name: shortText, role: z.string().trim().max(160).optional() })).min(1).max(3) }) }),
  z.object({ type: z.literal("faq"), props: z.object({ title: shortText, items: z.array(z.object({ question: shortText, answer: z.string().trim().min(1).max(700) })).min(3).max(6) }) }),
  z.object({ type: z.literal("cta"), props: z.object({ headline: shortText, subheadline: z.string().trim().max(400).optional(), buttonText: shortText, email: z.string().trim().email().max(254).optional() }) }),
  z.object({ type: z.literal("footer"), props: z.object({ brand: shortText, text: z.string().trim().max(300), links: z.array(z.object({ label: shortText, href: z.string().trim().max(160) })).max(6) }) }),
]);

export const siteConfigSchema = z.object({
  name: shortText,
  theme: z.object({
    background: hexColor,
    surface: hexColor,
    text: hexColor,
    muted: hexColor,
    accent: hexColor,
    font: z.enum(["Inter", "DM Sans", "Manrope", "Space Grotesk", "Plus Jakarta Sans", "Sora"]),
  }),
  blocks: z.array(siteBlockSchema).min(6).max(8),
});
export type SiteBlock = z.infer<typeof siteBlockSchema>;
export type SiteConfig = z.infer<typeof siteConfigSchema>;
