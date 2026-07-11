/**
 * Prompt Registry–backed creative generation provider (Phase 2.2 live default).
 * Uses runStructuredPrompt + asset.taskType so modelRouter selects planner/writer/review/state_resolution.
 * Consumes assembled upstreamContext (artifactType/stableKey/version/status/content).
 * Fail-closed: errors propagate; never invent accepted facts or fall back to deterministic content.
 */

import type { PromptAsset } from "../../../../prompting/core/promptTypes";
import { runStructuredPrompt } from "../../../../prompting/core/promptRunner";
import {
  CREATIVE_WORKFLOW_PROMPT_BY_STEP,
  type CreativeWorkflowPromptInput,
  type CreativeWorkflowPromptStepKey,
  type CreativeWorkflowUpstreamSnapshot,
} from "../../../../prompting/prompts/drama/creativeWorkflow.prompts";
import type {
  CreativeGenerationInput,
  CreativeGenerationOutput,
  CreativeGenerationProvider,
} from "./types";

function isPromptStep(stepKey: string): stepKey is CreativeWorkflowPromptStepKey {
  return Object.prototype.hasOwnProperty.call(CREATIVE_WORKFLOW_PROMPT_BY_STEP, stepKey);
}

function scriptToContentText(content: Record<string, unknown>): string | undefined {
  if (content.artifactType !== "EpisodeScript") return undefined;
  const title = String(content.title ?? "剧本");
  const scenes = (content.scenes as Array<Record<string, unknown>>) ?? [];
  const lines = [`# ${title}`, ""];
  for (const scene of scenes) {
    lines.push(`## ${String(scene.heading ?? scene.order)}`);
    if (scene.action) lines.push(String(scene.action));
    const dialogue = (scene.dialogue as Array<Record<string, unknown>>) ?? [];
    for (const d of dialogue) {
      lines.push(`${String(d.character)}：${String(d.line)}`);
    }
    lines.push("");
  }
  return lines.join("\n");
}

function tokenCounts(usage: { promptTokens?: number | null; completionTokens?: number | null } | null | undefined) {
  return {
    tokenPrompt: usage?.promptTokens ?? 0,
    tokenCompletion: usage?.completionTokens ?? 0,
  };
}

function toUpstreamSnapshots(input: CreativeGenerationInput): CreativeWorkflowUpstreamSnapshot[] {
  const ctx = input.promptContext;
  if (!ctx?.upstream?.length) return [];
  return ctx.upstream.map((u) => ({
    versionId: u.versionId,
    artifactType: u.artifactType,
    stableKey: u.stableKey,
    version: u.version,
    status: u.status,
    content: u.content,
  }));
}

type CreativeStructuredAsset = PromptAsset<CreativeWorkflowPromptInput, Record<string, unknown>>;

export class PromptRegistryCreativeProvider implements CreativeGenerationProvider {
  readonly kind = "prompt_registry" as const;

  async generate(input: CreativeGenerationInput): Promise<CreativeGenerationOutput> {
    if (!isPromptStep(input.stepKey)) {
      throw new Error(
        `PromptRegistryCreativeProvider has no asset for step "${input.stepKey}". `
        + "Local-only steps (e.g. export.build / episode.commit_state) must not call this provider.",
      );
    }

    const asset = CREATIVE_WORKFLOW_PROMPT_BY_STEP[input.stepKey] as unknown as CreativeStructuredAsset;
    const idea = (input.idea || "").trim();
    if (!idea) {
      throw new Error("Creative generation refused: empty idea (fail-closed).");
    }

    const upstreamContext = toUpstreamSnapshots(input);
    const promptInput: CreativeWorkflowPromptInput = {
      idea,
      projectId: input.projectId,
      episodeOrder: input.episodeOrder ?? input.promptContext?.episodeOrder ?? 1,
      acceptedStoryTitle: input.acceptedStoryTitle
        ?? input.promptContext?.acceptedStoryTitle
        ?? null,
      upstreamContext,
    };

    // runStructuredPrompt → invokeStructuredLlm → resolveModel(asset.taskType)
    // reuses the existing modelRouter table (planner / writer / review / state_resolution).
    const result = await runStructuredPrompt({
      asset,
      promptInput,
      options: {
        taskId: input.taskId,
        stage: "creative_workflow",
        itemKey: input.stepKey,
        entrypoint: "creativeWorkflow.promptRegistryProvider",
        scope: "drama.v1.vertical_slice",
      },
    });

    const content = result.output as Record<string, unknown>;
    if (!content || typeof content !== "object" || !content.artifactType) {
      throw new Error(
        `PromptRegistryCreativeProvider invalid output for ${input.stepKey}: missing artifactType (fail-closed).`,
      );
    }

    const tokens = tokenCounts(result.meta.tokenUsage);
    const provider = result.meta.provider ?? "unknown";
    const model = result.meta.model ?? "unknown";

    return {
      content,
      contentText: scriptToContentText(content),
      promptAssetKey: `${asset.id}`,
      promptVersion: asset.version,
      modelRoute: `${provider}/${model}`,
      tokenPrompt: tokens.tokenPrompt,
      tokenCompletion: tokens.tokenCompletion,
    };
  }
}

export const promptRegistryCreativeProvider = new PromptRegistryCreativeProvider();
