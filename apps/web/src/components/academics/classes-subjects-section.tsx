"use client";

import { useEffect, useMemo, useState, type DragEvent, type FormEvent } from "react";
import { BookOpen, Plus, Search, X } from "lucide-react";
import { resolveNextClassInfo, sortClassesByHierarchy } from "@bolxolve/utils";
import {
  EmptyState,
  ModalDialog,
  PrimaryButton,
  SectionCard,
  SecondaryButton,
  StatusBadge,
  TablePagination,
  usePagination,
} from "@/components/ui/stitch-primitives";

export interface ClassesSubjectsSessionItem {
  id: string;
  name: string;
  status: string;
}

export interface ClassesSubjectsClassItem {
  id: string;
  name: string;
  code: string;
  displayOrder: number | null;
  isGraduatingClass?: boolean;
  allowNextClassPromotion?: boolean;
  defaultNextClassId?: string | null;
  arms: Array<{ id: string; name: string }>;
  classSubjects: Array<{
    id: string;
    subject: { id: string; name: string; code: string };
    academicSession: { id: string; name: string };
  }>;
}

interface ClassesSubjectsSectionProps {
  titlePrefix?: string;
  description?: string;
  emptyDescription?: string;
  schoolClasses: ClassesSubjectsClassItem[];
  academicSessions: ClassesSubjectsSessionItem[];
  canManageAcademics?: boolean;
  canManageSubjects?: boolean;
  onOpenCreateClass: () => void;
  onOpenAddSubject: (classId?: string) => void;
  onRemoveClassSubject: (
    classSubjectId: string,
    subjectName: string,
    className: string,
  ) => Promise<void> | void;
  onUpdateSubject?: (subjectId: string, name: string) => Promise<void>;
  onEditClass?: (cls: ClassesSubjectsClassItem) => void;
  onDeleteClass?: (cls: ClassesSubjectsClassItem) => Promise<void> | void;
  onReorderClasses?: (orderedClassIds: string[]) => Promise<void>;
}

/**
 * Shared Classes & Subjects table card with drag-and-drop row reordering,
 * session filtering, and single-row inline action controls.
 */
