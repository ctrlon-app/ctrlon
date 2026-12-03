import Image from "next/image";

export default function WorkspaceLogo() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed right-8 top-8 z-20 hidden w-[clamp(150px,13vw,205px)] xl:block"
    >
      <div className="relative aspect-[1.29/1] w-full overflow-hidden">
        <Image
          src="/logo.png"
          alt=""
          width={1125}
          height={978}
          priority
          className="absolute left-0 top-0 h-auto w-full max-w-none object-contain object-top opacity-100 drop-shadow-[0_0_26px_rgba(139,92,246,0.82)]"
        />
      </div>
    </div>
  );
}
