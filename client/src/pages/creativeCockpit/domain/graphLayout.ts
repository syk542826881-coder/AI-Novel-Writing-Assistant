/**
 * Dagre-backed layout for read-only creative graph projections.
 * Layout coordinates are view-state only — never story facts.
 */

import dagre from "dagre";
import type { GraphEdgeDto, GraphNodeDto } from "../../../../../shared/types/creativeCockpit.ts";

const NODE_WIDTH = 180;
const NODE_HEIGHT = 64;

export function layoutGraphWithDagre(input: {
  nodes: GraphNodeDto[];
  edges: GraphEdgeDto[];
  direction?: "TB" | "LR";
  existingLayout?: Record<string, { x: number; y: number }>;
}): Record<string, { x: number; y: number }> {
  if (input.nodes.length === 0) {
    return {};
  }

  // Prefer persisted view-state layout when it covers all current nodes.
  if (input.existingLayout) {
    const coversAll = input.nodes.every((n) => input.existingLayout?.[n.id]);
    if (coversAll) {
      return { ...input.existingLayout };
    }
  }

  const graph = new dagre.graphlib.Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({
    rankdir: input.direction ?? "LR",
    nodesep: 48,
    ranksep: 72,
    marginx: 24,
    marginy: 24,
  });

  for (const node of input.nodes) {
    graph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const edge of input.edges) {
    if (graph.hasNode(edge.fromNodeId) && graph.hasNode(edge.toNodeId)) {
      graph.setEdge(edge.fromNodeId, edge.toNodeId);
    }
  }

  dagre.layout(graph);

  const layout: Record<string, { x: number; y: number }> = {};
  for (const node of input.nodes) {
    const positioned = graph.node(node.id);
    if (!positioned) {
      layout[node.id] = { x: 0, y: 0 };
      continue;
    }
    // React Flow uses top-left anchors; dagre returns centers.
    layout[node.id] = {
      x: positioned.x - NODE_WIDTH / 2,
      y: positioned.y - NODE_HEIGHT / 2,
    };
  }
  return layout;
}

export const GRAPH_NODE_SIZE = {
  width: NODE_WIDTH,
  height: NODE_HEIGHT,
} as const;
