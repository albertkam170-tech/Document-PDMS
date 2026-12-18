"use client";

import { useRouter } from "next/navigation";
import { ProjectForm } from "@/components/pdms/project-form";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function NewProjectPage() {
  const router = useRouter();
  return (
    <div className="mx-auto grid max-w-4xl gap-5">
      <div>
        <h1 className="text-2xl font-semibold">New project</h1>
        <p className="text-muted-foreground">Project initiation: who runs it, why, and when.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Project details</CardTitle>
        </CardHeader>
        <CardContent>
          <ProjectForm onSaved={(p) => router.push(`/projects/${p.id}`)} onCancel={() => router.push("/projects")} />
        </CardContent>
      </Card>
    </div>
  );
}
