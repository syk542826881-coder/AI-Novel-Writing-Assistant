import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { BookOpenCheck, Compass, Layers3, Sparkles } from "lucide-react";
import {
  CREATIVE_COCKPIT_STAGES,
  DEFAULT_GRAPH_VIEW_FILTERS,
  type CreativeCockpitProjection,
  type CreativeCockpitStageId,
  type GraphViewFilters,
  type GraphViewType,
} from "@ai-novel/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  buildDemoCockpitProjection,
  buildDemoGraph,
  DEMO_PROJECT_ID,
  type DemoScenario,
} from "./domain/demoFixtures.ts";
import { rebuildDefaultViewState, selectStage } from "./domain/cockpitProjection.ts";
import { useLiveCockpit } from "./domain/useLiveCockpit.ts";
import StageRail from "./components/StageRail";
import NextActionPanel from "./components/NextActionPanel";
import GraphToolbar from "./components/GraphToolbar";
import CreativeGraphCanvas from "./components/CreativeGraphCanvas";

const SCENARIO_OPTIONS: Array<{ id: DemoScenario; label: string }> = [
  { id: "waiting_confirmation", label: "待确认" },
  { id: "running", label: "推进中" },
  { id: "paused", label: "已暂停" },
  { id: "failed", label: "失败可恢复" },
  { id: "succeeded", label: "已完成" },
];

const STATUS_LABELS: Record<string, string> = {
  queued: "排队中",
  running: "推进中",
  waiting_confirmation: "待确认",
  paused: "已暂停",
  failed: "失败",
  succeeded: "已完成",
  cancelled: "已取消",
};

function isDemoRoute(pathname: string, searchParams: URLSearchParams): boolean {
  if (pathname.endsWith("/creative-cockpit/demo")) return true;
  if (searchParams.get("mode") === "demo") return true;
  return false;
}

