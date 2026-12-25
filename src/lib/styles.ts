/**
 * CTRLON CI — unified design tokens & rule classes
 * 
 * Design guidelines: docs/CI.md, docs/produkt.md, docs/positionierung.md
 * Primary: violet-500 → fuchsia-500 gradient
 * Accent: violet-400 / fuchsia-400
 * Glow: rgba(139, 92, 246, 0.25–0.35) — soft purple glow
 * Liquid: subtle wave-based background animation via CSS custom properties
 */

// Glow intensities (shared across components)
export const glow = {
  soft: "0 0 60px rgba(139, 92, 246, 0.25)",   // Primary card/button glow
  medium: "0 0 80px rgba(139, 92, 246, 0.18)", // Form container glow
  strong: "0 0 30px rgba(139, 92, 246, 0.35)",  // Accent highlights
};

// Liquid animation keyframes
export const liquid = {
  // Subtle wave motion for backgrounds
  wave: `
    @keyframes liquid-wave {
      0%, 100% { transform: translateX(0) rotate(0deg); }
      50% { transform: translateX(4px) rotate(-2deg); }
    }
    animation: liquid-wave 6s ease-in-out infinite;
  `,
  // Gentle pulse for focused inputs
  pulse: `
    @keyframes liquid-pulse {
      0%, 100% { opacity: 1; filter: drop-shadow(0 0 0 rgba(139, 92, 246, 0.25)); }
      50% { opacity: 0.8; filter: drop-shadow(0 0 10px rgba(139, 92, 246, 0.4)); }
    }
    animation: liquid-pulse 4s ease-in-out infinite;
  `,
};

// Shared input base class — applies across all forms
export const inputBase = {
  base: "w-full rounded-xl border border-violet-300/15 bg-[#120d2e]/80 px-4 py-3 text-white outline-none transition",
  focus: "focus:border-violet-400 focus:ring-2 focus:ring-violet-500/30",
  placeholder: "placeholder:text-violet-200/40",
  label: "text-xs font-medium uppercase tracking-wider text-violet-300/70",
  // Liquid glow overlay when focused
  focused: "shadow-lg shadow-violet-500/30 [&:placeholder]:text-violet-200/40",
};

// Shared button base class
export const buttonBase = {
  base: "w-full rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-3 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-60",
  loading: "pointer-events-none cursor-wait",
};

// Container/section wrapper with unified glow + liquid background
export const sectionBase = {
  base: "rounded-2xl border border-violet-300/15 bg-white/[0.03] p-6 text-left shadow-[0_0_80px_rgba(139,92,246,0.18)] backdrop-blur sm:p-8",
  liquidAccent: "relative overflow-hidden bg-gradient-to-br from-violet-500/20 to-fuchsia-500/10",
};
