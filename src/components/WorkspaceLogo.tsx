import Image from "next/image";

export default function WorkspaceLogo() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed right-8 top-8 z-20 hidden w-[clamp(150px,13vw,205px)] xl:block"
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
