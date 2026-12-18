/**
 * Permission catalog. The database `Permissions` table is seeded from this list,
 * and route handlers reference codes from here so a typo fails type-checking.
 *
 * NOTE: no "server-only" import: the seed script (plain Node) uses this file.
 */

export const ACTIONS = [
  "view",
  "create",
  "edit",
  "upload",
  "download",
  "delete",
  "submit",
  "approve",
  "reject",
  "configure",
] as const;

export const PERMISSION_DEFINITIONS = {
  dashboard: ["view"],
  project: ["view", "view_all", "create", "edit", "delete"],
  lifecycle: ["view", "edit", "submit", "approve"],
  scope: ["view", "create", "edit", "delete", "submit"],
  schedule: ["view", "create", "edit", "delete", "submit"],
  budget: ["view", "create", "edit", "delete", "submit", "approve"],
  risk: ["view", "create", "edit", "delete"],
  tracking: ["view", "create", "edit", "delete", "submit"],
  closure: ["view", "edit", "submit", "approve"],
  document: ["view", "create", "edit", "upload", "download", "delete", "submit", "approve", "reject"],
  workflow: ["view", "configure"],
  approval: ["view", "approve", "reject"],
  notification: ["view", "configure"],
  report: ["view", "download"],
  audit: ["view"],
  user: ["view", "create", "edit", "delete"],
  role: ["view", "configure"],
  department: ["view", "configure"],
  config: ["view", "configure"],
} as const;

type Defs = typeof PERMISSION_DEFINITIONS;
export type PermissionModule = keyof Defs;
export type PermissionCode = { [M in PermissionModule]: `${M}:${Defs[M][number]}` }[PermissionModule];

export const ALL_PERMISSIONS: { code: PermissionCode; module: PermissionModule; action: string }[] = (
  Object.keys(PERMISSION_DEFINITIONS) as PermissionModule[]
).flatMap((module) =>
  (PERMISSION_DEFINITIONS[module] as readonly string[]).map((action) => ({
    code: `${module}:${action}` as PermissionCode,
    module,
    action,
  })),
);

const ALL_CODES = new Set<string>(ALL_PERMISSIONS.map((p) => p.code));
export const isPermissionCode = (c: string): c is PermissionCode => ALL_CODES.has(c);

/** Expands patterns like "document:*", "*:view" or "*" into concrete codes. */
export function expandPermissionPatterns(patterns: string[]): PermissionCode[] {
  const out = new Set<PermissionCode>();
  for (const pattern of patterns) {
    const [m = "*", a = "*"] = pattern.split(":");
    for (const p of ALL_PERMISSIONS) {
      if ((m === "*" || m === p.module) && (a === "*" || a === p.action)) out.add(p.code);
    }
  }
  return [...out];
}

/** Module views used by most read-only roles. */
const PROJECT_AREA_VIEWS = [
  "dashboard:view",
  "project:view",
  "lifecycle:view",
  "scope:view",
  "schedule:view",
  "budget:view",
  "risk:view",
  "tracking:view",
  "closure:view",
  "document:view",
  "document:download",
  "report:view",
];

export const SYSTEM_ADMIN_ROLE = "SYSTEM_ADMIN";

/**
 * Default roles and their grants. Seeded once; afterwards roles are managed
 * in Administration › Roles and these defaults are not re-applied.
 */
export const DEFAULT_ROLES: { code: string; name: string; description: string; grants: string[] }[] = [
  {
    code: SYSTEM_ADMIN_ROLE,
    name: "System Administrator",
    description: "Full access, including configuration and administration.",
    grants: ["*"],
  },
  {
    code: "PROJECT_SPONSOR",
    name: "Project Sponsor",
    description: "Owns the business case; approves stage gates, budget and closure.",
    grants: [...PROJECT_AREA_VIEWS, "lifecycle:approve", "budget:approve", "closure:approve", "approval:*", "report:download"],
  },
  {
    code: "PROJECT_MANAGER",
    name: "Project Manager",
    description: "Runs projects end to end.",
    grants: [
      ...PROJECT_AREA_VIEWS,
      "project:create",
      "project:edit",
      "lifecycle:edit",
      "lifecycle:submit",
      "scope:*",
      "schedule:*",
      "budget:view",
      "budget:create",
      "budget:edit",
      "budget:delete",
      "budget:submit",
      "risk:*",
      "tracking:*",
      "closure:view",
      "closure:edit",
      "closure:submit",
      "document:create",
      "document:edit",
      "document:upload",
      "document:delete",
      "document:submit",
      "approval:*",
      "workflow:view",
      "report:download",
    ],
  },
  {
    code: "PROJECT_COORDINATOR",
    name: "Project Coordinator",
    description: "Supports the project manager with planning, tracking and documents.",
    grants: [
      ...PROJECT_AREA_VIEWS,
      "lifecycle:edit",
      "scope:create",
      "scope:edit",
      "schedule:create",
      "schedule:edit",
      "risk:create",
      "risk:edit",
      "tracking:create",
      "tracking:edit",
      "closure:edit",
      "document:create",
      "document:edit",
      "document:upload",
      "document:submit",
      "approval:view",
    ],
  },
  {
    code: "DEPARTMENT_MANAGER",
    name: "Department Manager",
    description: "Reviews and approves work of their department.",
    grants: [...PROJECT_AREA_VIEWS, "approval:*", "report:download"],
  },
  {
    code: "DOCUMENT_CONTROLLER",
    name: "Document Controller",
    description: "Maintains document numbering, versions and the repository.",
    grants: [
      ...PROJECT_AREA_VIEWS,
      "document:create",
      "document:edit",
      "document:upload",
      "document:delete",
      "document:submit",
      "workflow:view",
      "approval:view",
    ],
  },
  {
    code: "APPROVER",
    name: "Approver",
    description: "Approves, rejects or returns documents assigned by workflows.",
    grants: [...PROJECT_AREA_VIEWS, "approval:*"],
  },
  {
    code: "PROJECT_MEMBER",
    name: "Project Member",
    description: "Contributes documents, issues and updates to assigned projects.",
    grants: [
      ...PROJECT_AREA_VIEWS,
      "document:create",
      "document:edit",
      "document:upload",
      "document:submit",
      "tracking:create",
      "tracking:edit",
      "risk:create",
      "approval:view",
    ],
  },
  {
    code: "EXECUTIVE",
    name: "Executive / Director",
    description: "Portfolio-wide visibility and final approvals.",
    grants: [
      ...PROJECT_AREA_VIEWS,
      "project:view_all",
      "lifecycle:approve",
      "budget:approve",
      "closure:approve",
      "approval:*",
      "report:*",
    ],
  },
  {
    code: "AUDITOR",
    name: "Auditor",
    description: "Read-only access to all projects, logs and configuration.",
    grants: [...PROJECT_AREA_VIEWS, "project:view_all", "*:view", "report:*"],
  },
];
