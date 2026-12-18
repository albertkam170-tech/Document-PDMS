"use client";

import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Input, Select } from "@/components/ui/input";
import { useDebounced } from "@/hooks/use-debounced";
import { api, qs } from "@/lib/api-client";
import type { Ref } from "./types";

type UserOption = { id: string; fullName: string; email: string; department: { name: string } | null };

/**
 * People picker: type to search active users (server returns up to 50),
 * then choose one. The current selection stays listed even when it is not
 * in the latest search result.
 */
export function UserPicker({
  id,
  value,
  onChange,
  current,
  allowEmpty = true,
  invalid,
}: {
  id: string;
  value: string;
  onChange: (id: string) => void;
  current?: { id: string; fullName: string } | null;
  allowEmpty?: boolean;
  invalid?: boolean;
}) {
  const [search, setSearch] = useState("");
  const q = useDebounced(search);
  const users = useQuery({
    queryKey: ["lookup-users", q],
    queryFn: async () => (await api.get<UserOption[]>(`/lookups/users${qs({ q })}`)).data,
    staleTime: 60_000,
  });
  const options = users.data ?? [];
  const showCurrent = current && value === current.id && !options.some((o) => o.id === current.id);

  return (
    <div className="grid gap-1.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <Input aria-label="Search people" placeholder="Search name or email" value={search} onChange={(e) => setSearch(e.target.value)} />
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={invalid}>
        {allowEmpty ? <option value="">—</option> : <option value="">Choose a person</option>}
        {showCurrent ? <option value={current.id}>{current.fullName}</option> : null}
        {options.map((u) => (
          <option key={u.id} value={u.id}>
            {u.fullName} · {u.department?.name ?? u.email}
          </option>
        ))}
      </Select>
    </div>
  );
}

export function useDepartments() {
  return useQuery({
    queryKey: ["lookup-departments"],
    queryFn: async () => (await api.get<Ref[]>("/lookups/departments")).data,
    staleTime: 5 * 60_000,
  });
}
