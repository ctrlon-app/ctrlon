/** CTRLON CI: shared utility classes for the liquid/violet visual language. */
export const glow = {
  soft: "shadow-[0_12px_40px_rgba(0,0,0,0.22)]",
  medium: "shadow-[0_18px_55px_rgba(0,0,0,0.24)]",
  strong: "shadow-[0_0_42px_rgba(139,92,246,0.24)]",
};

export const liquid = {
  wave: "ctrlon-liquid-button motion-reduce:animate-none",
  pulse: "animate-[ctrlon-glow-breathe_5s_ease-in-out_infinite] motion-reduce:animate-none",
};

export const inputBase = {
  base: "ctrlon-input w-full rounded-xl border border-violet-300/20 bg-[#120d2e]/80 px-4 py-3 text-white outline-none transition",
  focus: "focus:border-violet-400 focus:ring-2 focus:ring-violet-500/30 focus:shadow-[0_0_22px_rgba(139,92,246,0.28)]",
  placeholder: "placeholder:text-violet-200/40",
  label: "mb-2 block text-xs font-medium uppercase tracking-wider text-violet-300/70",
  focused: "focus:shadow-[0_0_22px_rgba(139,92,246,0.28)]",
};

export const buttonBase = {
  base: "ctrlon-liquid-button w-full rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-4 py-3 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 hover:shadow-[0_0_28px_rgba(168,85,247,0.42)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#120d2e] disabled:cursor-wait disabled:opacity-60",
  loading: "pointer-events-none cursor-wait",
};

export const sectionBase = {
  base: "rounded-2xl border border-violet-300/15 bg-white/[0.03] p-6 text-left shadow-[0_0_80px_rgba(139,92,246,0.18)] backdrop-blur sm:p-8",
  liquidAccent: "ctrlon-liquid-panel relative overflow-hidden bg-gradient-to-br from-violet-500/20 to-fuchsia-500/10",
};
