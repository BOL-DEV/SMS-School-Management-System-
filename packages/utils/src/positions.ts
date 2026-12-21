export interface RankedPosition {
  position: number;
  total: number;
  ordinal: string;
  label: string;
}

export function formatOrdinalPosition(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

/**
 * Standard competition ranking (1, 1, 3) descending by score.
 */
export function computeCompetitionPositions(
  entries: Array<{ key: string; score: number }>,
): Map<string, RankedPosition> {
  const sorted = [...entries].sort((a, b) => b.score - a.score);
  const result = new Map<string, RankedPosition>();
  const total = sorted.length;
  let currentRank = 0;
  let prevScore: number | null = null;

  for (let i = 0; i < sorted.length; i += 1) {
    const item = sorted[i]!;
    if (prevScore === null || Math.abs(item.score - prevScore) > 1e-6) {
      currentRank = i + 1;
      prevScore = item.score;
    }
    const ordinal = formatOrdinalPosition(currentRank);
    result.set(item.key, {
      position: currentRank,
      total,
      ordinal,
      label: `${ordinal} of ${total}`,
    });
  }

  return result;
}
