/**
 * From the engine's graph to what the canvas draws: its nodes and lines,
 * where they go, and where to look. Everything here is worked out from what
 * it is given; the canvas (`DiagramCanvas.svelte`) keeps the state.
 */
import { getViewportForBounds, type Edge, type Node, type Viewport } from '@xyflow/svelte';
import type { DiagramGraph, DiagramNode, DiagramView } from '#lib/engine/types.ts';
import type { ModelElement } from '#lib/project/elements.ts';
import { MARK_WORDS, type ReviewMark } from '#lib/review/marks.svelte.ts';
import { LABEL_HEIGHT, labelWidth } from './labels.svelte.ts';
import {
	edgeText,
	layout,
	nodeSize,
	portAnchors,
	UPWARD,
	type Direction,
	type Layout
} from './layout.ts';
import { freeSpot, placeAround, type Box, type XY } from './positions.ts';
import type { SysmlEdgeData, SysmlNodeData } from './types.ts';

export type DrawnNode = Node<SysmlNodeData>;
export type DrawnEdge = Edge<SysmlEdgeData>;
type Sizes = ReadonlyMap<string, { width: number; height: number }>;

/** The margin around a diagram that is fitted, and how large it may get. */
export const FIT = { padding: 0.15, maxZoom: 1.1 };
/**
 * On a narrow screen, the least zoom a whole diagram is fitted at: below it
 * the labels are too small to read, so the diagram opens at this zoom from
 * its top (and its left, when wider than the screen) and is panned instead.
 * After an edit it opens on what the edit drew.
 */
const READABLE_ZOOM = 0.65;
const NARROW = 640;

/**
 * Interconnection views read left to right. Trees go top-down unless a
 * node has many children (parts, or specializations under a supertype),
 * which would make one very wide row.
 */
export function directionOf(graph: DiagramGraph, view: DiagramView): Direction {
	if (view === 'interconnection') return 'RIGHT';
	const children: Record<string, number> = {};
	for (const e of graph.edges) {
		if (e.kind === 'composition' || e.kind === 'containment') {
			children[e.source] = (children[e.source] ?? 0) + 1;
		} else if (UPWARD.has(e.kind)) {
			children[e.target] = (children[e.target] ?? 0) + 1;
		}
	}
	return Math.max(0, ...Object.values(children)) > 5 ? 'RIGHT' : 'DOWN';
}

/** Lays diagrams out, reusing the last result while the graph and its node sizes stay the same. */
export function layouts(): (
	graph: DiagramGraph,
	direction: Direction,
	view: DiagramView
) => Promise<Layout> {
	let last: { key: string; result: Layout } | null = null;
	return async (graph, direction, view) => {
		const key = JSON.stringify([
			direction,
			view,
			graph.nodes.map((n) => [n.id, nodeSize(n, view)]),
			graph.edges
		]);
		if (last?.key === key) return last.result;
		const result = await layout(graph, direction, view);
		last = { key, result };
		return result;
	};
}

/** What a diagram draws, whatever its labels say: its nodes, and its lines (`source>target`). */
export interface Shape {
	nodes: string[];
	lines: string[];
}

export function shapeOf(graph: DiagramGraph): Shape {
	return {
		nodes: graph.nodes.map((n) => n.id),
		lines: graph.edges.map((e) => `${e.source}>${e.target}`)
	};
}

export const sameShape = (a: Shape | null, b: Shape) => JSON.stringify(a) === JSON.stringify(b);

/** What a part of the drawing changed by an edit: new boxes, and new lines. */
export interface Focus {
	nodes: Set<string>;
	lines: Set<string>;
}

/** What a drawing adds to the last one: where to look after an edit. */
export function addedTo(before: Shape | null, now: Shape): Focus | undefined {
	if (!before) return undefined;
	const newOf = (now: string[], then: string[]) => {
		const had = new Set(then);
		return new Set(now.filter((id) => !had.has(id)));
	};
	return { nodes: newOf(now.nodes, before.nodes), lines: newOf(now.lines, before.lines) };
}

/**
 * The places nodes keep: where they are pinned, else where they were
 * (`previous`); and the node that was just added at a point (`dropped`),
 * there or on the nearest free spot, never on top of another.
 */
