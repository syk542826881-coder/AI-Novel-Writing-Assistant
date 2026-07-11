import { prisma } from "../../../db/prisma";
import type { LlmTokenUsageSnapshot } from "../../../llm/usageTracking";

export const BOOK_ANALYSIS_BUDGET_EXCEEDED_CODE = "budget_exceeded";

export class BookAnalysisBudgetExceededError extends Error {
  constructor(
    readonly analysisId: string,
    readonly usedTokens: number,
    readonly budgetTokens: number,
  ) {
    super(`${BOOK_ANALYSIS_BUDGET_EXCEEDED_CODE}: used ${usedTokens} tokens exceeds budget ${budgetTokens}`);
    this.name = "BookAnalysisBudgetExceededError";
  }
}

export function normalizeBookAnalysisBudgetTokens(value: number | null | undefined): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  const normalized = Math.floor(value);
  return normalized > 0 ? normalized : null;
}

function readUsageTokens(usage: LlmTokenUsageSnapshot | null | undefined): number {
  if (!usage) {
    return 0;
  }
  return Math.max(0, Math.round(usage.totalTokens));
}

/**
 * Serialize budget updates per analysisId.
 *
 * generateAllCandidates runs profile generation with worker concurrency > 1.
 * Without a chain, concurrent read-modify-write on usedTokens loses increments
 * (both workers read 0, both write 2 → final 2 instead of 4).
 */
const budgetUpdateChains = new Map<string, Promise<void>>();

function enqueueBudgetUpdate(analysisId: string, work: () => Promise<void>): Promise<void> {
  const previous = budgetUpdateChains.get(analysisId) ?? Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(work)
    .finally(() => {
      if (budgetUpdateChains.get(analysisId) === next) {
        budgetUpdateChains.delete(analysisId);
      }
    });
  budgetUpdateChains.set(analysisId, next);
  return next;
}

export class BookAnalysisBudgetGuard {
  constructor(private readonly analysisId: string) {}

  async onSectionFinished(usage: LlmTokenUsageSnapshot | null | undefined): Promise<void> {
    const tokenCount = readUsageTokens(usage);
    if (tokenCount <= 0) {
      return;
    }

    await enqueueBudgetUpdate(this.analysisId, async () => {
      // Prisma increment on NULL yields NULL — read first and compute manually as fallback.
      const current = await prisma.bookAnalysis.findUnique({
        where: { id: this.analysisId },
        select: { budgetTokens: true, usedTokens: true },
      });
      const updated = await prisma.bookAnalysis.update({
        where: { id: this.analysisId },
        data: { usedTokens: (current?.usedTokens ?? 0) + tokenCount },
        select: { budgetTokens: true, usedTokens: true },
      });

      if (!updated?.budgetTokens) {
        return;
      }

      const usedTokens = updated.usedTokens ?? 0;
      if (usedTokens > updated.budgetTokens) {
        throw new BookAnalysisBudgetExceededError(this.analysisId, usedTokens, updated.budgetTokens);
      }
    });
  }
}