export function ClassesSubjectsSection({
  titlePrefix = "Classes & Subjects",
  description = "Direct named classes and the subjects offered under each class.",
  emptyDescription = "Create named classes for this branch, then add subjects directly under each class.",
  schoolClasses,
  academicSessions,
  canManageAcademics = true,
  canManageSubjects = true,
  onOpenCreateClass,
  onOpenAddSubject,
  onRemoveClassSubject,
  onUpdateSubject,
  onEditClass,
  onDeleteClass,
  onReorderClasses,
}: ClassesSubjectsSectionProps) {
  const [classSearch, setClassSearch] = useState("");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const [optimisticOrderIds, setOptimisticOrderIds] = useState<string[] | null>(null);
  const [deleteClassTarget, setDeleteClassTarget] = useState<ClassesSubjectsClassItem | null>(null);
  const [deleteClassBusy, setDeleteClassBusy] = useState(false);

  const [selectedSubject, setSelectedSubject] = useState<{
    classSubjectId: string;
    subjectId: string;
    subjectName: string;
    className: string;
    sessionName: string;
  } | null>(null);
  const [editSubjectName, setEditSubjectName] = useState("");
  const [subjectActionBusy, setSubjectActionBusy] = useState(false);

  const activeSession = useMemo(
    () => academicSessions.find((s) => s.status === "ACTIVE") ?? null,
    [academicSessions],
  );
  const [sessionFilter, setSessionFilter] = useState<string>("__INIT__");

  useEffect(() => {
    setOptimisticOrderIds(null);
  }, [schoolClasses]);

  const resolvedSessionFilter = useMemo(() => {
    if (academicSessions.length === 0) return "ALL";
    if (sessionFilter === "__INIT__") {
      return activeSession?.id ?? "ALL";
    }
    if (sessionFilter !== "ALL" && !academicSessions.some((s) => s.id === sessionFilter)) {
      return activeSession?.id ?? "ALL";
    }
    return sessionFilter;
  }, [academicSessions, activeSession, sessionFilter]);

  useEffect(() => {
    if (sessionFilter === "__INIT__" && academicSessions.length > 0 && activeSession) {
      setSessionFilter(activeSession.id);
    }
  }, [academicSessions.length, activeSession, sessionFilter]);

  const orderedClasses = useMemo(() => {
    const baseSorted = sortClassesByHierarchy(schoolClasses);
    if (!optimisticOrderIds) return baseSorted;
    const rank = new Map(optimisticOrderIds.map((id, idx) => [id, idx]));
    return [...baseSorted].sort((a, b) => {
      const ra = rank.get(a.id);
      const rb = rank.get(b.id);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return sortClassesByHierarchy([a, b])[0].id === a.id ? -1 : 1;
    });
  }, [schoolClasses, optimisticOrderIds]);

  const filteredClasses = useMemo(() => {
    const q = classSearch.trim().toLowerCase();
    return orderedClasses.filter((cl) => {
      if (!q) return true;
      return (
        cl.name.toLowerCase().includes(q) ||
        cl.classSubjects.some(
          (cs) =>
            (resolvedSessionFilter === "ALL" ||
              cs.academicSession.id === resolvedSessionFilter) &&
            cs.subject.name.toLowerCase().includes(q),
        )
      );
    });
  }, [orderedClasses, classSearch, resolvedSessionFilter]);

  const pagination = usePagination(filteredClasses, 10);
  const canReorder = Boolean(canManageAcademics && onReorderClasses && !savingOrder);

  const handleDragStart = (e: DragEvent<HTMLTableRowElement>, classId: string) => {
    if (!canReorder) return;
    setDraggingId(classId);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", classId);
  };

  const handleDragOver = (e: DragEvent<HTMLTableRowElement>, targetId: string) => {
    if (!canReorder || !draggingId || draggingId === targetId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverId !== targetId) setDragOverId(targetId);
  };

  const handleDrop = async (e: DragEvent<HTMLTableRowElement>, targetId: string) => {
    e.preventDefault();
    const sourceId = draggingId || e.dataTransfer.getData("text/plain");
    setDraggingId(null);
    setDragOverId(null);
    if (!canReorder || !sourceId || sourceId === targetId || !onReorderClasses) return;

    const currentIds = orderedClasses.map((c) => c.id);
    const fromIdx = currentIds.indexOf(sourceId);
    const toIdx = currentIds.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1 || fromIdx === toIdx) return;

    const nextIds = [...currentIds];
    const [moved] = nextIds.splice(fromIdx, 1);
    nextIds.splice(toIdx, 0, moved);

    setOptimisticOrderIds(nextIds);
    setSavingOrder(true);
    try {
      await onReorderClasses(nextIds);
    } catch {
      setOptimisticOrderIds(null);
    } finally {
      setSavingOrder(false);
    }
  };

  const handleDragEnd = () => {
    setDraggingId(null);
    setDragOverId(null);
  };

  return (
    <SectionCard
      title={`${titlePrefix} (${filteredClasses.length})`}
      description={description}
      noPadding
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-44 sm:w-48">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={classSearch}
              onChange={(e) => setClassSearch(e.target.value)}
              placeholder="Search class or subject..."
              className="w-full pl-8 pr-3 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
            />
          </div>
          {academicSessions.length > 0 && (
            <select
              aria-label="Filter subjects by academic session"
              value={resolvedSessionFilter}
              onChange={(e) => setSessionFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-xs"
            >
              {academicSessions.map((ses) => (
                <option key={ses.id} value={ses.id}>
                  {ses.name} {ses.status === "ACTIVE" ? "(Active)" : `(${ses.status})`}
                </option>
              ))}
              <option value="ALL">All Sessions</option>
            </select>
          )}
          {canManageSubjects && (
            <SecondaryButton
              type="button"
              disabled={schoolClasses.length === 0 || academicSessions.length === 0}
              disabledReason={
                schoolClasses.length === 0 && academicSessions.length === 0
                  ? "Create a class and an academic session & term first."
                  : schoolClasses.length === 0
                    ? "Create a class first before adding subjects."
                    : academicSessions.length === 0
                      ? "Create a session and term first."
                      : undefined
              }
              onClick={() => onOpenAddSubject()}
              className="py-1.5 px-3 text-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Subject</span>
            </SecondaryButton>
          )}
          {canManageAcademics && (
            <PrimaryButton
              type="button"
              onClick={onOpenCreateClass}
              className="py-1.5 px-3 text-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create Class</span>
            </PrimaryButton>
          )}
        </div>
      }
    >
      {filteredClasses.length === 0 ? (
        <div className="p-6">
          <EmptyState
            icon={<BookOpen className="w-5 h-5" />}
            title="No classes configured"
            description={emptyDescription}
          />
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[var(--bg-surface-container)] border-b border-[var(--border-subtle)] uppercase text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-3 w-[1%] whitespace-nowrap">Class</th>
                  <th className="px-4 py-3">Subjects Offered</th>
                  <th className="px-5 py-3 w-[1%] whitespace-nowrap text-right">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {pagination.paginatedItems.map((cl) => {
                  const visibleSubjects = cl.classSubjects
                    .filter(
                      (cs) =>
                        resolvedSessionFilter === "ALL" ||
                        cs.academicSession.id === resolvedSessionFilter,
                    )
                    .sort((a, b) => a.subject.name.localeCompare(b.subject.name));

                  const isDragging = draggingId === cl.id;
                  const isDragOver = dragOverId === cl.id && draggingId && draggingId !== cl.id;
                  const draggingIndex = draggingId
                    ? orderedClasses.findIndex((item) => item.id === draggingId)
                    : -1;
                  const targetIndex = orderedClasses.findIndex((item) => item.id === cl.id);
                  const dropPositionClass = isDragOver
                    ? draggingIndex !== -1 && draggingIndex < targetIndex
                      ? "shadow-[inset_0_-2px_0_0_var(--brand-primary)]"
                      : "shadow-[inset_0_2px_0_0_var(--brand-primary)]"
                    : "";

                  return (
                    <tr
                      key={cl.id}
                      draggable={canReorder}
                      onDragStart={(e) => handleDragStart(e, cl.id)}
                      onDragOver={(e) => handleDragOver(e, cl.id)}
                      onDragLeave={() => {
                        if (dragOverId === cl.id) setDragOverId(null);
                      }}
                      onDrop={(e) => void handleDrop(e, cl.id)}
                      onDragEnd={handleDragEnd}
                      title={canReorder ? "Drag row to reorder" : undefined}
                      className={`hover:bg-[var(--bg-surface-container)]/35 transition-colors ${
                        canReorder ? "cursor-grab active:cursor-grabbing" : ""
                      } ${isDragging ? "opacity-45" : ""} ${dropPositionClass}`}
                    >
                      <td className="px-5 py-3.5 align-top whitespace-nowrap">
                        <p className="font-semibold text-sm">{cl.name}</p>
                        {(() => {
                          const nextInfo = resolveNextClassInfo(cl, orderedClasses);
                          if (nextInfo.source === "TERMINAL") {
                            return (
                              <p className="text-[11px] text-[var(--text-muted)] font-normal mt-0.5">
                                Graduating class
                              </p>
                            );
                          }
                          if (nextInfo.nextClassName) {
                            return (
                              <p className="text-[11px] text-[var(--text-muted)] font-normal mt-0.5">
                                → {nextInfo.nextClassName}
                                {nextInfo.source === "CONFIGURED" ? " (Configured)" : ""}
                              </p>
                            );
                          }
                          return null;
                        })()}
                      </td>
                      <td className="px-4 py-3.5 align-top">
                        {visibleSubjects.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {visibleSubjects.map((cs) => (
                              <StatusBadge
                                key={cs.id}
                                tone="info"
                                className={
                                  canManageSubjects
                                    ? "cursor-pointer hover:brightness-110 transition [&_*]:cursor-pointer"
                                    : undefined
                                }
                              >
                                {canManageSubjects ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedSubject({
                                        classSubjectId: cs.id,
                                        subjectId: cs.subject.id,
                                        subjectName: cs.subject.name,
                                        className: cl.name,
                                        sessionName: cs.academicSession.name,
                                      });
                                      setEditSubjectName(cs.subject.name);
                                    }}
                                    title={`Click to edit or remove ${cs.subject.name}`}
                                    className="text-left focus:outline-none cursor-pointer"
                                  >
                                    {resolvedSessionFilter === "ALL"
                                      ? `${cs.subject.name} · ${cs.academicSession.name}`
                                      : cs.subject.name}
                                  </button>
                                ) : (
                                  <span>
                                    {resolvedSessionFilter === "ALL"
                                      ? `${cs.subject.name} · ${cs.academicSession.name}`
                                      : cs.subject.name}
                                  </span>
                                )}
                                {canManageSubjects && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void onRemoveClassSubject(cs.id, cs.subject.name, cl.name)
                                    }
                                    title={`Remove ${cs.subject.name} from ${cl.name}`}
                                    aria-label={`Remove ${cs.subject.name} from ${cl.name}`}
                                    className="ml-1 inline-flex items-center justify-center rounded-full hover:bg-black/15 dark:hover:bg-white/15 p-0.5 cursor-pointer"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                )}
                              </StatusBadge>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[var(--text-muted)]">
                            {cl.classSubjects.length > 0
                              ? "No subjects in selected session"
                              : "No subjects added yet"}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap align-top">
                        <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
                          {canManageAcademics && onEditClass && (
                            <SecondaryButton
                              type="button"
                              onClick={() => onEditClass(cl)}
                              className="py-1 px-2.5 text-[11px] whitespace-nowrap"
                            >
                              Edit
                            </SecondaryButton>
                          )}
                          {canManageAcademics && onDeleteClass && (
                            <SecondaryButton
                              type="button"
                              onClick={() => setDeleteClassTarget(cl)}
                              className="py-1 px-2.5 text-[11px] whitespace-nowrap text-[var(--status-error)] hover:border-[var(--status-error)]/40"
                            >
                              Delete
                            </SecondaryButton>
                          )}
                          {canManageSubjects && (
                            <SecondaryButton
                              type="button"
                              disabled={academicSessions.length === 0}
                              disabledReason="Create a session and term first."
                              onClick={() => onOpenAddSubject(cl.id)}
                              className="py-1 px-2.5 text-[11px] whitespace-nowrap"
                            >
                              + Add Subject
                            </SecondaryButton>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <TablePagination
            page={pagination.page}
            pageSize={pagination.pageSize}
            totalItems={pagination.totalItems}
            totalPages={pagination.totalPages}
            startItem={pagination.startItem}
            endItem={pagination.endItem}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
          />
        </>
      )}

      <ModalDialog
        open={Boolean(selectedSubject)}
        onClose={() => {
          if (!subjectActionBusy) setSelectedSubject(null);
        }}
        title={selectedSubject?.subjectName ?? "Manage Subject"}
        subtitle={
          selectedSubject
            ? `${selectedSubject.className} · ${selectedSubject.sessionName}`
            : undefined
        }
      >
        {selectedSubject && (
          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              if (!onUpdateSubject) return;
              const trimmed = editSubjectName.trim();
              if (!trimmed || trimmed === selectedSubject.subjectName.trim()) return;
              setSubjectActionBusy(true);
              try {
                await onUpdateSubject(selectedSubject.subjectId, trimmed);
                setSelectedSubject(null);
              } finally {
                setSubjectActionBusy(false);
              }
            }}
            className="space-y-4 text-xs"
          >
            {onUpdateSubject && (
              <div className="space-y-1.5">
                <label className="font-semibold block">Subject Name</label>
                <input
                  type="text"
                  required
                  value={editSubjectName}
                  onChange={(e) => setEditSubjectName(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-canvas)] text-sm"
                />
                <p className="text-[11px] text-[var(--text-muted)]">
                  Saving updates this subject name across classes offering it. Deleting removes it
                  from {selectedSubject.className} only.
                </p>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <SecondaryButton
                type="button"
                disabled={subjectActionBusy}
                onClick={async () => {
                  setSubjectActionBusy(true);
                  try {
                    await onRemoveClassSubject(
                      selectedSubject.classSubjectId,
                      selectedSubject.subjectName,
                      selectedSubject.className,
                    );
                    setSelectedSubject(null);
                  } finally {
                    setSubjectActionBusy(false);
                  }
                }}
                className="text-[var(--status-error)] hover:border-[var(--status-error)]/40"
              >
                Remove from {selectedSubject.className}
              </SecondaryButton>
              <div className="flex items-center gap-2 ml-auto">
                <SecondaryButton
                  type="button"
                  disabled={subjectActionBusy}
                  onClick={() => setSelectedSubject(null)}
                >
                  Cancel
                </SecondaryButton>
                {onUpdateSubject && (
                  <PrimaryButton
                    type="submit"
                    disabled={
                      subjectActionBusy ||
                      !editSubjectName.trim() ||
                      editSubjectName.trim() === selectedSubject.subjectName.trim()
                    }
                  >
                    {subjectActionBusy ? "Saving..." : "Save Changes"}
                  </PrimaryButton>
                )}
              </div>
            </div>
          </form>
        )}
      </ModalDialog>

      <ModalDialog
        open={Boolean(deleteClassTarget)}
        onClose={() => {
          if (!deleteClassBusy) setDeleteClassTarget(null);
        }}
        title="Delete Class"
        subtitle={deleteClassTarget?.name}
      >
        {deleteClassTarget && (
          <div className="space-y-4 text-xs">
            <p className="text-[var(--text-muted)] leading-relaxed">
              Delete <strong>{deleteClassTarget.name}</strong> ({deleteClassTarget.code})? Classes
              referenced by student placements, subjects, teacher assignments, or report records
              cannot be deleted.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <SecondaryButton
                type="button"
                disabled={deleteClassBusy}
                onClick={() => setDeleteClassTarget(null)}
              >
                Cancel
              </SecondaryButton>
              <PrimaryButton
                type="button"
                disabled={deleteClassBusy}
                onClick={async () => {
                  if (!onDeleteClass) return;
                  setDeleteClassBusy(true);
                  try {
                    await onDeleteClass(deleteClassTarget);
                    setDeleteClassTarget(null);
                  } finally {
                    setDeleteClassBusy(false);
                  }
                }}
              >
                {deleteClassBusy ? "Deleting..." : "Delete Class"}
              </PrimaryButton>
            </div>
          </div>
        )}
      </ModalDialog>
    </SectionCard>
  );
}
