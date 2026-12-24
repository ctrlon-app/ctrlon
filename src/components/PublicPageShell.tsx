import type { ReactNode } from "react";
import BrandLogo from "@/components/BrandLogo";
import SiteFooter from "@/components/SiteFooter";
import SiteNav from "@/components/SiteNav";

export default function PublicPageShell({ children }: { children: ReactNode }) {
  return (
    <div className="relative min-h-screen overflow-hidden bg-[#0B0820] text-white">
      <div className="pointer-events-none absolute left-1/2 top-0 h-[600px] w-[900px] -translate-x-1/2 rounded-full bg-violet-600/30 blur-[140px]" />
      <div className="pointer-events-none absolute right-[-200px] bottom-[-100px] h-[500px] w-[500px] rounded-full bg-fuchsia-600/15 blur-[140px]" />
      <div className="pointer-events-none absolute left-[-200px] bottom-[100px] h-[500px] w-[500px] rounded-full bg-indigo-600/20 blur-[140px]" />

      <BrandLogo />

      <div className="relative z-10 mx-auto flex max-w-5xl justify-end px-6 pl-44 pt-6 sm:pl-72">
        <SiteNav />
      </div>

      <main className="relative z-10 mx-auto max-w-3xl px-6 pb-20 pt-4">
        {children}
      </main>

      <SiteFooter />
    </div>
  );
}
