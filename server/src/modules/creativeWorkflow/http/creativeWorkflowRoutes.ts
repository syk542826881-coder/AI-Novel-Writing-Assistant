import { Router } from "express";
import { z } from "zod";
import { validate } from "../../../middleware/validate";
import { creativeWorkflowOrchestrator } from "../application/CreativeWorkflowOrchestrator";
import { creativeRuntimeService } from "../application/CreativeRuntimeService";
import { creativeArtifactService } from "../application/CreativeArtifactService";
import { creativeGraphProjectionService } from "../application/graph/CreativeGraphProjectionService";
import { resolveConfirmationGate } from "../application/orchestration/resolveConfirmationGate";
import { GRAPH_VIEW_TYPES } from "../domain/types";

const router = Router();

function param(value: string | string[]): string {
  return Array.isArray(value) ? value[0] : value;
}

const projectIdParams = z.object({ projectId: z.string().trim().min(1) });
const taskIdParams = z.object({ taskId: z.string().trim().min(1) });
const graphViewParams = z.object({
  projectId: z.string().trim().min(1),
  viewType: z.enum(["character_relationship", "storyworld", "series_structure"]),
});

async function withGate(task: NonNullable<Awaited<ReturnType<typeof creativeRuntimeService.getTask>>>) {
  const gate = await resolveConfirmationGate({
    projectId: task.projectId,
    status: task.status,
    currentItemKey: task.currentItemKey,
  });
  return { ...task, gate };
}

router.post(
  "/projects/:projectId/workflows/vertical-slice",
  validate({
    params: projectIdParams,
    body: z.object({
      title: z.string().trim().min(1).max(200),
      idea: z.string().trim().min(1).max(4000),
    }),
  }),
  async (req, res, next) => {
    try {
      const projectId = param(req.params.projectId);
      const body = req.body as { title: string; idea: string };
      const result = await creativeWorkflowOrchestrator.startVerticalSlice({
        projectId,
        title: body.title,
        idea: body.idea,
      });
      const runResult = await creativeWorkflowOrchestrator.runUntilGateOrDone(result.task.id);
      const task = runResult.task ? await withGate(runResult.task) : null;
      res.status(201).json({ success: true, data: { ...runResult, task } });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/tasks/:taskId",
  validate({ params: taskIdParams }),
  async (req, res, next) => {
    try {
      const task = await creativeRuntimeService.getTask(param(req.params.taskId));
      if (!task) {
        res.status(404).json({ success: false, error: { message: "Task not found" } });
        return;
      }
      res.json({ success: true, data: await withGate(task) });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/tasks/:taskId/resume",
  validate({ params: taskIdParams }),
  async (req, res, next) => {
    try {
      const result = await creativeWorkflowOrchestrator.resume(param(req.params.taskId));
      const task = result.task ? await withGate(result.task) : null;
      res.json({ success: true, data: { ...result, task } });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/tasks/:taskId/pause",
  validate({ params: taskIdParams }),
  async (req, res, next) => {
    try {
      const task = await creativeRuntimeService.pauseTask(param(req.params.taskId));
      const full = await creativeRuntimeService.getTask(task.id);
      res.json({ success: true, data: full ? await withGate(full) : task });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/tasks/:taskId/confirm",
  validate({
    params: taskIdParams,
    body: z.object({
      stepKey: z.string().trim().min(1),
      selectedCandidateId: z.string().trim().optional(),
      versionId: z.string().trim().optional(),
      lock: z.boolean().optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const body = req.body as {
        stepKey: string;
        selectedCandidateId?: string;
        versionId?: string;
        lock?: boolean;
      };
      const taskId = param(req.params.taskId);
      const confirmed = await creativeWorkflowOrchestrator.confirmStep({
        taskId,
        stepKey: body.stepKey,
        selectedCandidateId: body.selectedCandidateId,
        versionId: body.versionId,
        lock: body.lock,
      });
      const continued = await creativeWorkflowOrchestrator.runUntilGateOrDone(taskId);
      const task = continued.task ? await withGate(continued.task) : null;
      res.json({ success: true, data: { confirmed, continued: { ...continued, task } } });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/tasks/:taskId/reject",
  validate({
    params: taskIdParams,
    body: z.object({
      versionId: z.string().trim().min(1),
      rationale: z.string().trim().max(2000).optional(),
    }),
  }),
  async (req, res, next) => {
    try {
      const body = req.body as { versionId: string; rationale?: string };
      const result = await creativeWorkflowOrchestrator.rejectCurrent({
        taskId: param(req.params.taskId),
        versionId: body.versionId,
        rationale: body.rationale,
      });
      res.json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/projects/:projectId/export",
  validate({ params: projectIdParams }),
  async (req, res, next) => {
    try {
      const pkg = await creativeWorkflowOrchestrator.buildExportPackage(param(req.params.projectId));
      res.json({ success: true, data: pkg });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/projects/:projectId/graphs/:viewType",
  validate({
    params: graphViewParams,
    query: z.object({
      episode: z.coerce.number().int().min(1).optional(),
    }).optional(),
  }),
  async (req, res, next) => {
    try {
      const projectId = param(req.params.projectId);
      const viewType = param(req.params.viewType) as
        | "character_relationship"
        | "storyworld"
        | "series_structure";
      const episode = req.query.episode ? Number(req.query.episode) : null;
      const projection = await creativeGraphProjectionService.project({
        projectId,
        viewType,
        episodeSnapshot: episode,
      });
      res.json({ success: true, data: projection });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/projects/:projectId/view-state/:viewType",
  validate({ params: graphViewParams }),
  async (req, res, next) => {
    try {
      const projectId = param(req.params.projectId);
      const viewType = param(req.params.viewType) as
        | "character_relationship"
        | "storyworld"
        | "series_structure";
      const state = await creativeGraphProjectionService.getOrCreateViewState({
        projectId,
        viewType,
      });
      res.json({ success: true, data: state });
    } catch (error) {
      next(error);
    }
  },
);

router.delete(
  "/projects/:projectId/view-state/:viewType",
  validate({ params: graphViewParams }),
  async (req, res, next) => {
    try {
      const projectId = param(req.params.projectId);
      const viewType = param(req.params.viewType) as
        | "character_relationship"
        | "storyworld"
        | "series_structure";
      const rebuilt = await creativeGraphProjectionService.rebuildDefaultViewState(
        projectId,
        viewType,
      );
      res.json({ success: true, data: rebuilt });
    } catch (error) {
      next(error);
    }
  },
);

router.post(
  "/artifacts/:versionId/mark-upstream-changed",
  validate({
    params: z.object({ versionId: z.string().trim().min(1) }),
  }),
  async (req, res, next) => {
    try {
      const staleIds = await creativeArtifactService.markDependentsStale(param(req.params.versionId));
      res.json({ success: true, data: { staleVersionIds: staleIds } });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
