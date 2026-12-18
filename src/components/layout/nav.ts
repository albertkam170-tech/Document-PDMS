import {
  AlarmClock,
  BarChart3,
  Bell,
  Building2,
  CalendarRange,
  CheckSquare,
  FileStack,
  FolderCog,
  KeyRound,
  Layers,
  FolderKanban,
  GitBranch,
  LayoutDashboard,
  Mailbox,
  ScrollText,
  Settings2,
  ShieldAlert,
  Workflow,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Permission needed to see the link (UI hint; the API enforces access). */
  permission?: string;
  /** Delivery phase; links to modules not built yet are shown disabled. */
  phase: number;
  /** Shows a count next to the link. */
  badge?: "approvals";
};

export const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "Overview",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, permission: "dashboard:view", phase: 1 },
      { label: "Projects", href: "/projects", icon: FolderKanban, permission: "project:view", phase: 2 },
      { label: "Documents", href: "/documents", icon: FileStack, permission: "document:view", phase: 2 },
      { label: "Approval inbox", href: "/approvals", icon: CheckSquare, permission: "approval:view", phase: 3, badge: "approvals" },
      { label: "Workflow monitor", href: "/workflows", icon: Workflow, permission: "workflow:view", phase: 3 },
    ],
  },
  {
    section: "Project control",
    items: [
      { label: "Schedule & Gantt", href: "/schedule", icon: CalendarRange, permission: "schedule:view", phase: 2 },
      { label: "Budget", href: "/budget", icon: Wallet, permission: "budget:view", phase: 2 },
      { label: "Risks", href: "/risks", icon: ShieldAlert, permission: "risk:view", phase: 2 },
      { label: "Reports", href: "/reports", icon: BarChart3, permission: "report:view", phase: 5 },
      { label: "Notifications", href: "/notifications", icon: Bell, phase: 4 },
    ],
  },
  {
    section: "Administration",
    items: [
      { label: "Users", href: "/admin/users", icon: Users, permission: "user:view", phase: 1 },
      { label: "Roles & permissions", href: "/admin/roles", icon: KeyRound, permission: "role:view", phase: 1 },
      { label: "Departments", href: "/admin/departments", icon: Building2, permission: "department:view", phase: 1 },
      { label: "Lifecycle & documents", href: "/admin/lifecycle", icon: Layers, permission: "config:view", phase: 2 },
      { label: "Project templates", href: "/admin/project-templates", icon: FolderCog, permission: "config:view", phase: 2 },
      { label: "Workflow designer", href: "/admin/workflows", icon: GitBranch, permission: "workflow:configure", phase: 3 },
      { label: "Reminders", href: "/admin/reminders", icon: AlarmClock, permission: "notification:configure", phase: 4 },
      { label: "Notification settings", href: "/admin/notifications", icon: Mailbox, permission: "notification:configure", phase: 4 },
      { label: "System parameters", href: "/admin/settings", icon: Settings2, permission: "config:view", phase: 1 },
      { label: "Audit trail", href: "/admin/audit", icon: ScrollText, permission: "audit:view", phase: 5 },
    ],
  },
];

/** Pages that exist in the current build. */
export const AVAILABLE = new Set(["/dashboard", "/projects", "/documents", "/schedule", "/budget", "/risks", "/approvals", "/workflows", "/admin/users", "/admin/workflows", "/notifications", "/admin/reminders", "/admin/notifications", "/reports", "/admin/audit", "/admin/roles", "/admin/departments", "/admin/lifecycle", "/admin/project-templates", "/admin/settings"]);
