"use client";

import { createContext, useCallback, useContext } from "react";

const CsrfContext = createContext<string>("");

export function CsrfProvider({ token, children }: { token: string; children: React.ReactNode }) {
  return <CsrfContext.Provider value={token}>{children}</CsrfContext.Provider>;
}

/** fetch() wrapper for admin JSON APIs that adds the CSRF header. */
export function useAdminFetch() {
  const token = useContext(CsrfContext);
  return useCallback(
    async <T = unknown,>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<T> => {
      const { json, headers, ...rest } = init;
      const res = await fetch(url, {
        ...rest,
        headers: {
          ...(json !== undefined ? { "content-type": "application/json" } : {}),
          "x-csrf-token": token,
          ...headers,
        },
        body: json !== undefined ? JSON.stringify(json) : rest.body,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as { error?: string }).error ?? `Request failed (${res.status})`);
      }
      return data as T;
    },
    [token],
  );
}
