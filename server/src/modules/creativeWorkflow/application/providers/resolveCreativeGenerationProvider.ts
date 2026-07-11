/**
 * Resolve the live creative generation provider.
 *
 * Product default: Prompt Registry (AI-first).
 * Deterministic is ONLY for explicit env/test injection — never a silent fallback.
 */

import type { CreativeGenerationProvider, CreativeProviderKind } from "./types";
import { deterministicCreativeProvider } from "./DeterministicCreativeProvider";
import { promptRegistryCreativeProvider } from "./PromptRegistryCreativeProvider";

let testOverride: CreativeGenerationProvider | null = null;

function normalizeProviderKind(raw: string | undefined | null): CreativeProviderKind | null {
  if (!raw) return null;
  const value = raw.trim().toLowerCase();
  if (
    value === "deterministic"
    || value === "fake"
    || value === "test"
    || value === "local"
  ) {
    return "deterministic";
  }
  if (
    value === "prompt_registry"
    || value === "prompt-registry"
    || value === "ai"
    || value === "llm"
  ) {
    return "prompt_registry";
  }
  return null;
}

/**
 * Explicit env gate for offline / CI fake path.
 * Accepts CREATIVE_WORKFLOW_PROVIDER=deterministic|fake|test|local
 */
export function resolveCreativeProviderKindFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): CreativeProviderKind {
  const explicit = normalizeProviderKind(env.CREATIVE_WORKFLOW_PROVIDER);
  if (explicit) return explicit;
  // NODE_ENV=test alone is NOT enough — tests must set CREATIVE_WORKFLOW_PROVIDER
  // or call setCreativeGenerationProviderForTests. Live default remains AI-first.
  return "prompt_registry";
}

export function getCreativeGenerationProvider(): CreativeGenerationProvider {
  if (testOverride) {
    return testOverride;
  }
  const kind = resolveCreativeProviderKindFromEnv();
  if (kind === "deterministic") {
    return deterministicCreativeProvider;
  }
  return promptRegistryCreativeProvider;
}

/** Test-only injection. Pass null/undefined to clear. */
export function setCreativeGenerationProviderForTests(
  provider: CreativeGenerationProvider | null | undefined,
): void {
  testOverride = provider ?? null;
}

export function getActiveCreativeProviderKind(): CreativeProviderKind {
  return getCreativeGenerationProvider().kind;
}
