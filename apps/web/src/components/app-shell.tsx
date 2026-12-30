"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import type {
  AuthAccountDto,
  NotificationItemDto,
  TenantHostContextDto,
} from "@bolxolve/contracts";
import { ElimstacMark } from "@/components/ui/elimstac-mark";
import {
  Activity,
  Award,
  Bell,
  BookOpen,
  Building2,
  Calculator,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  FileText,
  GraduationCap,
  KeyRound,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  School,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  Sun,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { PageLoadingState } from "@/components/ui/stitch-primitives";
import { getContrastInkHex, getHoverAccentHex, safeHexAccent } from "@/lib/theme-colors";

export type AppShellNavId =
  | "platform"
  | "platform-orgs"
  | "platform-billing"
  | "platform-config"
  | "platform-audit"
  | "platform-admins"
  | "org"
  | "org-branches"
  | "org-staff"
  | "org-academics"
  | "org-billing"
  | "org-settings"
  | "branch"
  | "sessions"
  | "academics"
  | "students"
  | "teachers"
  | "teacher"
  | "teacher-classes"
  | "teacher-subjects"
  | "teacher-assignments"
  | "assessments"
  | "results"
  | "annual"
  | "promotions"
  | "reports"
  | "branch-settings"
  | "student"
  | "student-results"
  | "student-history"
  | "login"
  | "profile"
  | "change-password";

interface GlobalSearchResultItem {
  entityType:
    | "ORGANIZATION"
    | "BRANCH"
    | "ORGANIZATION_ADMIN"
    | "BRANCH_ADMIN"
    | "TEACHER"
    | "STUDENT";
  id: string;
  title: string;
  subtitle: string;
  organizationName: string;
  organizationSlug: string;
  branchName: string | null;
  branchSlug: string | null;
  status: string;
  href: string;
}

interface AppShellProps {
  children: ReactNode;
  activeNav?: AppShellNavId;
  account?: AuthAccountDto | null;
  topMeta?: ReactNode;
  hostContext?: TenantHostContextDto | null;
}

interface NavEntry {
  id: AppShellNavId;
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group:
    | "Overview"
    | "Organization"
    | "Operations"
    | "Governance"
    | "School"
    | "Academics"
    | "System";
  show: boolean;
}

function getInitials(fullName?: string | null): string {
  if (!fullName) return "BX";
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

export function AppShell({
  children,
  activeNav = "platform",
  account,
  topMeta,
  hostContext,
}: AppShellProps) {
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItemDto[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [globalSearchQuery, setGlobalSearchQuery] = useState("");
  const [globalSearchResults, setGlobalSearchResults] = useState<GlobalSearchResultItem[]>([]);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [globalSearching, setGlobalSearching] = useState(false);
  const notifRef = useRef<HTMLDivElement | null>(null);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(target)) {
        setProfileMenuOpen(false);
      }
      if (searchRef.current && !searchRef.current.contains(target)) {
        setGlobalSearchOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setNotifOpen(false);
        setProfileMenuOpen(false);
        setGlobalSearchOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    const saved = typeof window !== "undefined" ? window.localStorage.getItem("bolxolve_theme") : null;
    const shouldDark =
      saved === "dark" || (!saved && document.documentElement.classList.contains("dark"));
    document.documentElement.classList.toggle("dark", shouldDark);
    setIsDark(shouldDark);
  }, []);

  const resolvedOrgAccent =
    account && account.scopeType !== "PLATFORM"
      ? safeHexAccent(account.organizationAccentColor)
      : !account && hostContext?.organizationId
        ? safeHexAccent(hostContext.portalAccentColor)
        : null;

  useLayoutEffect(() => {
    if (typeof document === "undefined") return;
    const rootStyle = document.documentElement.style;
    const storageKey =
      typeof window !== "undefined" ? `bolxolve_org_accent:${window.location.host}` : null;

    // While account is still loading for authenticated workspaces, ensure any cached org accent stays active
    if (!account && activeNav !== "login" && activeNav !== "change-password") {
      if (storageKey) {
        const cachedHex = safeHexAccent(window.localStorage.getItem(storageKey));
        if (cachedHex) {
          rootStyle.setProperty("--brand-primary", cachedHex);
          rootStyle.setProperty("--brand-primary-hover", getHoverAccentHex(cachedHex));
          rootStyle.setProperty("--brand-primary-ink", getContrastInkHex(cachedHex));
        }
      }
      return;
    }

    if (resolvedOrgAccent) {
      rootStyle.setProperty("--brand-primary", resolvedOrgAccent);
      rootStyle.setProperty("--brand-primary-hover", getHoverAccentHex(resolvedOrgAccent));
      rootStyle.setProperty("--brand-primary-ink", getContrastInkHex(resolvedOrgAccent));
      if (storageKey && account && account.scopeType !== "PLATFORM") {
        window.localStorage.setItem(storageKey, resolvedOrgAccent);
      }
    } else {
      rootStyle.removeProperty("--brand-primary");
      rootStyle.removeProperty("--brand-primary-hover");
      rootStyle.removeProperty("--brand-primary-ink");
      if (storageKey && account) {
        window.localStorage.removeItem(storageKey);
      }
    }
  }, [account, activeNav, resolvedOrgAccent]);

  useEffect(() => {
    let active = true;
    if (!account) {
      return;
    }
    apiFetch<{ notifications: NotificationItemDto[]; unreadCount: number }>("/api/v1/notifications")
      .then((res) => {
        if (active) {
          setNotifications(res.notifications);
          setUnreadCount(res.unreadCount);
        }
      })
      .catch(() => { });
    return () => {
      active = false;
    };
  }, [account]);

  const hasPerm = (...keys: string[]) =>
    Boolean(account && keys.some((k) => account.permissions.includes(k)));

  const canUsePlatformSearch =
    account?.scopeType === "PLATFORM" &&
    hasPerm("platform.overview.view", "platform.organizations.view", "platform.organizations.manage");

  useEffect(() => {
    if (!canUsePlatformSearch) return;
    const q = globalSearchQuery.trim();
    if (q.length < 2) {
      setGlobalSearchResults([]);
      setGlobalSearching(false);
      return;
    }
    let active = true;
    setGlobalSearching(true);
    const timer = setTimeout(() => {
      apiFetch<{ results: GlobalSearchResultItem[] }>(
        `/api/v1/platform/search?q=${encodeURIComponent(q)}`,
      )
        .then((res) => {
          if (active) {
            setGlobalSearchResults(res.results);
            setGlobalSearchOpen(true);
          }
        })
        .catch(() => {
          if (active) setGlobalSearchResults([]);
        })
        .finally(() => {
          if (active) setGlobalSearching(false);
        });
    }, 220);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [account?.scopeType, globalSearchQuery]);

  const handleMarkAllRead = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/api/v1/notifications/read-all", { method: "POST" });
      setUnreadCount(0);
      setNotifications((prev) =>
        prev.map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })),
      );
    } catch {
      // ignore cleanly
    }
  };

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    if (typeof document !== "undefined") {
      document.documentElement.classList.toggle("dark", next);
    }
    if (typeof window !== "undefined") {
      window.localStorage.setItem("bolxolve_theme", next ? "dark" : "light");
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await apiFetch("/api/v1/auth/logout", { method: "POST" });
    } catch {
      // Clear navigation cleanly even if session already expired
    } finally {
      setSigningOut(false);
      router.push("/login");
    }
  };

  const isStudentPortalOnly =
    Boolean(account?.permissions.includes("portal.self_access")) &&
    !account?.permissions.includes("results.enter") &&
    !account?.permissions.includes("academics.manage");

  const canManageBranch = Boolean(
    account &&
      (account.permissions.includes("academics.manage") ||
        account.permissions.includes("subjects.manage") ||
        account.permissions.includes("branch_settings.manage") ||
        account.permissions.includes("grading_scale.manage") ||
        account.permissions.includes("assessment.configure") ||
        account.permissions.includes("students.create") ||
        account.permissions.includes("students.update") ||
        account.permissions.includes("teachers.create") ||
        account.permissions.includes("teachers.assign") ||
        account.permissions.includes("results.approve") ||
        account.permissions.includes("results.publish") ||
        account.permissions.includes("reports.generate") ||
        account.permissions.includes("reports.publish") ||
        account.permissions.includes("portal.manage") ||
        account.permissions.includes("accounts.create") ||
        account.permissions.includes("accounts.update") ||
        account.permissions.includes("roles.manage")),
  );

  const canTeach = Boolean(
    account &&
      (account.permissions.includes("results.enter") ||
        account.permissions.includes("results.review")),
  );

  const isPureTeacher = Boolean(
    account?.scopeType === "BRANCH" && !isStudentPortalOnly && !canManageBranch && canTeach,
  );
  const displayRoleLabel = isPureTeacher
    ? "Teacher"
    : (account?.roles[0] ?? account?.scopeType ?? "");

  const rawNavEntries: NavEntry[] = [
    {
      id: "platform",
      href: "/platform",
      label: "Overview",
      icon: Activity,
      group: "Overview",
      show: account?.scopeType === "PLATFORM" && hasPerm("platform.overview.view"),
    },
    {
      id: "platform-orgs",
      href: "/platform/organizations",
      label: "Organizations",
      icon: Building2,
      group: "Operations",
      show:
        account?.scopeType === "PLATFORM" &&
        hasPerm("platform.organizations.view", "platform.organizations.manage"),
    },
    {
      id: "platform-billing",
      href: "/platform/billing",
      label: "Billing & Revenue",
      icon: CreditCard,
      group: "Operations",
      show:
        account?.scopeType === "PLATFORM" &&
        hasPerm("platform.billing.view", "platform.billing.manage"),
    },
    {
      id: "platform-audit",
      href: "/platform/audit",
      label: "Security & Audit",
      icon: ShieldAlert,
      group: "Governance",
      show: account?.scopeType === "PLATFORM" && hasPerm("platform.audit.view"),
    },
    {
      id: "platform-admins",
      href: "/platform/admins",
      label: "Platform Administrators",
      icon: Shield,
      group: "Governance",
      show: account?.scopeType === "PLATFORM" && hasPerm("platform.admins.manage"),
    },
    {
      id: "platform-config",
      href: "/platform/config",
      label: "Platform Configuration",
      icon: Settings,
      group: "System",
      show: account?.scopeType === "PLATFORM" && hasPerm("platform.config.manage"),
    },
    {
      id: "org",
      href: "/org",
      label: "Overview",
      icon: LayoutDashboard,
      group: "Overview",
      show: account?.scopeType === "ORGANIZATION",
    },
    {
      id: "org-branches",
      href: "/org/branches",
      label: "Branches",
      icon: Building2,
      group: "Organization",
      show:
        account?.scopeType === "ORGANIZATION" &&
        hasPerm("branches.view", "branches.create", "branches.update", "organization.view"),
    },
    {
      id: "org-staff",
      href: "/org/staff",
      label: "Organization Staff",
      icon: Users,
      group: "Organization",
      show:
        account?.scopeType === "ORGANIZATION" &&
        hasPerm("accounts.view", "accounts.create", "accounts.update", "roles.manage"),
    },
    {
      id: "org-academics",
      href: "/org/academics",
      label: "Academic Overview",
      icon: GraduationCap,
      group: "Operations",
      show:
        account?.scopeType === "ORGANIZATION" &&
        hasPerm("organization.view", "branches.view"),
    },
    {
      id: "org-billing",
      href: "/org/billing",
      label: "Billing",
      icon: CreditCard,
      group: "Operations",
      show:
        account?.scopeType === "ORGANIZATION" &&
        hasPerm("subscription.view", "invoices.view", "billing_profile.view"),
    },
    {
      id: "org-settings",
      href: "/org/settings",
      label: "Organization Settings",
      icon: Settings,
      group: "System",
      show:
        account?.scopeType === "ORGANIZATION" &&
        hasPerm("organization.view", "organization.update", "domains.view", "domains.manage"),
    },
    {
      id: "branch",
      href: "/branch",
      label: "Overview",
      icon: School,
      group: "Overview",
      show: account?.scopeType === "BRANCH" && !isStudentPortalOnly && canManageBranch,
    },
    {
      id: "teacher",
      href: "/teacher",
      label: isPureTeacher ? "Overview" : "Teacher Workspace",
      icon: isPureTeacher ? LayoutDashboard : UserCheck,
      group: "Overview",
      show: account?.scopeType === "BRANCH" && !isStudentPortalOnly && canTeach,
    },
    {
      id: "teacher-classes",
      href: "/teacher/classes",
      label: "My Class",
      icon: School,
      group: "School",
      show:
        account?.scopeType === "BRANCH" &&
        !isStudentPortalOnly &&
        canTeach &&
        Boolean(account?.canSignAsClassTeacher) &&
        hasPerm("results.review", "students.promote"),
    },
    {
      id: "teacher-subjects",
      href: "/teacher/subjects",
      label: "My Subjects",
      icon: BookOpen,
      group: "School",
      show:
        account?.scopeType === "BRANCH" &&
        !isStudentPortalOnly &&
        canTeach &&
        account?.branchResultEntryMode !== "CLASS_TEACHER",
    },
    {
      id: "teacher-assignments",
      href: "/teacher/assignments",
      label: "Assignments",
      icon: ClipboardCheck,
      group: "Academics",
      show: account?.scopeType === "BRANCH" && !isStudentPortalOnly && canTeach,
    },
    {
      id: "students",
      href: "/branch/students",
      label: "Students",
      icon: GraduationCap,
      group: "School",
      show:
        account?.scopeType === "BRANCH" &&
        !isStudentPortalOnly &&
        canManageBranch &&
        hasPerm("students.view", "students.create", "students.update", "students.enroll"),
    },
    {
      id: "teachers",
      href: "/branch/teachers",
      label: "Teachers",
      icon: Users,
      group: "School",
      show:
        account?.scopeType === "BRANCH" &&
        !isStudentPortalOnly &&
        canManageBranch &&
        hasPerm("teachers.view", "teachers.create", "teachers.assign"),
    },
    {
      id: "sessions",
      href: "/branch/sessions",
      label: "Sessions & Terms",
      icon: Calendar,
      group: "School",
      show:
        account?.scopeType === "BRANCH" &&
        !isStudentPortalOnly &&
        canManageBranch &&
        hasPerm("academics.manage", "subjects.manage"),
    },
    {
      id: "academics",
      href: "/branch/academics",
      label: "Classes & Subjects",
      icon: BookOpen,
      group: "School",
      show:
        account?.scopeType === "BRANCH" &&
        !isStudentPortalOnly &&
        canManageBranch &&
        hasPerm("academics.manage", "subjects.manage"),
    },
    {
      id: "assessments",
      href: "/branch/assessments",
      label: "Scales & Assessments",
      icon: ClipboardCheck,
      group: "Academics",
      show:
        account?.scopeType === "BRANCH" &&
        !isStudentPortalOnly &&
        canManageBranch &&
        hasPerm("grading_scale.manage", "assessment.configure"),
    },
    {
      id: "results",
      href: "/branch/results",
      label: "Results",
      icon: Calculator,
      group: "Academics",
      show:
        account?.scopeType === "BRANCH" &&
        !isStudentPortalOnly &&
        canManageBranch &&
        hasPerm("results.view", "results.approve", "results.publish"),
    },
    {
      id: "promotions",
      href: "/teacher/promotions",
      label: "Promotions",
      icon: TrendingUp,
      group: "Academics",
      show:
        account?.scopeType === "BRANCH" &&
        !isStudentPortalOnly &&
        canTeach &&
        Boolean(account?.canSignAsClassTeacher) &&
        hasPerm("students.promote") &&
        Boolean(account?.branchActiveTermIsPromotion),
    },
    {
      id: "reports",
      href: isPureTeacher ? "/teacher/reports" : "/branch/reports",
      label: "Reports",
      icon: FileText,
      group: "Academics",
      show:
        account?.scopeType === "BRANCH" &&
        !isStudentPortalOnly &&
        (!isPureTeacher || Boolean(account?.canSignAsClassTeacher)) &&
        hasPerm(
          "reports.view",
          "reports.manage-templates",
          "reports.activate-templates",
          "reports.generate",
          "reports.publish",
          "portal.manage",
        ),
    },
    {
      id: "branch-settings",
      href: "/branch/settings",
      label: "Settings",
      icon: Settings,
      group: "System",
      show:
        account?.scopeType === "BRANCH" &&
        !isStudentPortalOnly &&
        canManageBranch &&
        hasPerm(
          "branch_settings.manage",
          "branches.update",
          "accounts.view",
          "accounts.create",
          "accounts.update",
          "roles.manage",
        ),
    },
    {
      id: "student",
      href: "/student",
      label: "Overview",
      icon: GraduationCap,
      group: "Overview",
      show:
        account?.scopeType === "BRANCH" && Boolean(account.permissions.includes("portal.self_access")),
    },
    {
      id: "student-results",
      href: "/student?tab=results",
      label: "My Results",
      icon: FileText,
      group: "Academics",
      show:
        account?.scopeType === "BRANCH" && Boolean(account.permissions.includes("portal.self_access")),
    },
    {
      id: "student-history",
      href: "/student?tab=history",
      label: "Academic History",
      icon: Layers,
      group: "Academics",
      show:
        account?.scopeType === "BRANCH" && Boolean(account.permissions.includes("portal.self_access")),
    },
    {
      id: "profile",
      href: "/profile",
      label: "Profile & Security",
      icon: UserCheck,
      group: "System",
      show: Boolean(account),
    },
  ];
  const navEntries = rawNavEntries.filter((item) => item.show);

  const groupedOrder: Array<NavEntry["group"]> = [
    "Overview",
    "Organization",
    "Operations",
    "Governance",
    "School",
    "Academics",
    "System",
  ];

  const portalSubtitle = !account
    ? null
    : account.scopeType === "PLATFORM"
      ? "Platform Operations"
      : account.scopeType === "ORGANIZATION"
        ? "Organization Portal"
        : isStudentPortalOnly
          ? "Student Portal"
          : isPureTeacher
            ? "Teacher Portal"
            : "Branch Portal";

  const isSchoolWorkspace = Boolean(account && account.scopeType !== "PLATFORM");
  const authSchoolName =
    account && account.scopeType !== "PLATFORM"
      ? account.organizationName
      : hostContext?.organizationId
        ? hostContext.organizationName
        : null;
  const authSchoolLogo =
    account && account.scopeType !== "PLATFORM"
      ? account.organizationLogoUrl
      : hostContext?.organizationId
        ? hostContext.organizationLogoUrl
        : null;
  const authSchoolSubtitle =
    account && account.scopeType !== "PLATFORM"
      ? account.branchName || portalSubtitle || "School Portal"
      : hostContext?.branchName
        ? `${hostContext.branchName} · School Portal`
        : hostContext?.organizationId
          ? "School Academic Portal"
          : "School Management Platform";

  // Standalone Auth Shell: clean centered layout without dashboard sidebar links
  if (
    activeNav === "login" ||
    activeNav === "change-password"
  ) {
    return (
      <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)]">
        <header className="sticky top-0 z-30 h-[56px] bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            {authSchoolLogo ? (
              <div className="w-8 h-8 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0 overflow-hidden">
                <img
                  src={authSchoolLogo}
                  alt={authSchoolName ?? "School Logo"}
                  className="w-full h-full object-cover"
                />
              </div>
            ) : authSchoolName ? (
              <div className="w-8 h-8 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0 overflow-hidden">
                <Building2 className="w-4 h-4 text-[var(--text-muted)]" />
              </div>
            ) : (
              <ElimstacMark className="w-8 h-9 shrink-0" />
            )}
            <div className="flex flex-col min-w-0">
              <span className="text-sm font-bold leading-none tracking-tight truncate">
                {authSchoolName ?? hostContext?.platformName ?? "Elimstac"}
              </span>
              <span className="text-[11px] font-medium text-[var(--text-muted)] mt-0.5 truncate">
                {authSchoolSubtitle}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
              title={isDark ? "Switch to Soft Ivory (Light)" : "Switch to Midnight (Dark)"}
              className="p-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)]"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            {account && (
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)] text-xs font-medium"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{signingOut ? "Signing out..." : "Sign Out"}</span>
              </button>
            )}
          </div>
        </header>
        <main className="flex-1 flex items-center justify-center w-full px-4 py-8">
          <div className="w-full">{children}</div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      {/* 248px / 64px Persistent Stitch Sidebar */}
      <aside
        className={`hidden md:flex md:sticky md:top-0 md:self-start md:min-h-screen flex-col justify-between shrink-0 border-r border-[var(--border-subtle)] bg-[var(--bg-surface)] transition-[width] duration-150 ${collapsed ? "w-[64px]" : "w-[248px]"
          }`}
      >
        <div className="flex flex-col flex-1">
          {/* Brand Header */}
          <div className="h-[56px] px-4 border-b border-[var(--border-subtle)] flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2.5 overflow-hidden">
              {!account ? (
                <div className="w-9 h-9 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0 overflow-hidden">
                  <span
                    className="w-4 h-4 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] animate-pulse inline-block"
                    aria-hidden="true"
                  />
                </div>
              ) : isSchoolWorkspace && account.organizationLogoUrl ? (
                <div className="w-9 h-9 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0 overflow-hidden">
                  <img
                    src={account.organizationLogoUrl}
                    alt={account.organizationName ?? "School Logo"}
                    className="w-full h-full object-cover"
                  />
                </div>
              ) : isSchoolWorkspace ? (
                <div className="w-9 h-9 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0 overflow-hidden">
                  <Building2 className="w-4 h-4 text-[var(--text-muted)]" />
                </div>
              ) : (
                <ElimstacMark
                  className={collapsed ? "w-7 h-8 shrink-0" : "w-8 h-9 shrink-0"}
                />
              )}
              {!collapsed && (
                <div className="flex flex-col truncate">
                  {account ? (
                    <span className="text-sm font-bold leading-none tracking-tight truncate">
                      {isSchoolWorkspace
                        ? account.organizationName ?? "School Portal"
                        : "Elimstac"}
                    </span>
                  ) : (
                    <span
                      className="h-3.5 w-24 rounded bg-[var(--bg-surface-container)] animate-pulse inline-block"
                      aria-hidden="true"
                    />
                  )}
                  {portalSubtitle ? (
                    <span className="text-[11px] font-medium text-[var(--text-muted)] mt-0.5 truncate">
                      {portalSubtitle}
                    </span>
                  ) : (
                    <span
                      className="mt-1 h-2.5 w-24 rounded bg-[var(--bg-surface-container)] animate-pulse inline-block"
                      aria-hidden="true"
                    />
                  )}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setCollapsed((prev) => !prev)}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="p-1 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-container)]"
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          </div>

          {/* Grouped Role-Specific Navigation */}
          <nav
            className="flex-1 p-3 space-y-3"
            aria-label="Workspace Navigation"
            aria-busy={!account}
          >
            {!account ? (
              <SidebarNavSkeleton collapsed={collapsed} />
            ) : (
              groupedOrder.map((group) => {
                const entries = navEntries.filter((n) => n.group === group);
                if (entries.length === 0) return null;
                return (
                  <div key={group} className="flex flex-col gap-0.5">
                    {!collapsed && (
                      <span className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        {group}
                      </span>
                    )}
                    {entries.map((item) => {
                      const Icon = item.icon;
                      const isActive = item.id === activeNav;
                      return (
                        <Link
                          key={item.id}
                          href={item.href}
                          title={collapsed ? item.label : undefined}
                          className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-[var(--radius-md)] text-[13px] font-medium transition-colors ${isActive
                            ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] font-semibold"
                            : "text-[var(--text-muted)] hover:bg-[var(--bg-surface-container)] hover:text-[var(--text-primary)]"
                            }`}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          {!collapsed && <span className="truncate">{item.label}</span>}
                        </Link>
                      );
                    })}
                  </div>
                );
              })
            )}
          </nav>
        </div>

        {/* User Footer */}
        {account ? (
          <div className="p-3 border-t border-[var(--border-subtle)] space-y-2 shrink-0">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-full bg-[var(--brand-secondary)] text-[var(--bg-canvas)] flex items-center justify-center text-xs font-bold shrink-0 overflow-hidden">
                {account.avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={account.avatarUrl}
                    alt={account.fullName}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  getInitials(account.fullName)
                )}
              </span>
              {!collapsed && (
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold truncate">{account.fullName}</p>
                  <p className="text-[11px] text-[var(--text-muted)] truncate">
                    {displayRoleLabel}
                  </p>
                </div>
              )}
            </div>
            {!collapsed && (
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)] text-xs font-medium"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{signingOut ? "Signing out..." : "Sign Out"}</span>
              </button>
            )}
          </div>
        ) : (
          <SidebarFooterSkeleton collapsed={collapsed} />
        )}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/50"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-[260px] bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] flex flex-col">
            <div className="h-[56px] px-4 flex items-center justify-between border-b border-[var(--border-subtle)]">
              <div className="flex items-center gap-2 min-w-0">
                {!account ? (
                  <span
                    className="w-7 h-7 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] animate-pulse inline-block shrink-0"
                    aria-hidden="true"
                  />
                ) : isSchoolWorkspace && account.organizationLogoUrl ? (
                  <img
                    src={account.organizationLogoUrl}
                    alt={account.organizationName ?? "School Logo"}
                    className="w-8 h-8 rounded-[var(--radius-sm)] object-cover border border-[var(--border-subtle)] shrink-0"
                  />
                ) : isSchoolWorkspace ? (
                  <div className="w-8 h-8 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] flex items-center justify-center shrink-0">
                    <Building2 className="w-4 h-4 text-[var(--text-muted)]" />
                  </div>
                ) : (
                  <ElimstacMark className="w-8 h-9 shrink-0" />
                )}
                <span className="text-sm font-bold truncate">
                  {isSchoolWorkspace
                    ? account?.organizationName ?? "School Portal"
                    : account
                      ? "Elimstac"
                      : "Loading..."}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Close navigation"
                className="p-1.5 rounded-[var(--radius-sm)] border border-[var(--border-subtle)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav
              className="flex-1 p-3 space-y-4 overflow-y-auto"
              aria-label="Mobile Navigation"
              aria-busy={!account}
            >
              {!account ? (
                <SidebarNavSkeleton collapsed={false} />
              ) : (
                groupedOrder.map((group) => {
                  const entries = navEntries.filter((n) => n.group === group);
                  if (entries.length === 0) return null;
                  return (
                    <div key={group} className="flex flex-col gap-1">
                      <span className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        {group}
                      </span>
                      {entries.map((item) => {
                        const Icon = item.icon;
                        const isActive = item.id === activeNav;
                        return (
                          <Link
                            key={item.id}
                            href={item.href}
                            onClick={() => setMobileOpen(false)}
                            className={`flex items-center gap-2.5 px-2.5 py-2 rounded-[var(--radius-md)] text-xs font-medium ${isActive
                              ? "bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] font-semibold"
                              : "text-[var(--text-muted)] hover:bg-[var(--bg-surface-container)]"
                              }`}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                            <span>{item.label}</span>
                          </Link>
                        );
                      })}
                    </div>
                  );
                })
              )}
            </nav>
            {account ? (
              <div className="p-3 border-t border-[var(--border-subtle)]">
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] text-xs font-medium"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <SidebarFooterSkeleton collapsed={false} />
            )}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* 56px Sticky Top Header */}
        <header className="h-[56px] shrink-0 sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation"
              className="md:hidden inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)]"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-1.5 min-w-0">
              {account ? (
                <span className="text-sm font-semibold tracking-tight truncate">
                  {account.organizationName ?? "Elimstac Platform"}
                </span>
              ) : (
                <span
                  className="h-4 w-28 sm:w-36 rounded bg-[var(--bg-surface-container)] animate-pulse inline-block"
                  aria-label="Loading workspace context"
                />
              )}
              {account?.branchName && (
                <>
                  <span className="hidden sm:inline text-[var(--border-strong)]">/</span>
                  <span className="hidden sm:inline-block px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[11px] font-semibold truncate">
                    {account.branchName}
                  </span>
                </>
              )}
              {!account?.branchName && account?.scopeType === "ORGANIZATION" && (
                <span className="hidden sm:inline-flex px-2 py-0.5 rounded-[var(--radius-sm)] bg-[var(--status-info-bg)] text-[var(--status-info)] text-[11px] font-semibold">
                  All Branches
                </span>
              )}
            </div>
          </div>

          {canUsePlatformSearch && (
            <div ref={searchRef} className="relative flex-1 max-w-md hidden sm:block">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={globalSearchQuery}
                onFocus={() => {
                  if (globalSearchResults.length > 0) setGlobalSearchOpen(true);
                }}
                onChange={(e) => {
                  setGlobalSearchQuery(e.target.value);
                  if (!e.target.value.trim()) setGlobalSearchOpen(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setGlobalSearchOpen(false);
                }}
                placeholder="Search orgs, branches, owners, teachers, students..."
                aria-label="Global platform search"
                className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs focus:outline-none focus:border-[var(--border-strong)]"
              />
              {globalSearchOpen && globalSearchQuery.trim().length >= 2 && (
                <div className="absolute left-0 right-0 mt-1.5 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] shadow-xl z-50 max-h-96 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                  <div className="px-3 py-2 flex items-center justify-between text-[11px] text-[var(--text-muted)] bg-[var(--bg-surface-container)]/50">
                    <span>
                      {globalSearching
                        ? "Searching platform..."
                        : `${globalSearchResults.length} result(s)`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setGlobalSearchOpen(false)}
                      className="hover:text-[var(--text-primary)]"
                    >
                      Close
                    </button>
                  </div>
                  {!globalSearching && globalSearchResults.length === 0 ? (
                    <div className="p-4 text-xs text-[var(--text-muted)]">
                      No matching organizations, branches, staff, teachers, or students.
                    </div>
                  ) : (
                    globalSearchResults.map((res) => (
                      <Link
                        key={`${res.entityType}-${res.id}`}
                        href={res.href}
                        onClick={() => {
                          setGlobalSearchOpen(false);
                          setGlobalSearchQuery("");
                        }}
                        className="block px-3.5 py-2.5 hover:bg-[var(--bg-surface-container)] transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold truncate">{res.title}</span>
                          <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-[var(--radius-sm)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] text-[var(--text-muted)] shrink-0">
                            {res.entityType.replace("_", " ")}
                          </span>
                        </div>
                        <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                          {res.subtitle}
                          {res.organizationName && res.entityType !== "ORGANIZATION"
                            ? ` · ${res.organizationName}`
                            : ""}
                          {res.branchName && res.entityType !== "BRANCH"
                            ? ` / ${res.branchName}`
                            : ""}
                        </p>
                      </Link>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {topMeta}
            {account && (
              <div ref={notifRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setNotifOpen((prev) => !prev);
                    setProfileMenuOpen(false);
                  }}
                  aria-label={`Notifications (${unreadCount} unread)`}
                  aria-expanded={notifOpen}
                  className="relative h-8 w-8 sm:h-auto sm:w-auto sm:p-1.5 inline-flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)]"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[var(--brand-primary)] text-[var(--brand-primary-ink)] font-mono-tabular text-[10px] font-bold flex items-center justify-center">
                      {unreadCount}
                    </span>
                  )}
                </button>
                {notifOpen && (
                  <NotificationsDropdown
                    notifications={notifications}
                    unreadCount={unreadCount}
                    onMarkAllRead={handleMarkAllRead}
                    onClose={() => setNotifOpen(false)}
                  />
                )}
              </div>
            )}

            {account ? (
              <div ref={profileRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setProfileMenuOpen((prev) => !prev);
                    setNotifOpen(false);
                  }}
                  aria-expanded={profileMenuOpen}
                  aria-label="Account menu"
                  className="inline-flex items-center gap-2 p-1 sm:px-2.5 sm:py-1 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] text-xs font-medium"
                >
                  <span className="w-6 h-6 sm:w-5 sm:h-5 rounded-full bg-[var(--brand-secondary)] text-[var(--bg-canvas)] flex items-center justify-center text-[10px] font-bold overflow-hidden">
                    {account.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={account.avatarUrl}
                        alt={account.fullName}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      getInitials(account.fullName)
                    )}
                  </span>
                  <span className="hidden lg:inline truncate max-w-[140px]">
                    {displayRoleLabel}
                  </span>
                  <ChevronDown className="hidden sm:inline w-3.5 h-3.5 text-[var(--text-muted)]" />
                </button>
                {profileMenuOpen && (
                  <div className="fixed right-3 top-[62px] w-60 sm:absolute sm:right-0 sm:top-full sm:mt-2 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-2 shadow-xl z-50 space-y-1 text-xs">
                    <div className="px-2.5 py-2 border-b border-[var(--border-subtle)]">
                      <p className="font-semibold truncate">{account.fullName}</p>
                      <p className="text-[11px] font-mono-tabular text-[var(--text-muted)] truncate">
                        {account.username} · {account.scopeType}
                      </p>
                    </div>
                    <Link
                      href="/profile"
                      onClick={() => setProfileMenuOpen(false)}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-[var(--radius-md)] hover:bg-[var(--bg-surface-container)]"
                    >
                      <UserCheck className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                      <span>Profile &amp; Security</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        void handleSignOut();
                      }}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-[var(--radius-md)] hover:bg-[var(--bg-surface-container)] text-left text-[var(--status-error)]"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div
                className="h-7 w-16 sm:w-28 rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] border border-[var(--border-subtle)] animate-pulse"
                aria-hidden="true"
              />
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
              title={isDark ? "Switch to Soft Ivory (Light)" : "Switch to Midnight (Dark)"}
              className="h-8 w-8 sm:h-auto sm:w-auto sm:p-1.5 inline-flex items-center justify-center rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-container)]"
            >
              {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1380px] mx-auto px-3 sm:px-8 py-4 sm:py-6 space-y-4 sm:space-y-6">
          {!account ? <PageLoadingState label="Loading workspace..." /> : children}
        </main>
      </div>
    </div>
  );
}

function NotificationsDropdown({
  notifications,
  unreadCount,
  onMarkAllRead,
  onClose,
}: {
  notifications: NotificationItemDto[];
  unreadCount: number;
  onMarkAllRead: (e: FormEvent) => Promise<void>;
  onClose: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-label="Notifications"
      className="fixed left-3 right-3 top-[62px] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 shadow-xl z-50 space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold">Notifications</span>
        <div className="flex items-center gap-2.5">
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={(e) => void onMarkAllRead(e)}
              className="text-[11px] underline text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Mark all read
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notifications"
            className="sm:hidden p-1 rounded-[var(--radius-sm)] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-container)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      {notifications.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)] py-2">No notifications yet.</p>
      ) : (
        <div className="max-h-72 overflow-y-auto space-y-1.5">
          {notifications.map((n) => (
            <div
              key={n.id}
              className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)] p-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold truncate">{n.title}</p>
                {!n.readAt && (
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--brand-primary)] shrink-0" />
                )}
              </div>
              <p className="text-[var(--text-muted)] mt-0.5 leading-snug">{n.body}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

const SIDEBAR_SKELETON_GROUPS = [
  { groupWidth: "w-20", rowWidths: ["w-24", "w-28", "w-32"] },
  { groupWidth: "w-16", rowWidths: ["w-28", "w-24"] },
];

function SidebarNavSkeleton({ collapsed }: { collapsed: boolean }) {
  return (
    <div className="space-y-5" role="status" aria-label="Loading navigation">
      {SIDEBAR_SKELETON_GROUPS.map((section, groupIdx) => (
        <div key={groupIdx} className="flex flex-col gap-1.5">
          {!collapsed && (
            <div
              className={`mx-2.5 mb-0.5 h-2.5 ${section.groupWidth} rounded bg-[var(--bg-surface-container)] animate-pulse`}
              aria-hidden="true"
            />
          )}
          {section.rowWidths.map((widthClass, rowIdx) => (
            <div key={rowIdx} className="flex items-center gap-2.5 px-2.5 py-2">
              <span
                className="h-4 w-4 rounded bg-[var(--bg-surface-container)] animate-pulse shrink-0"
                aria-hidden="true"
              />
              {!collapsed && (
                <span
                  className={`h-3 ${widthClass} rounded bg-[var(--bg-surface-container)] animate-pulse`}
                  aria-hidden="true"
                />
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function SidebarFooterSkeleton({ collapsed }: { collapsed: boolean }) {
  return (
    <div className="p-3 border-t border-[var(--border-subtle)] space-y-2 shrink-0" aria-hidden="true">
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-full bg-[var(--bg-surface-container)] animate-pulse shrink-0" />
        {!collapsed && (
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="h-3 w-24 rounded bg-[var(--bg-surface-container)] animate-pulse" />
            <div className="h-2.5 w-32 rounded bg-[var(--bg-surface-container)] animate-pulse" />
          </div>
        )}
      </div>
      {!collapsed && (
        <div className="h-7 w-full rounded-[var(--radius-md)] bg-[var(--bg-surface-container)] animate-pulse" />
      )}
    </div>
  );
}
