import type { SiteConfig, SiteBlock } from "./schema";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] ?? char);
}

function safeHref(value: string): string {
  if ((value.startsWith("/") && !value.startsWith("//")) || value.startsWith("#")) return escapeHtml(value);
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "mailto:" ? escapeHtml(value) : "#";
  } catch {
    return "#";
  }
}

function renderBlock(block: SiteBlock): string {
  switch (block.type) {
    case "navbar":
      return `<header class="nav"><a class="brand" href="#">${escapeHtml(block.props.brand)}</a><nav>${block.props.links.map((link) => `<a href="${safeHref(link.href)}">${escapeHtml(link.label)}</a>`).join("")}</nav><a class="button button-small" href="#kontakt">${escapeHtml(block.props.cta)}</a></header>`;
    case "hero":
      return `<section class="hero"><div class="hero-copy">${block.props.eyebrow ? `<p class="eyebrow">${escapeHtml(block.props.eyebrow)}</p>` : ""}<h1>${escapeHtml(block.props.headline)}</h1><p class="lead">${escapeHtml(block.props.subheadline)}</p><div class="actions"><a class="button" href="#kontakt">${escapeHtml(block.props.primaryCta)}</a>${block.props.secondaryCta ? `<a class="button button-ghost" href="#leistungen">${escapeHtml(block.props.secondaryCta)}</a>` : ""}</div></div><div class="hero-visual" aria-hidden="true"><div class="orb orb-one"></div><div class="orb orb-two"></div><div class="visual-card"><span class="visual-label">IDEA → OUTCOME</span><strong>Built around<br/>your next move.</strong><div class="visual-line"></div><div class="visual-dots"><i></i><i></i><i></i></div></div></div></section>`;
    case "features":
      return `<section class="section" id="leistungen"><div class="section-heading"><span class="eyebrow">WAS WIR TUN</span><h2>${escapeHtml(block.props.title)}</h2>${block.props.subtitle ? `<p>${escapeHtml(block.props.subtitle)}</p>` : ""}</div><div class="feature-grid">${block.props.items.map((entry, index) => `<article class="feature"><span class="feature-number">0${index + 1}</span><h3>${escapeHtml(entry.title)}</h3><p>${escapeHtml(entry.description)}</p></article>`).join("")}</div></section>`;
    case "stats":
      return `<section class="stats">${block.props.items.map((entry) => `<div><strong>${escapeHtml(entry.value)}</strong><span>${escapeHtml(entry.label)}</span></div>`).join("")}</section>`;
    case "testimonials":
      return `<section class="section"><div class="section-heading"><span class="eyebrow">VERTRAUEN</span><h2>${escapeHtml(block.props.title)}</h2></div><div class="quote-grid">${block.props.items.map((entry) => `<blockquote><p>“${escapeHtml(entry.quote)}”</p><footer><strong>${escapeHtml(entry.name)}</strong>${entry.role ? `<span>${escapeHtml(entry.role)}</span>` : ""}</footer></blockquote>`).join("")}</div></section>`;
    case "faq":
      return `<section class="section faq"><div class="section-heading"><span class="eyebrow">GUT ZU WISSEN</span><h2>${escapeHtml(block.props.title)}</h2></div><div>${block.props.items.map((entry) => `<details><summary>${escapeHtml(entry.question)}</summary><p>${escapeHtml(entry.answer)}</p></details>`).join("")}</div></section>`;
    case "cta":
      const contactHref = block.props.email ? safeHref(`mailto:${block.props.email}`) : "#footer";
      return `<section class="cta" id="kontakt"><div><h2>${escapeHtml(block.props.headline)}</h2>${block.props.subheadline ? `<p>${escapeHtml(block.props.subheadline)}</p>` : ""}</div><a class="button button-light" href="${contactHref}">${escapeHtml(block.props.buttonText)}</a></section>`;
    case "footer":
      return `<footer class="footer" id="footer"><div><strong>${escapeHtml(block.props.brand)}</strong><p>${escapeHtml(block.props.text)}</p></div><nav>${block.props.links.map((link) => `<a href="${safeHref(link.href)}">${escapeHtml(link.label)}</a>`).join("")}</nav><span class="copyright">© ${new Date().getFullYear()} ${escapeHtml(block.props.brand)}</span></footer>`;
    default:
      return "";
  }
}