export function keptPlaces(
	graph: DiagramGraph,
	sizes: Sizes,
	pinned: Readonly<Record<string, readonly [number, number]>>,
	previous: ReadonlyMap<string, XY>,
	adding: { is: (id: string) => boolean; at: XY } | null
): { fixed: Map<string, XY>; dropped: string | null } {
	const fixed = new Map<string, XY>();
	let dropped: string | null = null;
	for (const n of graph.nodes) {
		const pin = pinned[n.id];
		const before = previous.get(n.id);
		if (pin) fixed.set(n.id, { x: pin[0], y: pin[1] });
		else if (before) fixed.set(n.id, before);
		else if (adding?.is(n.id)) dropped = n.id;
	}
	if (dropped && adding) {
		const size = sizes.get(dropped)!;
		const spot = freeSpot(
			{
				id: dropped,
				x: Math.round(adding.at.x - size.width / 2),
				y: Math.round(adding.at.y - size.height / 2),
				...size
			},
			[...fixed].map(([id, p]) => ({ id, ...p, ...sizes.get(id)! }))
		);
		fixed.set(dropped, { x: spot.x, y: spot.y });
	}
	return { fixed, dropped };
}

/** Every node's place: the ones kept, and the others laid out around them. */
export function allPlaces(
	graph: DiagramGraph,
	auto: Layout,
	fixed: Map<string, XY>
): Map<string, XY> {
	if (graph.nodes.every((n) => fixed.has(n.id))) return fixed;
	return placeAround(
		auto.nodes.map((p) => ({ id: p.node.id, x: p.x, y: p.y, width: p.width, height: p.height })),
		fixed
	);
}

/** A node as screen readers hear it, with its review mark (never colour alone). */
export function ariaOf(node: DiagramNode, mark: ReviewMark | null): string {
	const base = `${node.stereotype?.replace(/^<<|>>$/g, '') ?? node.kind} ${node.label}`;
	return mark ? `${base}, ${MARK_WORDS[mark].said}` : base;
}

export interface NodesInput {
	graph: DiagramGraph;
	view: DiagramView;
	direction: Direction;
	sizes: Sizes;
	places: ReadonlyMap<string, XY>;
	/** The model element a node draws. */
	elementOf: (node: DiagramNode) => ModelElement | undefined;
	/** Whether the element can be changed here. */
	editable: (element: ModelElement) => boolean;
	/** The key of the element selected in the workbench. */
	selectedKey: string | undefined;
	/** The nodes selected on the canvas. */
	selected: ReadonlySet<string>;
	markOf: (id: string | undefined) => ReviewMark | null;
}

export function drawnNodes(input: NodesInput): DrawnNode[] {
	const { graph, view, direction, sizes, places, selectedKey, markOf } = input;
	return graph.nodes.map((node) => {
		const element = input.elementOf(node);
		const mark = markOf(element?.id);
		return {
			id: node.id,
			type: 'sysml',
			position: places.get(node.id) ?? { x: 0, y: 0 },
			...sizes.get(node.id)!,
			selected: input.selected.has(node.id),
			data: {
				node,
				selected: !!element && element.key === selectedKey,
				direction,
				view,
				editable: !!element && input.editable(element),
				elementKey: element?.key ?? null,
				name: element?.label ?? null,
				elementId: element?.id ?? null,
				review: mark
			},
			ariaLabel: ariaOf(node, mark)
		};
	});
}

/** Which lines' labels open a form: transitions (not the initial one) and decision branches. */
export function hasForm(
	line: DiagramGraph['edges'][number],
	graph: DiagramGraph,
	view: DiagramView
): boolean {
	if (!line.element || line.element.end_byte === undefined) return false;
	if (view === 'states') {
		const from = graph.nodes.find((n) => n.id === line.source);
		return line.kind === 'transition' && from?.kind !== 'initial_state';
	}
	return view === 'actions' && !!line.label && /^\[.*\]$/.test(line.label);
}

