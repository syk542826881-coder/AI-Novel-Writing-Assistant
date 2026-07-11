/**
 * React hook for Phase 2.1 live creative-workflow cockpit state.
 * Keeps CreativeCockpitPage under the module size threshold.
 */

import { useCallback, useEffect, useState } from "react";
import type { SetURLSearchParams } from "react-router-dom";
import type { CreativeCockpitProjection } from "../../../../../shared/types/creativeCockpit.ts";
import type {
  CreativeWorkflowExportPackage,
  CreativeWorkflowGateDto,
  CreativeWorkflowTaskDto,
} from "../../../api/creativeWorkflow.ts";
import {
  errorMessageOf,
  executePauseLiveAction,
  executePrimaryLiveAction,
  executeRejectLiveAction,
  fetchLiveCockpitSnapshot,
  primaryActionDisabled,
  refreshLiveGraphs,
  startLiveVerticalSlice,
  type LiveActionState,
  type LiveLoadState,
} from "./liveController.ts";

const DEFAULT_LIVE_TITLE = "我的短剧想法";
const DEFAULT_LIVE_IDEA = "假身份入职的年轻人，要在三集内揭开父亲失踪与公司黑账。";

function newProjectId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `drama-${crypto.randomUUID()}`;
  }
  return `drama-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function useLiveCockpit(input: {
  demoMode: boolean;
  taskIdFromUrl: string | null;
  setSearchParams: SetURLSearchParams;
}) {
  const { demoMode, taskIdFromUrl, setSearchParams } = input;
  const [loadState, setLoadState] = useState<LiveLoadState>("idle");
  const [actionState, setActionState] = useState<LiveActionState>("idle");
  const [projection, setProjection] = useState<CreativeCockpitProjection | null>(null);
  const [task, setTask] = useState<CreativeWorkflowTaskDto | null>(null);
  const [gate, setGate] = useState<CreativeWorkflowGateDto | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<CreativeWorkflowExportPackage | null>(null);
  const [startTitle, setStartTitle] = useState(DEFAULT_LIVE_TITLE);
  const [startIdea, setStartIdea] = useState(DEFAULT_LIVE_IDEA);

  const applySnapshot = useCallback((
    snap: {
      projection: CreativeCockpitProjection;
      task: CreativeWorkflowTaskDto;
      gate: CreativeWorkflowGateDto | null;
    },
    options?: { actionMessage?: string; exportResult?: CreativeWorkflowExportPackage | null },
  ) => {
    setProjection(snap.projection);
    setTask(snap.task);
    setGate(snap.gate);
    setLoadState("ready");
    if (options?.actionMessage !== undefined) setActionMessage(options.actionMessage);
    if (options?.exportResult !== undefined) setExportResult(options.exportResult);
  }, []);

  const loadLiveTask = useCallback(async (taskId: string) => {
    setLoadState("loading");
    setErrorMessage(null);
    try {
      const snap = await fetchLiveCockpitSnapshot(taskId);
      applySnapshot(snap);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("taskId", taskId);
          next.delete("mode");
          return next;
        },
        { replace: true },
      );
    } catch (error) {
      setProjection(null);
      setTask(null);
      setGate(null);
      setLoadState("error");
      setErrorMessage(errorMessageOf(error, "加载创作任务失败，请重试。"));
    }
  }, [applySnapshot, setSearchParams]);

  useEffect(() => {
    if (demoMode) {
      setLoadState("idle");
      setErrorMessage(null);
      return;
    }
    if (taskIdFromUrl) {
      void loadLiveTask(taskIdFromUrl);
      return;
    }
    setProjection(null);
    setTask(null);
    setGate(null);
    setLoadState("empty");
    setErrorMessage(null);
  }, [demoMode, taskIdFromUrl, loadLiveTask]);

  const start = useCallback(async () => {
    setActionState("in_flight");
    setErrorMessage(null);
    setActionMessage(null);
    setExportResult(null);
    setLoadState("loading");
    try {
      const projectId = newProjectId();
      const snap = await startLiveVerticalSlice({
        projectId,
        title: startTitle.trim() || DEFAULT_LIVE_TITLE,
        idea: startIdea.trim() || DEFAULT_LIVE_IDEA,
      });
      applySnapshot(snap, { actionMessage: "创作任务已开始。请按「下一步」确认或继续。" });
      setActionState("success");
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("taskId", snap.task.id);
          next.delete("mode");
          return next;
        },
        { replace: true },
      );
    } catch (error) {
      setLoadState("empty");
      setActionState("error");
      setErrorMessage(errorMessageOf(error, "无法开始创作，请检查网络后重试。"));
    } finally {
      setActionState((s) => (s === "in_flight" ? "idle" : s));
    }
  }, [applySnapshot, setSearchParams, startIdea, startTitle]);

  const runPrimary = useCallback(async () => {
    if (!projection || !task) {
      setErrorMessage("请先开始或加载一个创作任务。");
      return;
    }
    setActionState("in_flight");
    setErrorMessage(null);
    setActionMessage(null);
    try {
      const result = await executePrimaryLiveAction({
        projection,
        task,
        gate,
      });
      applySnapshot(result, {
        actionMessage: result.actionMessage,
        exportResult: result.exportResult,
      });
      setActionState("success");
    } catch (error) {
      setActionState("error");
      setErrorMessage(errorMessageOf(error, "操作失败，请重试。"));
      if (task?.id) {
        try {
          const snap = await fetchLiveCockpitSnapshot(task.id);
          applySnapshot(snap);
        } catch {
          /* keep previous projection */
        }
      }
    } finally {
      setActionState((s) => (s === "in_flight" ? "idle" : s));
    }
  }, [applySnapshot, gate, projection, task]);

  const runReject = useCallback(async () => {
    if (!task) return;
    setActionState("in_flight");
    setErrorMessage(null);
    try {
      const result = await executeRejectLiveAction({ task, gate });
      applySnapshot(result, { actionMessage: result.actionMessage });
      setActionState("success");
    } catch (error) {
      setActionState("error");
      setErrorMessage(errorMessageOf(error, "驳回失败，请重试。"));
    } finally {
      setActionState((s) => (s === "in_flight" ? "idle" : s));
    }
  }, [applySnapshot, gate, task]);

  const runPause = useCallback(async () => {
    if (!task) return;
    setActionState("in_flight");
    setErrorMessage(null);
    try {
      const result = await executePauseLiveAction(task.id);
      applySnapshot(result, { actionMessage: result.actionMessage });
      setActionState("success");
    } catch (error) {
      setActionState("error");
      setErrorMessage(errorMessageOf(error, "暂停失败，请重试。"));
    } finally {
      setActionState((s) => (s === "in_flight" ? "idle" : s));
    }
  }, [applySnapshot, task]);

  const refreshGraphs = useCallback(async (episode?: number | null) => {
    if (!projection) return null;
    try {
      const bundle = await refreshLiveGraphs(projection.projectId, episode);
      setProjection((prev) =>
        prev
          ? {
            ...prev,
            graphs: bundle.graphs,
            viewStates: bundle.viewStates,
          }
          : prev,
      );
      setActionMessage("关系图已刷新（仅展示已确认事实）。");
      return bundle;
    } catch (error) {
      setErrorMessage(errorMessageOf(error, "刷新关系图失败。"));
      return null;
    }
  }, [projection]);

  const retryLoad = useCallback(() => {
    if (taskIdFromUrl) {
      void loadLiveTask(taskIdFromUrl);
      return;
    }
    setLoadState("empty");
    setErrorMessage(null);
  }, [taskIdFromUrl, loadLiveTask]);

  const primaryDisabled = primaryActionDisabled({
    loadState,
    actionState,
    projection,
  });

  return {
    loadState,
    actionState,
    projection,
    task,
    gate,
    errorMessage,
    actionMessage,
    setActionMessage,
    exportResult,
    startTitle,
    setStartTitle,
    startIdea,
    setStartIdea,
    start,
    runPrimary,
    runReject,
    runPause,
    refreshGraphs,
    retryLoad,
    primaryDisabled,
    showReject:
      projection?.taskStatus === "waiting_confirmation" && Boolean(gate?.versionId),
    showPause:
      Boolean(task)
      && (projection?.taskStatus === "running"
        || projection?.taskStatus === "waiting_confirmation"
        || projection?.taskStatus === "queued"),
  };
}

export { DEFAULT_LIVE_TITLE, DEFAULT_LIVE_IDEA };
