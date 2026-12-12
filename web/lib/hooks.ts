"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, APIError } from "./api";

/** Loads a studio path; refresh() reloads it, every ms polls while set. */
export function useAPI<T>(path: string | null, every?: number) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const alive = useRef(true);
  const load = useCallback(async () => {
    if (!path) return;
    try {
      const v = await api<T>(path);
      if (alive.current) { setData(v); setError(undefined); }
    } catch (e) {
      if (alive.current) setError(e instanceof APIError ? e.message : "The lab did not answer; retrying.");
    }
  }, [path]);
  useEffect(() => {
    alive.current = true;
    load();
    return () => { alive.current = false; };
  }, [load]);
  useEffect(() => {
    if (!every) return;
    const id = setInterval(load, every);
    return () => clearInterval(id);
  }, [load, every]);
  return { data, error, refresh: load, setData };
}

export function errorText(e: unknown) {
  return e instanceof APIError ? e.message : "The lab did not answer. Check your connection and try again.";
}
