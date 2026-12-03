import Image from "next/image";

export default function WorkspaceLogo() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed right-8 top-[24vh] z-[1] hidden w-[clamp(190px,19vw,300px)] xl:block"
    >
      <Image
        src="/logo.png"
        alt=""
        width={420}
        height={300}
        priority
        className="h-auto w-full object-contain opacity-90 drop-shadow-[0_0_30px_rgba(139,92,246,0.72)]"
      />
    </div>
  );
}
