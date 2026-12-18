"use client";

import { useParams } from "next/navigation";
import { WorkflowEditor } from "@/components/pdms/workflow-designer";

export default function EditWorkflowPage() {
  const { id } = useParams<{ id: string }>();
  return <WorkflowEditor key={id} id={id} />;
}
