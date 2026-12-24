export interface TermDateChainSession {
  startDate: string;
  terms?: ReadonlyArray<{
    sequenceNumber: number;
    endDate: string;
  }>;
}

/**
 * Resolves the default Start Date (`YYYY-MM-DD`) when creating the next term in a session:
 * - 1st term: defaults to the academic session's `startDate`.
 * - 2nd+ term: defaults to the latest existing term's `endDate`.
 */
export function resolveDefaultTermStartDate(
  session: TermDateChainSession | null | undefined,
): string {
  if (!session) return "";
  const terms = session.terms ?? [];
  if (terms.length === 0) {
    return session.startDate ? session.startDate.slice(0, 10) : "";
  }
  const latestTerm = [...terms].sort((a, b) => a.sequenceNumber - b.sequenceNumber).at(-1);
  return latestTerm?.endDate ? latestTerm.endDate.slice(0, 10) : session.startDate.slice(0, 10);
}

