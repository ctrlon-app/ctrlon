import { Suspense } from "react";
import AuthForm from "@/components/AuthForm";

export const metadata = {
  title: "Registrieren | CTRLON",
  description: "CTRLON-Konto erstellen.",
};

export default function RegisterPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0B0820] px-5 py-12 text-white">
      <Suspense fallback={<p className="text-violet-100/70">Lade Registrierung …</p>}>
        <AuthForm initialMode="register" />
      </Suspense>
    </main>
  );
}
