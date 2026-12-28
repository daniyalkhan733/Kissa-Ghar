"use client";

import React, { useSyncExternalStore } from "react";
import { Cloud, CloudAlert, HardDrive, LogOut } from "lucide-react";
import { getCloudStatus, signOut, subscribeCloudStatus, type CloudStatus } from "@/lib/cloudSync";
import { getStorageModeInfo } from "@/lib/storage";

const LABELS: Record<Exclude<CloudStatus, "off">, string> = {
  saved: "Saved online",
  saving: "Saving online...",
  waiting: "Not online yet, will retry",
  conflict: "Changed on another device. Reload to get both versions",
  "signed-out": "Signed out. Sign in to save online",
};

/** Shows where work is kept and whether it has reached the online store. */
export function StorageBadge() {
  const status = useSyncExternalStore(subscribeCloudStatus, getCloudStatus, () => "off" as const);

  if (status === "off") {
    const online = typeof window !== "undefined" && getStorageModeInfo().mode === "browser";
    return (
      <span className="hidden items-center gap-1 sm:inline-flex">
        <HardDrive className="h-3 w-3 text-indigo-200/40" />
        <span className="font-mono">{online ? "Saved in this browser only" : "Local workspace"}</span>
      </span>
    );
  }

  const trouble = status === "waiting" || status === "conflict" || status === "signed-out";
  // Reloading fetches both versions, or leads to the sign-in page
  const act = status === "conflict" || status === "signed-out" ? () => window.location.reload() : undefined;
  const Icon = trouble ? CloudAlert : Cloud;
  const content = (
    <>
      <Icon className={`h-3 w-3 ${trouble ? "text-[#fcac20]" : "text-emerald-400/80"}`} />
      <span role="status">{LABELS[status]}</span>
    </>
  );

  return (
    <span className="inline-flex items-center gap-3">
      {act ? (
        <button type="button" onClick={act} className="inline-flex items-center gap-1 text-[#fcac20] underline underline-offset-2">
          {content}
        </button>
      ) : (
        <span className="inline-flex items-center gap-1">{content}</span>
      )}
      <button
        type="button"
        onClick={() => void signOut()}
        className="inline-flex items-center gap-1 transition hover:text-[#fcac20]"
      >
        <LogOut className="h-3 w-3" />
        Sign out
      </button>
    </span>
  );
}
