import type { GraphViewFilters, GraphViewType } from "@ai-novel/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import SelectControl from "@/components/common/SelectControl";

const VIEW_LABELS: Record<GraphViewType, string> = {
  character_relationship: "人物关系",
  storyworld: "故事世界",
  series_structure: "系列结构",
};

interface GraphToolbarProps {
  viewType: GraphViewType;
  onViewTypeChange: (viewType: GraphViewType) => void;
  filters: GraphViewFilters;
  onFiltersChange: (next: GraphViewFilters) => void;
  episodeOptions: number[];
  kindOptions: string[];
  onResetViewState: () => void;
}

export default function GraphToolbar({
  viewType,
  onViewTypeChange,
  filters,
  onFiltersChange,
  episodeOptions,
  kindOptions,
  onResetViewState,
}: GraphToolbarProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {(Object.keys(VIEW_LABELS) as GraphViewType[]).map((key) => (
          <Button
            key={key}
            type="button"
            size="sm"
            variant={viewType === key ? "default" : "secondary"}
            onClick={() => onViewTypeChange(key)}
          >
            {VIEW_LABELS[key]}
          </Button>
        ))}
      </div>

      <div className="grid gap-2 md:grid-cols-4">
        <Input
          value={filters.keyword}
          onChange={(event) =>
            onFiltersChange({ ...filters, keyword: event.target.value })
          }
          placeholder="按名称或关键词筛选"
          aria-label="图谱关键词筛选"
        />

        <SelectControl
          className="rounded-md border bg-background px-2 py-1 text-sm"
          value={filters.episodeSnapshot == null ? "all" : String(filters.episodeSnapshot)}
          onChange={(event) => {
            const value = event.target.value;
            onFiltersChange({
              ...filters,
              episodeSnapshot: value === "all" ? null : Number(value),
            });
          }}
          aria-label="集数视角"
        >
          <option value="all">全部集数</option>
          {episodeOptions.map((episode) => (
            <option key={episode} value={episode}>
              第 {episode} 集视角
            </option>
          ))}
        </SelectControl>

        <SelectControl
          className="rounded-md border bg-background px-2 py-1 text-sm"
          value={filters.kinds[0] ?? "all"}
          onChange={(event) => {
            const value = event.target.value;
            onFiltersChange({
              ...filters,
              kinds: value === "all" ? [] : [value],
            });
          }}
          aria-label="节点类型"
        >
          <option value="all">全部节点类型</option>
          {kindOptions.map((kind) => (
            <option key={kind} value={kind}>
              {kind}
            </option>
          ))}
        </SelectControl>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={filters.showOnlyFocusedNeighborhood ? "default" : "outline"}
            onClick={() =>
              onFiltersChange({
                ...filters,
                showOnlyFocusedNeighborhood: !filters.showOnlyFocusedNeighborhood,
              })
            }
            disabled={!filters.focusNodeId}
          >
            只看聚焦邻域
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onResetViewState}>
            重置视图布局
          </Button>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        关系图是权威数据的只读投影。筛选、聚焦与布局只影响视图，不会改写人物关系或分集事实。
      </p>
    </div>
  );
}
