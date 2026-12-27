export interface ClassProgressionNode {
  id: string;
  name: string;
  displayOrder?: number | null;
  isGraduatingClass?: boolean;
  allowNextClassPromotion?: boolean;
  defaultNextClassId?: string | null;
}

export type NextClassResolutionSource =
  | "TERMINAL"
  | "CONFIGURED"
  | "NAME_MATCH"
  | "HIERARCHY"
  | "NONE";

export interface NextClassResolution {
  nextClassId: string;
  nextClassName: string | null;
  source: NextClassResolutionSource;
}

/**
 * Sorts classes by explicit branch drag-and-drop `displayOrder` first,
 * falling back to natural name ordering (`JSS 1`, `JSS 2`, ..., `SS 1`).
 */
export function sortClassesByHierarchy<
  T extends Pick<ClassProgressionNode, "id" | "name" | "displayOrder">,
>(classes: readonly T[]): T[] {
  return [...classes].sort((a, b) => {
    const aOrder = a.displayOrder ?? null;
    const bOrder = b.displayOrder ?? null;
    if (aOrder !== null && bOrder !== null) {
      if (aOrder !== bOrder) return aOrder - bOrder;
    } else if (aOrder !== null) {
      return -1;
    } else if (bOrder !== null) {
      return 1;
    }
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  });
}

const LEVEL_PREFIX_REGEX =
  /^(PRE[-\s]*NURSERY|NURSERY|NUR|KINDERGARTEN|KG|RECEPTION|CRECHE|PRIMARY|PRY|PRI|BASIC|GRADE|YEAR|YR|JSS|JS|SSS|SS)\s*(\d+)(?:\s+(.*))?$/i;

function normalizePrefixGroup(rawPrefix: string): string {
  const upper = rawPrefix.trim().toUpperCase().replace(/\s+/g, " ");
  if (upper === "PRY" || upper === "PRI" || upper === "PRIMARY") return "PRIMARY";
  if (upper === "NUR" || upper === "NURSERY") return "NURSERY";
  if (upper === "KG" || upper === "KINDERGARTEN") return "KG";
  if (upper === "YR" || upper === "YEAR") return "YEAR";
  if (upper === "JS" || upper === "JSS") return "JSS";
  if (upper === "SS" || upper === "SSS") return "SS";
  return upper;
}

function parseClassLevel(name: string): {
  prefixGroup: string;
  level: number;
  suffix: string;
} | null {
  const match = name.trim().match(LEVEL_PREFIX_REGEX);
  if (!match) return null;
  return {
    prefixGroup: normalizePrefixGroup(match[1]),
    level: Number(match[2]),
    suffix: (match[3] ?? "").trim().toUpperCase().replace(/\s+/g, " "),
  };
}

function matchNextClassByNameAndStream(
  sourceClass: ClassProgressionNode,
  candidates: readonly ClassProgressionNode[],
): ClassProgressionNode | null {
  const parsed = parseClassLevel(sourceClass.name);
  if (!parsed) return null;

  const targetCandidates: Array<{ prefixGroup: string; level: number; suffix: string }> = [
    { prefixGroup: parsed.prefixGroup, level: parsed.level + 1, suffix: parsed.suffix },
  ];
  if (parsed.prefixGroup === "PRIMARY" && parsed.level === 6) {
    targetCandidates.push({ prefixGroup: "JSS", level: 1, suffix: parsed.suffix });
  } else if (parsed.prefixGroup === "JSS" && parsed.level === 3) {
    targetCandidates.push({ prefixGroup: "SS", level: 1, suffix: parsed.suffix });
  } else if (parsed.prefixGroup === "NURSERY" && parsed.level === 2) {
    targetCandidates.push({ prefixGroup: "PRIMARY", level: 1, suffix: parsed.suffix });
    targetCandidates.push({ prefixGroup: "BASIC", level: 1, suffix: parsed.suffix });
  } else if (parsed.prefixGroup === "KG" && parsed.level === 2) {
    targetCandidates.push({ prefixGroup: "PRIMARY", level: 1, suffix: parsed.suffix });
    targetCandidates.push({ prefixGroup: "BASIC", level: 1, suffix: parsed.suffix });
  }

  for (const target of targetCandidates) {
    // 1. Prefer exact prefix + next level + matching stream/arm suffix (e.g. JSS1 Diamond -> JSS2 Diamond)
    const exactWithSuffix = candidates.find((c) => {
      if (c.id === sourceClass.id) return false;
      const cp = parseClassLevel(c.name);
      return (
        cp &&
        cp.prefixGroup === target.prefixGroup &&
        cp.level === target.level &&
        cp.suffix === target.suffix
      );
    });
    if (exactWithSuffix) return exactWithSuffix;

    // 2. Fallback to exact prefix + next level without suffix (e.g. JSS1 Diamond -> JSS2)
    if (target.suffix) {
      const exactNoSuffix = candidates.find((c) => {
        if (c.id === sourceClass.id) return false;
        const cp = parseClassLevel(c.name);
        return (
          cp &&
          cp.prefixGroup === target.prefixGroup &&
          cp.level === target.level &&
          cp.suffix === ""
        );
      });
      if (exactNoSuffix) return exactNoSuffix;
    }
  }

  return null;
}

/**
 * 3-tier resolution for a class's default promotion destination:
 * 1. Explicit `defaultNextClassId` configured by the branch.
 * 2. Smart level + stream suffix matching (handles `JSS1 Diamond -> JSS2 Diamond`, `Basic 1 -> Basic 2`, etc.).
 * 3. Next class in the branch's `displayOrder` drag-and-drop hierarchy (works for arbitrary class names).
 */
export function resolveNextClassInfo(
  sourceClass: ClassProgressionNode,
  allClasses: readonly ClassProgressionNode[],
): NextClassResolution {
  const isTerminalGraduating =
    Boolean(sourceClass.isGraduatingClass) && !Boolean(sourceClass.allowNextClassPromotion);
  if (isTerminalGraduating) {
    return { nextClassId: "", nextClassName: null, source: "TERMINAL" };
  }

  if (sourceClass.defaultNextClassId) {
    const configured = allClasses.find(
      (c) => c.id === sourceClass.defaultNextClassId && c.id !== sourceClass.id,
    );
    if (configured) {
      return {
        nextClassId: configured.id,
        nextClassName: configured.name,
        source: "CONFIGURED",
      };
    }
  }

  const ordered = sortClassesByHierarchy(allClasses);
  const nameMatched = matchNextClassByNameAndStream(sourceClass, ordered);
  if (nameMatched) {
    return {
      nextClassId: nameMatched.id,
      nextClassName: nameMatched.name,
      source: "NAME_MATCH",
    };
  }

  const idx = ordered.findIndex((c) => c.id === sourceClass.id);
  if (idx >= 0 && idx + 1 < ordered.length) {
    const nextInOrder = ordered[idx + 1];
    return {
      nextClassId: nextInOrder.id,
      nextClassName: nextInOrder.name,
      source: "HIERARCHY",
    };
  }

  return { nextClassId: "", nextClassName: null, source: "NONE" };
}

export function resolveNextClassId(
  sourceClass: ClassProgressionNode,
  allClasses: readonly ClassProgressionNode[],
): string {
  return resolveNextClassInfo(sourceClass, allClasses).nextClassId;
}

