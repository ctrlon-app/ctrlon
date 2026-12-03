import Image from "next/image";

export default function WorkspaceLogo() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed right-6 top-[28vh] z-0 hidden w-[clamp(120px,15vw,210px)] opacity-[0.16] drop-shadow-[0_0_24px_rgba(139,92,246,0.65)] xl:block"
    >
      <Image
        src="/logo.png"
        alt=""
        width={420}
        height={300}
        priority
        className="h-auto w-full object-contain"
      />
    </div>
  );
}
