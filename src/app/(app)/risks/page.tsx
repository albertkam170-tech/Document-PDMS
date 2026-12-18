"use client";

import { RiskView } from "@/components/pdms/project-areas";
import { ProjectScopedPage } from "@/components/pdms/project-scoped-page";

export default function RisksPage() {
  return (
    <ProjectScopedPage title="Risk dashboard" description="Risk matrix and risk log." storageKey="pdms.risks.project">
      {(p) => <RiskView projectId={p.id} readOnly={p.status === "ARCHIVED"} />}
    </ProjectScopedPage>
  );
}
