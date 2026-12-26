"use client";

import type { TeacherWorkspaceDto } from "@/components/teacher/teacher-types";

export function buildTeacherWorkspaceApiPath(
  sessionId?: string | null,
  termId?: string | null,
): string {
  const params = new URLSearchParams();
  if (sessionId) params.set("academicSessionId", sessionId);
  if (termId) params.set("academicTermId", termId);
  const qs = params.toString();
  return qs ? `/api/v1/teachers/my-workspace?${qs}` : "/api/v1/teachers/my-workspace";
}

export function buildTeacherHref(
  basePath: string,
  sessionId?: string | null,
  branchActiveSessionId?: string | null,
  extra?: Record<string, string | null | undefined>,
): string {
  const params = new URLSearchParams();
  if (sessionId && sessionId !== branchActiveSessionId) {
    params.set("sessionId", sessionId);
  }
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      if (v) params.set(k, v);
    }
  }
  const qs = params.toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function formatSessionOptionLabel(
  s: NonNullable<TeacherWorkspaceDto["availableSessions"]>[number],
): string {
  const statusTag = s.status === "ACTIVE" ? "Active" : s.status === "COMPLETED" ? "Completed" : "Draft";
  const roles: string[] = [];
  if (s.classTeacherClasses.length > 0) {
    roles.push(s.classTeacherClasses.join(", "));
  }
  if (s.subjectCount > 0) {
    roles.push(`${s.subjectCount} subject${s.subjectCount === 1 ? "" : "s"}`);
  }
  return roles.length > 0 ? `${s.name} (${statusTag} · ${roles.join(" + ")})` : `${s.name} (${statusTag})`;
}

interface TeacherSessionSwitcherProps {
  workspace: TeacherWorkspaceDto | null;
  selectedSessionId: string;
  onSessionChange: (sessionId: string) => void;
  selectedTermId?: string;
  onTermChange?: (termId: string) => void;
  showTermSelector?: boolean;
}

export function TeacherSessionSwitcher({
  workspace,
  selectedSessionId,
  onSessionChange,
  selectedTermId,
  onTermChange,
  showTermSelector = false,
}: TeacherSessionSwitcherProps) {
  const sessions = workspace?.availableSessions ?? [];
  const terms = workspace?.activeSession?.terms ?? [];
  const activeValue = selectedSessionId || workspace?.activeSession?.id || sessions[0]?.id || "";
  const activeTermValue = selectedTermId || workspace?.activeTerm?.id || terms[0]?.id || "";

  if (sessions.length <= 1 && (!showTermSelector || terms.length <= 1)) {
    return null;
  }

  return (
    <>
      {sessions.length > 1 && (
        <select
          aria-label="Academic Session"
          value={activeValue}
          onChange={(e) => onSessionChange(e.target.value)}
          className="w-full sm:w-auto px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium"
        >
          {sessions.map((s) => (
            <option key={s.id} value={s.id}>
              {formatSessionOptionLabel(s)}
            </option>
          ))}
        </select>
      )}
      {showTermSelector && onTermChange && terms.length > 1 && (
        <select
          aria-label="Academic Term"
          value={activeTermValue}
          onChange={(e) => onTermChange(e.target.value)}
          className="w-full sm:w-auto px-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium"
        >
          {terms.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      )}
    </>
  );
}
