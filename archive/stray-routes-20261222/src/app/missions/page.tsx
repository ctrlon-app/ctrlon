export const revalidate = 0;

"use client";

import { useState, useCallback } from "react";
import { useRouter } from "next/navigation";

interface MissionFormValues {
  goal: string;
  taskType: string;
  costMode: string;
}

const INITIAL_VALUES: MissionFormValues = {
  goal: "",
  taskType: "general",
  costMode: "free_only",
};

export default function MissionsPage() {
  const [form, setForm] = useState<MissionFormValues>(INITIAL_VALUES);
  const [submitting, setSubmitting] = useState(false);
  const router = useRouter();

  const handleInputChange = useCallback((e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  }, []);

  const handleSelectChange = useCallback((e: React.ChangeEvent<HTMLSelectElement>) => {
    const { name, value } = e.target;
    setForm((prev) => ({ ...prev, [name]: value }));
  }, []);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);

    if (form.goal.trim().length < 3) {
      setSubmitting(false);
      return;
    }

    setSubmitting(false);
    
    // Call API to create mission
    try {
      const response = await fetch("/app/app/api/missions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          goal: form.goal.trim(),
          taskType: form.taskType,
          costMode: form.costMode,
        }),
      });
      
      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || "Fehler bei der Erstellung");
      }
      
      const data = await response.json();
      const missionId = data.mission?.id || Date.now().toString(36);
      router.push(`/app/missions/${missionId}`);
    } catch (err) {
      console.error("Mission creation error:", err);
      setSubmitting(false);
    }
  }, [form, router]);

  if (submitting) {
    return <p className="text-sm text-violet-300">Mission wird erstellt...</p>;
  }

  return (
    <section className="max-w-2xl mx-auto px-6 py-12">
      <h2 className="mb-6 text-2xl font-bold text-white">
        Neue Mission erstellen
      </h2>
      
      <form onSubmit={handleSubmit} className="space-y-4 bg-[#0F0A26]/95 rounded-2xl p-8">
        <div>
          <label className="block text-sm text-violet-300/70 uppercase tracking-wider mb-2">
            Ziel/Beschreibung
          </label>
          <textarea
            name="goal"
            value={form.goal}
            onChange={handleInputChange}
            placeholder="Beschreibe, was du erreichen möchtest..."
            rows={3}
            className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-4 py-3 text-white outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-500/30 placeholder:text-white/30"
            required
          ></textarea>
          <p className="mt-2 text-xs text-violet-300/60">Mindestens 3 Zeichen</p>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm text-violet-300/70 uppercase tracking-wider mb-2">
              Aufgabentyp
            </label>
            <select
              name="taskType"
              value={form.taskType}
              onChange={handleSelectChange}
              className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-4 py-3 text-white outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-500/30 placeholder:text-white/30"
            >
              <option value="general">Allgemein</option>
              <option value="research">Forschung</option>
              <option value="analysis">Analyse</option>
              <option value="development">Entwicklung</option>
            </select>
          </div>

          <div>
            <label className="block text-sm text-violet-300/70 uppercase tracking-wider mb-2">
              Kostenmodus
            </label>
            <select
              name="costMode"
              value={form.costMode}
              onChange={handleSelectChange}
              className="w-full rounded-xl border border-violet-300/20 bg-white/5 px-4 py-3 text-white outline-none focus:border-violet-400 focus:ring-2 focus:ring-violet-500/30 placeholder:text-white/30"
            >
              <option value="free_only">Nur kostenfrei (empfohlen)</option>
              <option value="byok_only">Bring Your Own Key</option>
              <option value="user_approved_paid">Erst nach ausdrücklicher Freigabe</option>
            </select>
          </div>
        </div>

        <div className="flex gap-3">
          <button
            type="submit"
            disabled={form.goal.trim().length < 3}
            className="flex-1 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 px-5 py-3 font-semibold text-white shadow-lg shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-50"
          >
            Mission erstellen
          </button>
          <button
            type="button"
            onClick={() => router.push("/")}
            className="rounded-xl border border-violet-300/20 bg-white/5 px-4 py-2 text-violet-200 transition:hover:bg-white/10 disabled:opacity-50"
          >
            Abbrechen
          </button>
        </div>
      </form>
    </section>
  );
}
