"use client";

import { useApiHealth } from "@/hooks/useApiHealth";

export function ApiConnectionStatus() {
  const state = useApiHealth();

  const label = {
    checking: "Checking API connection...",
    connected: "API connected · mock data",
    unavailable: "API unavailable · start the backend to connect",
  }[state];

  return (
    <p
      className="mt-6 inline-flex rounded-full border border-forest/15 bg-white px-4 py-2 text-sm text-forest"
      role="status"
    >
      <span
        className={`mr-2 mt-1.5 h-2 w-2 rounded-full ${
          state === "connected"
            ? "bg-leaf"
            : state === "unavailable"
              ? "bg-amber-500"
              : "animate-pulse bg-slate-400"
        }`}
      />
      {label}
    </p>
  );
}
