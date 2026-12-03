"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function SignOutButton() {
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  async function signOut() {
    setBusy(true);
    const supabase = createClient();
    await supabase.auth.signOut();
    router.replace("/anmelden");
    router.refresh();
  }

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={busy}
      className="rounded-xl border border-violet-300/20 px-4 py-2 text-sm text-violet-100 transition hover:bg-violet-500/10 disabled:opacity-60"
    >
      {busy ? "Abmelden …" : "Abmelden"}
    </button>
  );
}
