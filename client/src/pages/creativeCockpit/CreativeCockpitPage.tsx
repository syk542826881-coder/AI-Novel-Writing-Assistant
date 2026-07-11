import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { BookOpenCheck, Compass, Layers3, Sparkles } from "lucide-react";
import {
  CREATIVE_COCKPIT_STAGES,
  DEFAULT_GRAPH_VIEW_FILTERS,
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

export default function CreativeCockpitPage() {
  const [scenario, setScenario] = useState<DemoScenario>("waiting_confirmation");
  const projection = useMemo(() => buildDemoCockpitProjection(scenario), [scenario]);

  const [activeStageId, setActiveStageId] = useState<CreativeCockpitStageId>(
    projection.currentStageId,
  );
  const [viewType, setViewType] = useState<GraphViewType>("character_relationship");
  const [filters, setFilters] = useState<GraphViewFilters>({
    ...DEFAULT_GRAPH_VIEW_FILTERS,
  });
  const [viewStates, setViewStates] = useState(projection.viewStates);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  useEffect(() => {
    setActiveStageId(projection.currentStageId);
    setViewStates(projection.viewStates);
    setActionMessage(null);
  }, [projection]);

  const activeStage =
    selectStage(projection.stages, activeStageId) ?? projection.stages[0];

  const liveProjection = useMemo(() => {
    return buildDemoGraph(viewType, filters.episodeSnapshot);
  }, [filters.episodeSnapshot, viewType]);

  const kindOptions = useMemo(() => {
    const kinds = new Set(liveProjection.nodes.map((n) => n.kind));
    return [...kinds].sort();
  }, [liveProjection.nodes]);

  const currentViewState = viewStates[viewType];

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
    const rebuilt = rebuildDefaultViewState({
      projectId: DEMO_PROJECT_ID,
      viewType,
      nodes: liveProjection.nodes,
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
    setActionMessage("已重置当前关系图的布局与筛选；人物与分集事实未改动。");
  };

  const handlePrimaryAction = () => {
    const messages: Record<string, string> = {
      confirm: "演示模式：请在真实任务中确认候选结果。这里只展示下一步引导。",
      resume: "演示模式：暂停任务可从检查点继续。真实环境走任务中心「继续创作」。",
      recover: "演示模式：失败任务可恢复。真实环境走任务中心恢复入口。",
      export: "演示模式：完成后可导出 Markdown/JSON（同源 accepted 版本）。",
      continue: "演示模式：系统正在推进当前阶段。",
      review_graph: "可以切换下方三张关系图复盘。",
      idle: "输入想法后即可开始。",
    };
    setActionMessage(messages[projection.nextAction.kind] ?? "已记录下一步。");
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">短剧创作驾驶舱</h1>
              <Badge variant="secondary">Phase 2 演示</Badge>
              <Badge variant="outline">
                {STATUS_LABELS[projection.taskStatus] ?? projection.taskStatus}
              </Badge>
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
            <Button asChild variant="outline" size="sm">
              <Link to="/help">新手上路</Link>
            </Button>
          </div>
        </div>

        <Card className="rounded-lg border-dashed">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="h-4 w-4 text-primary" />
              演示项目：{projection.title}
            </CardTitle>
            <CardDescription>{projection.idea}</CardDescription>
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
      </header>

      <NextActionPanel
        nextAction={projection.nextAction}
        recovery={projection.recovery}
        onPrimaryAction={handlePrimaryAction}
      />

      {actionMessage ? (
        <div className="rounded-md border border-primary/20 bg-primary/5 px-3 py-2 text-sm text-foreground">
          {actionMessage}
        </div>
      ) : null}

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
                  <li>关系图用来理解结构，不是自由涂鸦画板。</li>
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
                人物关系 · 故事世界 · 系列结构 — 数据来自 Phase 1 权威投影契约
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
              <CreativeGraphCanvas
                projection={liveProjection}
                viewState={currentViewState}
                filters={filters}
                onFocusNode={handleFocusNode}
              />
            </CardContent>
          </Card>
        </div>
      </div>

      <Card className="rounded-lg">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">八阶段一览</CardTitle>
          <CardDescription>完整 V1 创作体验按固定顺序推进，降低新手认知负担</CardDescription>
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