export default function CreativeCockpitPage() {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const demoMode = isDemoRoute(location.pathname, searchParams);
  const taskIdFromUrl = searchParams.get("taskId");

  const [scenario, setScenario] = useState<DemoScenario>("waiting_confirmation");
  const demoProjection = useMemo(() => buildDemoCockpitProjection(scenario), [scenario]);
  const live = useLiveCockpit({ demoMode, taskIdFromUrl, setSearchParams });

  const projection: CreativeCockpitProjection | null = demoMode
    ? demoProjection
    : live.projection;

  const [activeStageId, setActiveStageId] = useState<CreativeCockpitStageId>("intent");
  const [viewType, setViewType] = useState<GraphViewType>("character_relationship");
  const [filters, setFilters] = useState<GraphViewFilters>({
    ...DEFAULT_GRAPH_VIEW_FILTERS,
  });
  const [viewStates, setViewStates] = useState(demoProjection.viewStates);

  useEffect(() => {
    if (!projection) return;
    setActiveStageId(projection.currentStageId);
    setViewStates(projection.viewStates);
  }, [projection?.taskId, projection?.taskStatus, projection?.currentStepKey, projection?.mode]);

  const activeStage =
    projection
      ? selectStage(projection.stages, activeStageId) ?? projection.stages[0]
      : null;

  const graphProjection = useMemo(() => {
    if (demoMode) {
      return buildDemoGraph(viewType, filters.episodeSnapshot);
    }
    if (!projection) {
      return {
        viewType,
        projectId: "",
        episodeSnapshot: filters.episodeSnapshot,
        nodes: [] as Array<{ id: string; kind: string; label: string }>,
        edges: [] as Array<unknown>,
        sourceVersionIds: [] as string[],
        generatedAt: new Date(0).toISOString(),
      };
    }
    return projection.graphs[viewType];
  }, [demoMode, filters.episodeSnapshot, projection, viewType]);

  const kindOptions = useMemo(() => {
    const kinds = new Set(graphProjection.nodes.map((n: { kind: string }) => n.kind));
    return [...kinds].sort() as string[];
  }, [graphProjection.nodes]);

  const currentViewState = viewStates[viewType] ?? projection?.viewStates[viewType];

  const handleFocusNode = (nodeId: string | null) => {
    setFilters((prev) => ({
      ...prev,
      focusNodeId: nodeId,
      showOnlyFocusedNeighborhood: nodeId ? prev.showOnlyFocusedNeighborhood : false,
    }));
    setViewStates((prev) => ({
      ...prev,
      [viewType]: {
        ...prev[viewType],
        focusNodeId: nodeId,
      },
    }));
  };

  const handleResetViewState = () => {
    if (!projection || !currentViewState) return;
    const rebuilt = rebuildDefaultViewState({
      projectId: projection.projectId || DEMO_PROJECT_ID,
      viewType,
      nodes: graphProjection.nodes as Parameters<typeof rebuildDefaultViewState>[0]["nodes"],
      existingId: currentViewState.id,
    });
    setViewStates((prev) => ({
      ...prev,
      [viewType]: rebuilt,
    }));
    setFilters((prev) => ({
      ...prev,
      focusNodeId: null,
      showOnlyFocusedNeighborhood: false,
      keyword: "",
      kinds: [],
    }));
    live.setActionMessage("已重置当前关系图的布局与筛选；人物与分集事实未改动。");
  };

  const handlePrimaryAction = async () => {
    if (demoMode) {
      const messages: Record<string, string> = {
        confirm: "演示模式：请在真实任务中确认候选结果。这里只展示下一步引导。",
        resume: "演示模式：暂停任务可从检查点继续。真实环境会直接继续创作。",
        recover: "演示模式：失败任务可恢复。真实环境会从失败点重试。",
        export: "演示模式：完成后可导出 Markdown/JSON（同源已确认版本）。",
        continue: "演示模式：系统正在推进当前阶段。",
        review_graph: "可以切换下方三张关系图复盘。",
        idle: "输入想法后即可开始。",
      };
      live.setActionMessage(messages[demoProjection.nextAction.kind] ?? "已记录下一步。");
      return;
    }
    await live.runPrimary();
  };

  const handleRefreshGraphs = async () => {
    if (demoMode) return;
    const bundle = await live.refreshGraphs(filters.episodeSnapshot);
    if (bundle) setViewStates(bundle.viewStates);
  };

  const primaryDisabled = demoMode
    ? false
    : live.primaryDisabled || live.actionState === "in_flight";

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">短剧创作驾驶舱</h1>
              <Badge variant="secondary">{demoMode ? "演示" : "创作中"}</Badge>
              {projection ? (
                <Badge variant="outline">
                  {STATUS_LABELS[projection.taskStatus] ?? projection.taskStatus}
                </Badge>
              ) : null}
              {!demoMode && live.loadState === "loading" ? (
                <Badge variant="outline">加载中</Badge>
              ) : null}
            </div>
            <p className="max-w-3xl text-sm text-muted-foreground">
              面向写作新手：按 8 个阶段完成「一句话想法 → 人物关系 → 三集地图 → 第 1 集剧本 → 导出」。
              下方关系图是只读投影，用来看懂人物、世界与结构，不会改写故事事实。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/tasks">打开任务中心</Link>
            </Button>
            {demoMode ? (
              <Button asChild variant="outline" size="sm">
                <Link to="/creative-cockpit">进入真实创作</Link>
              </Button>
            ) : (
              <Button asChild variant="outline" size="sm">
                <Link to="/creative-cockpit/demo">打开演示</Link>
              </Button>
            )}
            <Button asChild variant="outline" size="sm">
              <Link to="/help">新手上路</Link>
            </Button>
          </div>
        </div>

        {demoMode ? (
          <Card className="rounded-lg border-dashed">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-primary" />
                演示项目：{demoProjection.title}
              </CardTitle>
              <CardDescription>{demoProjection.idea}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">切换演示状态：</span>
              {SCENARIO_OPTIONS.map((option) => (
                <Button
                  key={option.id}
                  type="button"
                  size="sm"
                  variant={scenario === option.id ? "default" : "outline"}
                  onClick={() => setScenario(option.id)}
                >
                  {option.label}
                </Button>
              ))}
            </CardContent>
          </Card>
        ) : live.loadState === "empty"
          || (!live.projection && live.loadState !== "loading" && live.loadState !== "error") ? (
          <Card className="rounded-lg">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-primary" />
                开始你的短剧创作
              </CardTitle>
              <CardDescription>
                用一句话写下想法，系统会按固定阶段带你完成最小可拍切片。
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <label className="block space-y-1 text-sm">
                <span className="font-medium">作品标题</span>
                <input
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                  value={live.startTitle}
                  onChange={(e) => live.setStartTitle(e.target.value)}
                  maxLength={200}
                  placeholder="例如：云启迷影"
                />
              </label>
              <label className="block space-y-1 text-sm">
                <span className="font-medium">一句话想法</span>
                <textarea
                  className="min-h-[88px] w-full rounded-md border bg-background px-3 py-2 text-sm"
                  value={live.startIdea}
                  onChange={(e) => live.setStartIdea(e.target.value)}
                  maxLength={4000}
                  placeholder="例如：假身份入职的年轻人要揭开父亲失踪之谜"
                />
              </label>
              <Button
                type="button"
                onClick={() => void live.start()}
                disabled={live.actionState === "in_flight" || !live.startIdea.trim()}
              >
                {live.actionState === "in_flight" ? "正在开始…" : "开始创作"}
              </Button>
            </CardContent>
          </Card>
        ) : live.projection ? (
          <Card className="rounded-lg border-dashed">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-primary" />
                {live.projection.title}
              </CardTitle>
              <CardDescription>{live.projection.idea}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span>
                任务编号：
                <code className="ml-1 rounded bg-muted px-1">{live.projection.taskId}</code>
              </span>
              {live.showPause ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={live.actionState === "in_flight"}
                  onClick={() => void live.runPause()}
                >
                  暂停
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={live.actionState === "in_flight"}
                onClick={() => void handleRefreshGraphs()}
              >
                刷新关系图
              </Button>
            </CardContent>
          </Card>
        ) : null}
      </header>

      {live.loadState === "loading" && !demoMode ? (
        <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
          正在加载创作进度…
        </div>
      ) : null}

      {live.errorMessage ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-foreground">
          <span>{live.errorMessage}</span>
          <Button type="button" size="sm" variant="outline" onClick={live.retryLoad}>
            重试
          </Button>
        </div>
      ) : null}

      {live.actionMessage ? (
        <div className="rounded-md border border-primary/20 bg-primary/5 px-3 py-2 text-sm text-foreground">
          {live.actionMessage}
        </div>
      ) : null}

      {live.exportResult ? (
        <Card className="rounded-lg">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">导出结果</CardTitle>
            <CardDescription>
              已确认剧本版本：
              <code className="ml-1 rounded bg-muted px-1 text-xs">
                {live.exportResult.acceptedScriptVersionId}
              </code>
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <pre className="max-h-48 overflow-auto rounded-md border bg-muted/30 p-3 text-xs whitespace-pre-wrap">
              {live.exportResult.markdown.slice(0, 4000)}
              {live.exportResult.markdown.length > 4000 ? "\n…" : ""}
            </pre>
          </CardContent>
        </Card>
      ) : null}

      {projection ? (
        <>
          <NextActionPanel
            nextAction={projection.nextAction}
            recovery={projection.recovery}
            onPrimaryAction={() => void handlePrimaryAction()}
            primaryDisabled={primaryDisabled}
            primaryBusy={!demoMode && live.actionState === "in_flight"}
            secondaryLabel={!demoMode && live.showReject ? "驳回候选" : undefined}
            onSecondaryAction={
              !demoMode && live.showReject ? () => void live.runReject() : undefined
            }
            secondaryDisabled={live.actionState === "in_flight"}
          />

          <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
            <Card className="rounded-lg">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Layers3 className="h-4 w-4" />
                  八阶段进度
                </CardTitle>
                <CardDescription>完成前面的阶段后，后面的阶段会解锁</CardDescription>
              </CardHeader>
              <CardContent>
                <StageRail
                  stages={projection.stages}
                  activeStageId={activeStageId}
                  onSelect={setActiveStageId}
                />
              </CardContent>
            </Card>

            <div className="space-y-4">
              <Card className="rounded-lg">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Compass className="h-4 w-4" />
                    当前阶段：{activeStage?.label}
                  </CardTitle>
                  <CardDescription>{activeStage?.beginnerHint}</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-sm text-muted-foreground">
                  <p>
                    阶段状态：
                    <span className="ml-1 font-medium text-foreground">
                      {activeStage?.status === "done"
                        ? "已完成"
                        : activeStage?.status === "current"
                          ? "进行中"
                          : activeStage?.status === "needs_attention"
                            ? "需要处理"
                            : "未解锁"}
                    </span>
                  </p>
                  {activeStage?.currentStepKey ? (
                    <p className="text-xs">
                      当前步骤：
                      <code className="ml-1 rounded bg-muted px-1">{activeStage.currentStepKey}</code>
                    </p>
                  ) : null}
                  <div className="rounded-md border bg-muted/30 p-3 text-xs">
                    <div className="mb-1 font-medium text-foreground">新手会看到什么</div>
                    <ul className="list-disc space-y-1 pl-4">
                      <li>左侧始终显示 8 个阶段，避免迷失在工具菜单里。</li>
                      <li>「下一步」只给一个主按钮，减少选择负担。</li>
                      <li>暂停、失败都能恢复，不会悄悄丢掉已确认内容。</li>
                      <li>关系图只展示已确认事实，候选结果不会当成定稿。</li>
                    </ul>
                  </div>
                </CardContent>
              </Card>

              <Card className="rounded-lg">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <BookOpenCheck className="h-4 w-4" />
                    关系图（只读投影）
                  </CardTitle>
                  <CardDescription>
                    人物关系 · 故事世界 · 系列结构 — 仅展示已确认的故事事实
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <GraphToolbar
                    viewType={viewType}
                    onViewTypeChange={(next) => {
                      setViewType(next);
                      setFilters((prev) => ({
                        ...prev,
                        focusNodeId: null,
                        showOnlyFocusedNeighborhood: false,
                        kinds: [],
                        keyword: "",
                      }));
                    }}
                    filters={filters}
                    onFiltersChange={setFilters}
                    episodeOptions={projection.episodeOptions}
                    kindOptions={kindOptions}
                    onResetViewState={handleResetViewState}
                  />
                  {graphProjection.nodes.length === 0 ? (
                    <div className="rounded-md border border-dashed px-3 py-8 text-center text-sm text-muted-foreground">
                      还没有可展示的已确认关系。确认人物或分集地图后，这里会自动出现。
                    </div>
                  ) : currentViewState ? (
                    <CreativeGraphCanvas
                      projection={graphProjection as Parameters<typeof CreativeGraphCanvas>[0]["projection"]}
                      viewState={currentViewState}
                      filters={filters}
                      onFocusNode={handleFocusNode}
                    />
                  ) : null}
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      ) : !demoMode && live.loadState === "error" ? (
        <Card className="rounded-lg">
          <CardContent className="space-y-3 py-6 text-sm">
            <p>暂时无法打开这个创作任务。</p>
            <Button type="button" onClick={live.retryLoad}>
              重新加载
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card className="rounded-lg">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">八阶段一览</CardTitle>
          <CardDescription>完整创作体验按固定顺序推进，降低新手认知负担</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {CREATIVE_COCKPIT_STAGES.map((stage) => (
              <div key={stage.id} className="rounded-md border p-3 text-sm">
                <div className="font-medium">
                  {stage.order}. {stage.label}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{stage.beginnerHint}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
