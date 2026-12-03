import Image from "next/image";

export default function WorkspaceLogo() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed right-4 top-4 z-20 w-[clamp(112px,12vw,180px)] sm:right-6 sm:top-6"
    >
      <Image
        src="/ctrlon-mark.png"
        alt=""
        width={140}
        height={109}
        priority
        className="h-auto w-full object-contain opacity-100 drop-shadow-[0_0_26px_rgba(139,92,246,0.82)]"
      />
    </div>
  );
}
