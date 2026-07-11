/**
 * Read-only xyflow canvas for creative graph projections.
 * No freeform infinite canvas editing; nodes are not fact-editable.
 */

import { useEffect, useMemo, useState } from "react";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  type Edge,
  type Node,
  type NodeMouseHandler,
  type NodeTypes,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type {
  CreativeViewStateDto,
  GraphProjectionDto,
  GraphViewFilters,
} from "@ai-novel/shared";
import { filterGraphProjection } from "../domain/cockpitProjection.ts";
import { GRAPH_NODE_SIZE, layoutGraphWithDagre } from "../domain/graphLayout.ts";
import { cn } from "@/lib/utils";

type ProjectionNodeData = {
  label: string;
  kind: string;
  detail: string;
  focused: boolean;
};

function ProjectionNodeView({ data }: { data: ProjectionNodeData }) {
  return (
    <div
      className={cn(
        "rounded-lg border bg-card px-3 py-2 shadow-sm",
        data.focused ? "border-primary ring-2 ring-primary/30" : "border-border",
      )}
      style={{ width: GRAPH_NODE_SIZE.width, minHeight: GRAPH_NODE_SIZE.height }}
    >
      <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
        {data.kind}
      </div>
      <div className="truncate text-sm font-semibold text-foreground">{data.label}</div>
      {data.detail ? (
        <div className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">{data.detail}</div>
      ) : null}
    </div>
  );
}

const nodeTypes: NodeTypes = {
  projection: ProjectionNodeView,
};

function nodeDetail(data: Record<string, unknown>): string {
  const candidates = [
    data.surfaceGoal,
    data.role,
    data.secret,
    data.objective,
    data.setupText,
    data.note,
    data.currentPhase,
  ];
  for (const value of candidates) {
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return "";
}

export interface CreativeGraphCanvasProps {
  projection: GraphProjectionDto;
  viewState: CreativeViewStateDto;
  filters: GraphViewFilters;
  onFocusNode?: (nodeId: string | null) => void;
  className?: string;
}

export default function CreativeGraphCanvas({
  projection,
  viewState,
  filters,
  onFocusNode,
  className,
}: CreativeGraphCanvasProps) {
  const filtered = useMemo(
    () => filterGraphProjection(projection, filters),
    [filters, projection],
  );

  const layout = useMemo(
    () =>
      layoutGraphWithDagre({
        nodes: filtered.nodes,
        edges: filtered.edges,
        direction: projection.viewType === "series_structure" ? "LR" : "TB",
        existingLayout: viewState.layout,
      }),
    [filtered.edges, filtered.nodes, projection.viewType, viewState.layout],
  );

  const flowNodes: Node<ProjectionNodeData>[] = useMemo(
    () =>
      filtered.nodes.map((node) => ({
        id: node.id,
        type: "projection",
        position: layout[node.id] ?? { x: 0, y: 0 },
        data: {
          label: node.label,
          kind: node.kind,
          detail: nodeDetail(node.data),
          focused: filters.focusNodeId === node.id,
        },
        draggable: false,
        connectable: false,
        selectable: true,
      })),
    [filtered.nodes, filters.focusNodeId, layout],
  );

  const flowEdges: Edge[] = useMemo(
    () =>
      filtered.edges.map((edge) => ({
        id: edge.id,
        source: edge.fromNodeId,
        target: edge.toNodeId,
        label: edge.label ?? edge.kind,
        animated: edge.kind === "sequence" || edge.kind === "payoff",
        style: { stroke: "hsl(var(--muted-foreground))", strokeWidth: 1.5 },
        labelStyle: { fontSize: 10, fill: "hsl(var(--muted-foreground))" },
      })),
    [filtered.edges],
  );

  const [nodes, setNodes] = useState(flowNodes);
  const [edges, setEdges] = useState(flowEdges);

  useEffect(() => {
    setNodes(flowNodes);
    setEdges(flowEdges);
  }, [flowEdges, flowNodes]);

  const handleNodeClick: NodeMouseHandler = (_event, node) => {
    onFocusNode?.(node.id);
  };

  const handlePaneClick = () => {
    onFocusNode?.(null);
  };

  return (
    <div className={cn("h-[420px] w-full overflow-hidden rounded-lg border bg-muted/20", className)}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodeClick={handleNodeClick}
        onPaneClick={handlePaneClick}
        nodesDraggable={false}
        nodesConnectable={false}
        elementsSelectable
        fitView
        minZoom={0.35}
        maxZoom={1.6}
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={18} size={1} />
        <Controls showInteractive={false} />
        <MiniMap pannable zoomable className="!bg-background" />
      </ReactFlow>
      <div className="border-t bg-background/90 px-3 py-1.5 text-xs text-muted-foreground">
        只读关系图 · 节点 {filtered.nodes.length} · 连线 {filtered.edges.length}
        {filters.episodeSnapshot != null ? ` · 第 ${filters.episodeSnapshot} 集视角` : ""}
        {filters.focusNodeId ? ` · 聚焦 ${filters.focusNodeId}` : ""}
      </div>
    </div>
  );
}
