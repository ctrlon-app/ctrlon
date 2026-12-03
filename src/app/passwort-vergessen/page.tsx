import ForgotPasswordForm from "@/components/ForgotPasswordForm";

export const metadata = {
  title: "Passwort vergessen | CTRLON",
};

export default function ForgotPasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0B0820] px-5 py-12">
      <ForgotPasswordForm />
    </main>
  );
}
