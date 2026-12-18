/** Shapes of the /api/v1 responses used by the project and document pages. */

export type Person = { id: string; fullName: string; email?: string };
export type Ref = { id: string; code: string; name: string };
export type Tone = "green" | "blue" | "yellow" | "red" | "gray" | "orange";

export type Project = {
  id: string;
  code: string;
  name: string;
  description: string | null;
  objectives: string | null;
  businessJustification: string | null;
  category: Ref | null;
  template: Ref | null;
  department: Ref | null;
  sponsor: Person | null;
  manager: Person | null;
  status: string;
  health: string;
  priority: string;
  plannedStart: string | null;
  plannedEnd: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  budgetAmount: string;
  currency: string;
  telegramChatId?: string | null;
  completionPct: number;
  currentStageCode: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StageSummary = {
  required: number;
  total: number;
  submitted: number;
  approved: number;
  pending: number;
  overdue: number;
  revision: number;
  notStarted: number;
  completionPct: number;
};

export type MapDocument = {
  id: string;
  documentNumber: string;
  name: string;
  category: { id: string; code: string; name: string };
  owner: Person | null;
  isRequired: boolean;
  dueDate: string | null;
  currentVersionNo: number;
  status: string;
  color: Tone;
};

export type MapStage = {
  id: string;
  lifecycleStage: { id: string; code: string; name: string; sequence: number; color: string | null };
  status: string;
  plannedStart: string | null;
  plannedEnd: string | null;
  actualStart: string | null;
  actualEnd: string | null;
  approvedAt: string | null;
  remarks: string | null;
  summary: StageSummary;
  documents: MapDocument[];
};

export type DocumentMap = { projectId: string; asOf: string; overall: StageSummary; stages: MapStage[] };

export type DocumentRow = {
  id: string;
  documentNumber: string;
  name: string;
  project: { id: string; code: string; name: string; status: string };
  stage: { id: string; code: string; name: string; sequence: number };
  category: Ref;
  owner: Person | null;
  department: Ref | null;
  status: string;
  storedStatus: string;
  color: Tone;
  isRequired: boolean;
  dueDate: string | null;
  currentVersionNo: number;
  submittedAt: string | null;
  approvedAt: string | null;
  approvedBy: Person | null;
  updatedAt: string;
};

export type DocumentVersion = {
  id: string;
  versionNo: number;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  changeNote: string | null;
  uploadedBy: Person;
  uploadedAt: string;
  previewable: boolean;
};

export type DocumentDetail = DocumentRow & {
  description: string | null;
  remarks: string | null;
  allowedExtensions: string;
  maxFileSizeMb: number;
  versions: DocumentVersion[];
  approvals: { id: string; action: string; levelNo: number | null; comment: string | null; actor: Person; versionNo: number | null; actedAt: string }[];
  can: { edit: boolean; upload: boolean; download: boolean; delete: boolean; submit: boolean };
};

export type Member = { id: string; projectRole: string; joinedAt: string; user: { id: string; fullName: string; email: string; department: string | null } };

export type Stakeholder = {
  id: string;
  userId: string | null;
  name: string;
  organization: string | null;
  roleTitle: string | null;
  influence: number;
  interest: number;
  strategy: string | null;
  notes: string | null;
};

export type LifecycleStage = { id: string; code: string; name: string; sequence: number; color: string | null };
export type DocumentCategory = Ref & {
  isRequired: boolean;
  numberPrefix: string | null;
  allowedExtensions: string;
  maxFileSizeMb: number;
  lifecycleStage: LifecycleStage;
};
