"use client";

import { ProjectScopedPage } from "@/components/pdms/project-scoped-page";
import { ScheduleView } from "@/components/pdms/schedule-view";

export default function SchedulePage() {
  return (
    <ProjectScopedPage title="Schedule & Gantt" description="Timeline, milestones, dependencies and baseline variance." storageKey="pdms.schedule.project">
      {(p) => <ScheduleView projectId={p.id} readOnly={p.status === "ARCHIVED"} />}
    </ProjectScopedPage>
  );
}