export function renderSiteHtml(site: SiteConfig): string {
  const { theme } = site;
  const blocks = site.blocks.map(renderBlock).join("\n");
  const title = escapeHtml(site.name);
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><meta name="description" content="${title}"/><title>${title}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"/><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/><link href="https://fonts.googleapis.com/css2?family=${encodeURIComponent(theme.font).replace(/%20/g, "+")}:wght@400;500;600;700;800&display=swap" rel="stylesheet"/>
<style>
:root{--bg:${theme.background};--surface:${theme.surface};--text:${theme.text};--muted:${theme.muted};--accent:${theme.accent};--font:'${theme.font}',sans-serif}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font);line-height:1.55}a{color:inherit;text-decoration:none}.nav{height:84px;max-width:1180px;margin:auto;padding:0 28px;display:flex;align-items:center;justify-content:space-between;gap:24px}.brand{font-size:20px;font-weight:800;letter-spacing:-.04em}.nav nav,.footer nav{display:flex;gap:26px;flex-wrap:wrap}.nav nav a,.footer nav a{color:var(--muted);font-size:13px}.button{display:inline-flex;align-items:center;justify-content:center;padding:14px 21px;border-radius:999px;background:var(--accent);color:#fff;font-size:13px;font-weight:700;box-shadow:0 10px 35px color-mix(in srgb,var(--accent),transparent 72%)}.button-small{padding:10px 16px}.button-ghost{background:transparent;border:1px solid color-mix(in srgb,var(--text),transparent 72%);box-shadow:none}.hero{max-width:1180px;margin:auto;padding:105px 28px 118px;min-height:580px;display:grid;grid-template-columns:1.12fr .88fr;align-items:center;gap:50px}.hero h1{max-width:760px;margin:18px 0;font-size:clamp(44px,6.6vw,82px);line-height:.98;letter-spacing:-.065em}.lead{max-width:640px;color:var(--muted);font-size:18px;line-height:1.7}.eyebrow{color:var(--accent);font-size:11px;letter-spacing:.18em;font-weight:800;text-transform:uppercase}.actions{display:flex;gap:12px;flex-wrap:wrap;margin-top:30px}.hero-visual{position:relative;min-height:390px;display:grid;place-items:center;overflow:hidden;border-radius:34px;background:radial-gradient(circle at 50% 40%,color-mix(in srgb,var(--accent),transparent 76%),transparent 68%),linear-gradient(145deg,var(--surface),color-mix(in srgb,var(--surface),var(--bg) 42%));border:1px solid color-mix(in srgb,var(--text),transparent 90%)}.orb{position:absolute;border-radius:50%;filter:blur(1px)}.orb-one{width:260px;height:260px;border:1px solid color-mix(in srgb,var(--accent),transparent 40%);box-shadow:0 0 70px color-mix(in srgb,var(--accent),transparent 77%)}.orb-two{width:190px;height:190px;background:radial-gradient(circle at 30% 25%,color-mix(in srgb,var(--accent),white 16%),transparent 65%);opacity:.28}.visual-card{position:relative;width:min(78%,340px);padding:30px;border:1px solid color-mix(in srgb,var(--text),transparent 82%);border-radius:22px;background:color-mix(in srgb,var(--surface),transparent 8%);box-shadow:0 24px 80px #0005;backdrop-filter:blur(20px)}.visual-label{font-size:9px;letter-spacing:.16em;color:var(--accent);font-weight:800}.visual-card strong{display:block;font-size:28px;line-height:1.1;letter-spacing:-.04em;margin:28px 0}.visual-line{height:1px;background:color-mix(in srgb,var(--text),transparent 80%)}.visual-dots{display:flex;gap:6px;margin-top:18px}.visual-dots i{width:6px;height:6px;border-radius:50%;background:var(--accent);opacity:.7}.section{max-width:1180px;margin:auto;padding:80px 28px}.section-heading{max-width:700px;margin-bottom:36px}.section-heading h2{margin:12px 0;font-size:clamp(30px,4vw,48px);letter-spacing:-.05em;line-height:1.05}.section-heading p,.feature p{color:var(--muted)}.feature-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px}.feature{padding:28px;border:1px solid color-mix(in srgb,var(--text),transparent 90%);border-radius:22px;background:var(--surface)}.feature-number{font-size:10px;color:var(--accent);letter-spacing:.16em}.feature h3{margin:38px 0 8px;font-size:20px;letter-spacing:-.03em}.feature p{font-size:14px;line-height:1.7}.stats{max-width:1124px;margin:20px auto;padding:40px 28px;display:grid;grid-template-columns:repeat(4,1fr);gap:20px;border-top:1px solid color-mix(in srgb,var(--text),transparent 90%);border-bottom:1px solid color-mix(in srgb,var(--text),transparent 90%)}.stats div{display:flex;flex-direction:column;gap:5px}.stats strong{font-size:32px;letter-spacing:-.05em}.stats span,.quote-grid footer span{font-size:12px;color:var(--muted)}.quote-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.quote-grid blockquote{margin:0;padding:26px;border-radius:22px;background:var(--surface);border:1px solid color-mix(in srgb,var(--text),transparent 90%)}.quote-grid blockquote>p{font-size:15px;line-height:1.7}.quote-grid footer{display:flex;flex-direction:column;gap:2px;margin-top:22px;font-size:12px}.faq{display:grid;grid-template-columns:.75fr 1.25fr;gap:40px}.faq .section-heading{margin:0}.faq details{padding:18px 0;border-bottom:1px solid color-mix(in srgb,var(--text),transparent 88%)}.faq summary{cursor:pointer;font-size:15px;font-weight:600}.faq details p{color:var(--muted);font-size:14px}.cta{max-width:1124px;margin:70px auto;padding:48px;border-radius:28px;background:var(--accent);display:flex;align-items:center;justify-content:space-between;gap:24px;color:#fff}.cta h2{margin:0;font-size:clamp(26px,4vw,40px);letter-spacing:-.05em}.cta p{margin:8px 0 0;color:#fffd}.button-light{background:#fff;color:#161616;box-shadow:none;white-space:nowrap}.footer{max-width:1124px;margin:auto;padding:55px 28px 30px;display:grid;grid-template-columns:1fr auto;gap:30px}.footer strong{font-size:20px}.footer p{max-width:440px;color:var(--muted);font-size:13px}.footer .copyright{grid-column:1/-1;color:var(--muted);font-size:11px;border-top:1px solid color-mix(in srgb,var(--text),transparent 90%);padding-top:22px}
@media(max-width:760px){.nav{height:auto;min-height:72px;padding:18px 20px}.nav nav{display:none}.hero{padding:65px 22px 75px;grid-template-columns:1fr;gap:35px}.hero-visual{min-height:290px}.section{padding:58px 22px}.feature-grid,.quote-grid{grid-template-columns:1fr}.stats{grid-template-columns:repeat(2,1fr);margin:0 22px}.faq{grid-template-columns:1fr;gap:8px}.cta{margin:35px 20px;padding:30px;align-items:flex-start;flex-direction:column}.footer{grid-template-columns:1fr;padding:40px 22px 25px}.footer .copyright{grid-column:auto}}
</style></head><body>${blocks}</body></html>`;
}
