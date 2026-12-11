"use client";

import { useEffect, useState } from "react";
import { getHealth } from "@/services/api";

export type ApiConnectionState = "checking" | "connected" | "unavailable";

export function useApiHealth(): ApiConnectionState {
  const [state, setState] = useState<ApiConnectionState>("checking");

  useEffect(() => {
    let active = true;

    getHealth()
      .then(() => {
        if (active) setState("connected");
      })
      .catch(() => {
        if (active) setState("unavailable");
      });

    return () => {
      active = false;
    };
  }, []);

  return state;
}
