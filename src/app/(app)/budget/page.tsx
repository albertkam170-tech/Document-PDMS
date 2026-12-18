"use client";

import { CostView } from "@/components/pdms/cost-view";
import { ProjectScopedPage } from "@/components/pdms/project-scoped-page";

export default function BudgetPage() {
  return (
    <ProjectScopedPage title="Budget monitoring" description="Budget, actual cost, forecast and variance." storageKey="pdms.budget.project">
      {(p) => <CostView projectId={p.id} readOnly={p.status === "ARCHIVED"} />}
    </ProjectScopedPage>
  );
}
