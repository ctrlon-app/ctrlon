import ResetPasswordForm from "@/components/ResetPasswordForm";

export const metadata = {
  title: "Neues Passwort | CTRLON",
};

export default function ResetPasswordPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#0B0820] px-5 py-12">
      <ResetPasswordForm />
    </main>
  );
}