export function drawnEdges(
	graph: DiagramGraph,
	view: DiagramView,
	auto: Layout,
	editable: boolean
): DrawnEdge[] {
	const autoAt = new Map(auto.nodes.map((p) => [p.node.id, { x: p.x, y: p.y }]));
	const labels = new Map(graph.nodes.map((n) => [n.id, n.label]));
	const labelOf = (id: string) => labels.get(id) ?? id;
	// Border ports a line can end on (interconnection views), by node.
	const portsOf = new Map(graph.nodes.map((n) => [n.id, portAnchors(n, view)]));
	const handleOf = (node: string, key: string | undefined) =>
		key && portsOf.get(node)?.has(key) ? `port:${key}` : undefined;
	return graph.edges
		.map((e, index) => ({ e, index }))
		.filter(({ e }) => labels.has(e.source) && labels.has(e.target))
		.map(({ e, index }, i) => {
			// Drawn from the general end (laid out above), so the line leaves its bottom.
			const reversed = UPWARD.has(e.kind);
			const route = auto.routes.get(index);
			const from = autoAt.get(reversed ? e.target : e.source);
			const to = autoAt.get(reversed ? e.source : e.target);
			const ends = [handleOf(e.source, e.source_port), handleOf(e.target, e.target_port)];
			const [sourceHandle, targetHandle] = reversed ? ends.reverse() : ends;
			return {
				id: `${e.kind}:${e.source}:${e.target}:${i}`,
				source: reversed ? e.target : e.source,
				target: reversed ? e.source : e.target,
				...(sourceHandle ? { sourceHandle } : {}),
				...(targetHandle ? { targetHandle } : {}),
				type: 'sysml',
				ariaLabel: `${e.kind.replace(/_/g, ' ')} from ${labelOf(e.source)} to ${labelOf(e.target)}`,
				data: {
					kind: e.kind,
					label: e.label,
					reversed,
					...(e.element ? { element: e.element } : {}),
					editable: editable && hasForm(e, graph, view),
					sourcePort: !!sourceHandle,
					targetPort: !!targetHandle,
					straight: view === 'usecases',
					route: route && from && to ? { ...route, from, to } : undefined
				}
			};
		});
}

export interface Bounds {
	x: number;
	y: number;
	width: number;
	height: number;
}

/**
 * What the drawing covers: its nodes and boundaries, and the routes and
 * labels ELK placed beside them (or only those of `focus`, or just the
 * labels of its lines).
 */
export function drawingBounds(
	nodes: readonly DrawnNode[],
	edges: readonly DrawnEdge[],
	boundaries: readonly Omit<Box, 'id'>[],
	focus?: Focus,
	labelsOnly = false
): Bounds | null {
	const xs: number[] = [];
	const ys: number[] = [];
	for (const n of nodes) {
		if (labelsOnly || (focus && !focus.nodes.has(n.id))) continue;
		xs.push(n.position.x, n.position.x + (n.width ?? 0));
		ys.push(n.position.y, n.position.y + (n.height ?? 0));
	}
	for (const b of focus ? [] : boundaries) {
		xs.push(b.x, b.x + b.width);
		ys.push(b.y, b.y + b.height);
	}
	for (const e of edges) {
		const route = e.data?.route;
		if (!route || (focus && !focus.lines.has(`${e.source}>${e.target}`))) continue;
		for (const p of labelsOnly ? [] : route.points) {
			xs.push(p.x);
			ys.push(p.y);
		}
		if (route.label) {
			const half = labelWidth(edgeText(e.data!.kind, e.data!.label)) / 2;
			xs.push(route.label.x - half, route.label.x + half);
			ys.push(route.label.y - LABEL_HEIGHT / 2, route.label.y + LABEL_HEIGHT / 2);
		}
	}
	if (!xs.length) return null;
	const x = Math.min(...xs);
	const y = Math.min(...ys);
	return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/**
 * The zoom and place that show the drawing in a canvas whose top `top`
 * pixels are covered. On a narrow screen a drawing too small to read whole
 * is shown from its `first` box, or at what an edit `changed` (`changedLabel`
 * when that doesn't fit either).
 */
export function viewportFor(
	bounds: Bounds,
	canvas: { width: number; height: number; top: number },
	changed: Bounds | null,
	changedLabel: Bounds | null,
	first: Bounds | null = null
): Viewport {
	const { width, height, top } = canvas;
	const narrow = width < NARROW;
	const whole = getViewportForBounds(
		bounds,
		width,
		height - top,
		0.15,
		FIT.maxZoom,
		narrow ? FIT.padding : 0.08
	);
	if (!narrow || whole.zoom >= READABLE_ZOOM) return { ...whole, y: whole.y + top };
	const zoom = READABLE_ZOOM;
	// A new line longer than the screen: its label, where it can be changed.
	const long = changed && (changed.width * zoom > width || changed.height * zoom > height - top);
	const at = (long && changedLabel) || changed || bounds;
	const spareX = width - at.width * zoom;
	const spareY = height - top - at.height * zoom;
	const view = {
		zoom,
		x: (spareX > 0 ? spareX / 2 : 12) - at.x * zoom,
		y: top + (changed && spareY > 0 ? spareY / 2 : 8) - at.y * zoom
	};
	// Its corner may be empty: then the first box, in the middle.
	if (first && !changed) {
		if (view.x + (first.x + first.width) * zoom > width - 12)
			view.x = width / 2 - (first.x + first.width / 2) * zoom;
		if (view.y + (first.y + first.height) * zoom > height - 12) view.y = top + 8 - first.y * zoom;
	}
	return view;
}
