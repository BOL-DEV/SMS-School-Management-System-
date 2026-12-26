"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AuthAccountDto } from "@bolxolve/contracts";
import { BookOpen, CheckCircle2, ClipboardCheck, UserCheck } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import {
  InlineLoadingState,
  PageHeader,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
} from "@/components/ui/stitch-primitives";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { useFeedback } from "@/components/ui/toast";
import { type TeacherWorkspaceDto } from "@/components/teacher/teacher-types";
import {
  buildTeacherWorkspaceApiPath,
  TeacherSessionSwitcher,
} from "@/components/teacher/session-switcher";

function formatRequestSubjectLabel(name: string, code: string): string {
  const normalizedName = name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  const normalizedCode = code.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  if (!normalizedCode || normalizedCode === normalizedName) {
    return name;
  }
  return `${name} (${code})`;
}

export default function TeacherAssignmentsPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AuthAccountDto | null>(null);
  const [workspace, setWorkspace] = useState<TeacherWorkspaceDto | null>(null);
  const [selectedSessionId, setSelectedSessionId] = useState("");
  const selectedSessionRef = useRef("");
  selectedSessionRef.current = selectedSessionId;
  const [reqClassSubjectId, setReqClassSubjectId] = useState("");
  const [reqMessage, setReqMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const { setError, setNotice } = useFeedback();

  const refreshData = useCallback(
    async (sessionOverride?: string) => {
      const sid = sessionOverride !== undefined ? sessionOverride : selectedSessionRef.current;
      const ws = await apiFetch<TeacherWorkspaceDto>(
        buildTeacherWorkspaceApiPath(sid || undefined),
      );
      setWorkspace(ws);
      const resolvedSid = ws.activeSession?.id ?? "";
      selectedSessionRef.current = resolvedSid;
      setSelectedSessionId(resolvedSid);
    },
    [],
  );

  const handleSessionChange = async (nextSessionId: string) => {
    selectedSessionRef.current = nextSessionId;
    setSelectedSessionId(nextSessionId);
    setReqClassSubjectId("");
    setLoading(true);
    try {
      await refreshData(nextSessionId);
    } catch (err) {
      if (err instanceof ApiClientError) setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    const urlSessionId =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("sessionId") ?? ""
        : "";
    apiFetch<{ account: AuthAccountDto }>("/api/v1/auth/me")
      .then(async (res) => {
        if (!active) return;
        setAccount(res.account);
        await refreshData(urlSessionId || undefined);
        if (active) setLoading(false);
      })
      .catch(() => {
        if (active) router.replace("/login");
      });
    return () => {
      active = false;
    };
  }, [router, refreshData]);

  const handleSubmitRequest = async (e: FormEvent) => {
    e.preventDefault();
    if (!reqClassSubjectId) return;
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch("/api/v1/teachers/teaching-requests", {
        method: "POST",
        body: JSON.stringify({
          classSubjectId: reqClassSubjectId,
          requestMessage: reqMessage || undefined,
        }),
      });
      setReqClassSubjectId("");
      setReqMessage("");
      setNotice("Subject teaching request submitted to Class Teacher.");
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to submit request");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewRequest = async (id: string, decision: "APPROVED" | "REJECTED") => {
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/v1/teachers/teaching-requests/${id}/review`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      setNotice(`Teaching request ${decision.toLowerCase()}.`);
      await refreshData();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Review failed");
    }
  };

  const isHistoricalSession = Boolean(workspace?.isHistoricalSession);
  const isSubjectTeacherMode = workspace
    ? workspace.branchSettings.resultEntryMode !== "CLASS_TEACHER"
    : account?.branchResultEntryMode !== "CLASS_TEACHER";

  const hasClassTeacherAssignment =
    (workspace?.profile.classTeacherAssignments.length ?? 0) > 0;
  const requestableSubjects = workspace?.requestableClassSubjects ?? [];

  return (
    <AppShell activeNav="teacher-assignments" account={account}>
      <PageHeader
        breadcrumbs={[account?.branchName ?? "Branch", "Teacher Workspace", "Assignments"]}
        title={isSubjectTeacherMode ? "Assignments & Teaching Requests" : "Class Teacher Assignments"}
        subtitle={
          isHistoricalSession
            ? `Viewing your assignments for completed session ${workspace?.activeSession?.name ?? ""} (read-only).`
            : isSubjectTeacherMode
              ? "View your approved Class Teacher and Subject Teacher responsibilities, and manage Subject Teaching Assignment requests."
              : "View your assigned Class Teacher responsibilities by academic session."
        }
        actions={
          workspace ? (
            <TeacherSessionSwitcher
              workspace={workspace}
              selectedSessionId={selectedSessionId}
              onSessionChange={(sid) => void handleSessionChange(sid)}
            />
          ) : undefined
        }
      />

      {loading ? (
        <InlineLoadingState label="Loading assignments..." />
      ) : workspace ? (
        (() => {
          const showClassAssignments = !isSubjectTeacherMode || hasClassTeacherAssignment;
          const showIncomingQueue =
            isSubjectTeacherMode && !isHistoricalSession && hasClassTeacherAssignment;
          const showRequestForm = isSubjectTeacherMode && !isHistoricalSession;
          const hasLeftColumn = showClassAssignments || showIncomingQueue || showRequestForm;

          return (
            <div
              className={`grid grid-cols-1 ${
                isSubjectTeacherMode && hasLeftColumn ? "lg:grid-cols-2" : ""
              } gap-6 items-start`}
            >
              {hasLeftColumn && (
                <div className="space-y-6">
                  {showClassAssignments && (
                    <SectionCard
                      title={`Class Teacher Assignments (${workspace.profile.classTeacherAssignments.length})`}
                      description="Approved class oversight scope."
                      actions={<UserCheck className="w-4 h-4 text-[var(--text-muted)]" />}
                    >
                      {workspace.profile.classTeacherAssignments.length === 0 ? (
                        <p className="text-xs text-[var(--text-muted)]">
                          No active Class Teacher assignments.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {workspace.profile.classTeacherAssignments.map((cta) => (
                            <div
                              key={cta.id}
                              className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 flex items-center justify-between text-xs"
                            >
                              <div>
                                <p className="font-semibold text-sm">{cta.schoolClass.name}</p>
                                <p className="text-[var(--text-muted)] font-mono-tabular">
                                  {cta.academicSession.name}
                                </p>
                              </div>
                              <StatusBadge
                                status={isHistoricalSession ? "COMPLETED" : "ACTIVE"}
                                dot
                              >
                                {isHistoricalSession ? "Completed" : "Active"}
                              </StatusBadge>
                            </div>
                          ))}
                        </div>
                      )}
                    </SectionCard>
                  )}

                  {showIncomingQueue && (
                    <SectionCard
                      title={`Incoming Class Teacher Review Queue (${workspace.incomingRequests.length})`}
                      description="Subject Teacher allocation requests targeting classes you oversee."
                      actions={<ClipboardCheck className="w-4 h-4 text-[var(--text-muted)]" />}
                    >
                      {workspace.incomingRequests.length === 0 ? (
                        <p className="text-xs text-[var(--text-muted)]">
                          No pending requests to review.
                        </p>
                      ) : (
                        <div className="space-y-3">
                          {workspace.incomingRequests.map((reqItem) => (
                            <div
                              key={reqItem.id}
                              className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/60 p-4 space-y-2.5 text-xs"
                            >
                              <div>
                                <p className="font-semibold text-sm">
                                  {reqItem.teacherProfile.account.fullName}
                                </p>
                                <p className="text-[var(--text-muted)] mt-0.5">
                                  Requesting: {reqItem.classSubject.schoolClass.name}{" "}
                                  {reqItem.classSubject.subject.name}
                                </p>
                                {reqItem.requestMessage && (
                                  <p className="mt-1 italic text-[var(--text-muted)]">
                                    “{reqItem.requestMessage}”
                                  </p>
                                )}
                              </div>
                              <div className="flex gap-2">
                                <PrimaryButton
                                  type="button"
                                  onClick={() => void handleReviewRequest(reqItem.id, "APPROVED")}
                                  className="py-1.5 px-3"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Approve</span>
                                </PrimaryButton>
                                <SecondaryButton
                                  type="button"
                                  onClick={() => void handleReviewRequest(reqItem.id, "REJECTED")}
                                  className="py-1.5 px-3"
                                >
                                  Reject
                                </SecondaryButton>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </SectionCard>
                  )}

                  {showRequestForm && (
                    <SectionCard
                      title="Request Subject Allocation"
                      description="Request an unassigned subject from any class in the active session."
                    >
                      <form onSubmit={handleSubmitRequest} className="space-y-3">
                        <select
                          required
                          disabled={requestableSubjects.length === 0}
                          value={reqClassSubjectId}
                          onChange={(e) => setReqClassSubjectId(e.target.value)}
                          className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm disabled:opacity-60"
                        >
                          <option value="">
                            {requestableSubjects.length === 0
                              ? "No unassigned subjects available"
                              : "Select class & subject..."}
                          </option>
                          {requestableSubjects.map((cs) => (
                            <option key={cs.id} value={cs.id}>
                              {cs.schoolClass.name} ·{" "}
                              {formatRequestSubjectLabel(cs.subject.name, cs.subject.code)}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          disabled={requestableSubjects.length === 0}
                          value={reqMessage}
                          onChange={(e) => setReqMessage(e.target.value)}
                          placeholder="Optional note for Class Teacher"
                          className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm disabled:opacity-60"
                        />
                        <PrimaryButton
                          type="submit"
                          disabled={submitting || !reqClassSubjectId || requestableSubjects.length === 0}
                        >
                          {submitting ? "Submitting..." : "Submit Teaching Request"}
                        </PrimaryButton>
                      </form>

                      {workspace.profile.teachingAssignmentRequests.length > 0 && (
                        <div className="mt-5 pt-4 border-t border-[var(--border-subtle)] space-y-2">
                          <p className="text-xs font-semibold text-[var(--text-muted)]">
                            My Submitted Requests
                          </p>
                          {workspace.profile.teachingAssignmentRequests.map((req) => (
                            <div
                              key={req.id}
                              className="flex items-center justify-between text-xs py-1.5 border-b border-[var(--border-subtle)] last:border-b-0"
                            >
                              <span>
                                {req.classSubject.schoolClass.name} ·{" "}
                                {req.classSubject.subject.name}
                              </span>
                              <StatusBadge status={req.status}>{req.status}</StatusBadge>
                            </div>
                          ))}
                        </div>
                      )}
                    </SectionCard>
                  )}
                </div>
              )}

              {isSubjectTeacherMode && (
                <SectionCard
                  title={`Subject Teacher Assignments (${workspace.profile.teachingAssignments.length})`}
                  description="Approved subject teaching allocations (read-only)."
                  actions={<BookOpen className="w-4 h-4 text-[var(--text-muted)]" />}
                >
                  {workspace.profile.teachingAssignments.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)]">
                      No active Subject Teacher assignments.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {workspace.profile.teachingAssignments.map((ta) => (
                        <div
                          key={ta.id}
                          className="p-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-container)]/50 flex items-center justify-between text-xs"
                        >
                          <div>
                            <p className="font-semibold text-sm">{ta.classSubject.subject.name}</p>
                            <p className="text-[var(--text-muted)]">
                              {ta.classSubject.schoolClass.name}
                              {ta.classSubject.subject.code &&
                              ta.classSubject.subject.code.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_") !==
                                ta.classSubject.subject.name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_")
                                ? ` (${ta.classSubject.subject.code})`
                                : ""}
                            </p>
                          </div>
                          <StatusBadge
                            status={isHistoricalSession ? "COMPLETED" : "ACTIVE"}
                            dot
                          >
                            {isHistoricalSession ? "Completed" : "Approved"}
                          </StatusBadge>
                        </div>
                      ))}
                    </div>
                  )}
                </SectionCard>
              )}
            </div>
          );
        })()
      ) : null}
    </AppShell>
  );
}
