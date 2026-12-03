export default function WorkspaceLogo() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute right-8 top-8 z-20 block w-[clamp(112px,14vw,180px)]"
    >
      <img
        src="/ctrlon-mark.png"
        alt="CTRLON"
        width={140}
        height={109}
        loading="eager"
        decoding="async"
        fetchPriority="high"
        className="block h-auto w-full object-contain opacity-100 [filter:drop-shadow(0_0_18px_rgba(139,92,246,0.72))_drop-shadow(0_0_38px_rgba(168,85,247,0.42))]"
      />
    </div>
  );
}
