"use client";

import React, { useEffect, useState } from "react";
import { Loader2, LockKeyhole } from "lucide-react";
import { BrandLogo } from "@/components/BrandSplash";

interface LoginInfo {
  configured: boolean;
  minLength: number;
}

export default function LoginPage() {
  const [info, setInfo] = useState<LoginInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  useEffect(() => {
    fetch("/api/login", { cache: "no-store" })
      .then((r) => r.json())
      .then((data: LoginInfo) => setInfo(data))
      .catch(() => setProblem("The studio could not be reached. Reload the page to try again."));
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // Read from the field itself: a password manager may fill it in before the page is ready
    const password = String(new FormData(e.currentTarget).get("password") ?? "");
    if (busy || !password) return;
    setBusy(true);
    setProblem("");
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (res.ok) {
        window.location.replace("/");
        return;
      }
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      setProblem(json.error || "Sign-in failed. Please try again.");
    } catch {
      setProblem("The studio could not be reached. Check your connection.");
    }
    setBusy(false);
  };

  return (
    <main className="studio-grid-bg flex min-h-dvh items-center justify-center p-4 text-[#f4f5fc]">
      <div className="w-full max-w-sm rounded-2xl border border-indigo-200/15 bg-[#0e0c21] p-6 shadow-2xl">
        <BrandLogo />
        {info && !info.configured ? (
          <div className="mt-6 space-y-3 text-sm leading-relaxed text-indigo-100/85">
            <h1 className="text-lg font-bold text-white">Set a studio password first</h1>
            <p>This studio stays locked until its owner chooses a password.</p>
            <ol className="list-decimal space-y-1.5 pl-5 text-xs text-indigo-200/75">
              <li>In Vercel, open the project, then Settings, Environment Variables.</li>
              <li>
                Add <code className="text-[#fcac20]">STUDIO_PASSWORD</code> with at least {info.minLength}{" "}
                characters.
              </li>
              <li>Open Deployments and redeploy the latest one.</li>
            </ol>
          </div>
        ) : (
          <form method="post" onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <h1 className="text-lg font-bold text-white">Sign in to your studio</h1>
              <p className="mt-1 text-xs text-indigo-200/65">You stay signed in on this device for 30 days.</p>
            </div>
            <label className="block text-xs font-medium text-indigo-100">
              Studio password
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                autoFocus
                required
                className="mt-1.5 w-full rounded-xl border border-indigo-200/15 bg-[#0a0819] px-3 py-2.5 text-sm text-white focus:border-[#fcac20]/60 focus:outline-none"
              />
            </label>
            {problem && (
              <p role="alert" className="text-xs text-rose-300">
                {problem}
              </p>
            )}
            <button
              type="submit"
              disabled={busy || !info}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#fcac20] px-4 py-2.5 text-sm font-bold text-[#141130] transition hover:brightness-105 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <LockKeyhole className="h-4 w-4" />}
              {busy ? "Signing in..." : "Sign in"}
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
