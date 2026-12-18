"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

export type Me = {
  user: { id: string; email: string; username: string; fullName: string; departmentId: string | null; roles: string[] };
  permissions: string[];
};

export function useCurrentUser() {
  const query = useQuery({
    queryKey: ["auth", "me"],
    queryFn: async () => (await api.get<Me>("/auth/me")).data,
    staleTime: 5 * 60_000,
  });
  const permissions = new Set(query.data?.permissions ?? []);
  return {
    ...query,
    me: query.data,
    /** UI hint only; the API enforces permissions on every request. */
    can: (code: string) => permissions.has(code),
  };
}
