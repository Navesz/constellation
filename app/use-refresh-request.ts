import { useCallback, useState } from "react";
import {
  auditRefreshForLogin,
  createAuditRefreshToken,
  type AuditRefreshRequest,
} from "@/lib/audit-request";

/**
 * The wish for a new reading of the login on the screen. Each press makes a request of its
 * own, and it is forgotten when the page turns to another login: coming back is not a refresh.
 */
export function useRefreshRequest(login: string | null) {
  const [asked, setAsked] = useState<AuditRefreshRequest | null>(null);
  const request = auditRefreshForLogin(asked, login);
  if (asked && !request) setAsked(null);
  const ask = useCallback(
    () => setAsked(login ? { login, token: createAuditRefreshToken() } : null),
    [login],
  );
  return [request, ask] as const;
}
