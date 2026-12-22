/**
 * An action flow in swimlanes: a column for each part that does some of its
 * steps, with the steps in the order the plain layout gives them. A step
 * nobody does gets a lane of its own; a control node, the start and the end
 * go with the step they follow.
 */
import type { DiagramGraph } from '#lib/engine/types.ts';
import type { Layout, Placed, Route, XY } from './layout.ts';
import type { Boundary } from './useCaseLayout.ts';

/** A generous width per character of a lane's name (13px, semibold). */
const NAME_CHAR = 7.7;
export const LANE = { line: 1.5, pad: 28, title: 40, gap: 24, bottom: 24 };
/** The lane of steps nobody does yet. */
export const NOBODY = 'lane:';
const NOBODY_LABEL = 'Not allocated';

export interface LaneLayout extends Layout {
	lanes: Boundary[];
}

/** Whether the model says who does any of the steps. */
export const hasLanes = (graph: Pick<DiagramGraph, 'subgraphs'>) =>
	graph.subgraphs.some((s) => s.id.startsWith(NOBODY));

/** The lane of every node, by node id. */
export function laneOf(graph: DiagramGraph): Map<string, string> {
	const lanes = new Map<string, string>();
	for (const s of graph.subgraphs) for (const id of s.node_ids) lanes.set(id, s.id);
	const steps = graph.edges.filter((e) => e.kind !== 'containment');
	const parentOf = new Map(
		graph.edges.filter((e) => e.kind === 'containment').map((e) => [e.target, e.source])
	);
	const isStep = new Map(
		graph.nodes.map((n) => [n.id, n.kind === 'action' && !parentOf.has(n.id)])
	);
	// Steps first, so that what has no step of its own can follow theirs.
	for (const [id, step] of isStep) if (step && !lanes.has(id)) lanes.set(id, NOBODY);
	const before = (id: string) => [
		parentOf.get(id),
		...steps.filter((e) => e.target === id).map((e) => e.source)
	];
	const after = (id: string) => steps.filter((e) => e.source === id).map((e) => e.target);
	/** Take the lane of a neighbour, for as long as that settles any. */
	const follow = (neighbours: (id: string) => (string | undefined)[]) => {
		for (let found = true; found;) {
			found = false;
			for (const { id } of graph.nodes) {
				if (lanes.has(id)) continue;
				const lane = neighbours(id)
					.map((other) => other && lanes.get(other))
					.find(Boolean);
				if (lane) lanes.set(id, lane);
				found ||= !!lane;
			}
		}
	};
	// What it follows says it best; only a start follows nothing.
	follow(before);
	follow(after);
	follow(before);
	for (const n of graph.nodes) if (!lanes.has(n.id)) lanes.set(n.id, NOBODY);
	return lanes;
}

/** `plain` (laid out downwards), with every node moved into its lane. */
export function laneLayout(
	graph: DiagramGraph,
	plain: Layout,
	labelWidth = (label: string) => label.length * NAME_CHAR
): LaneLayout {
	const laneIds = laneOf(graph);
	const order = [
		...graph.subgraphs.map((s) => s.id).filter((id) => [...laneIds.values()].includes(id)),
		...([...laneIds.values()].includes(NOBODY) ? [NOBODY] : [])
	];
	const labels = new Map(graph.subgraphs.map((s) => [s.id, s.label]));
	const at = new Map<string, Placed>();
	const lanes: Boundary[] = [];
	const top = Math.min(...plain.nodes.map((n) => n.y));
	const bottom = Math.max(...plain.nodes.map((n) => n.y + n.height));
	let x = 0;
	for (const id of order) {
		const label = labels.get(id) ?? NOBODY_LABEL;
		const rows = rowsOf(plain.nodes.filter((n) => laneIds.get(n.node.id) === id));
		const widthOf = (row: Placed[]) =>
			row.reduce((sum, n) => sum + n.width, 0) + LANE.gap * (row.length - 1);
		const width = Math.max(labelWidth(label), ...rows.map(widthOf)) + 2 * LANE.pad;
		for (const row of rows) {
			let left = x + (width - widthOf(row)) / 2;
			for (const n of row) {
				at.set(n.node.id, { ...n, x: Math.round(left) });
				left += n.width + LANE.gap;
			}
		}
		lanes.push({
			id,
			label,
			x,
			y: top - LANE.title,
			width,
			height: bottom - top + LANE.title + LANE.bottom
		});
		// Neighbours share the line between them.
		x += width - LANE.line;
	}
	const nodes = plain.nodes.map((n) => at.get(n.node.id)!);
	return { nodes, lanes, routes: routesBetween(graph, at, lanes) };
}

/** Nodes beside each other in one lane, left to right as they were. */
function rowsOf(nodes: Placed[]): Placed[][] {
	const rows: { bottom: number; nodes: Placed[] }[] = [];
	for (const n of [...nodes].sort((a, b) => a.y - b.y)) {
		const row = rows.at(-1);
		if (row && n.y < row.bottom) {
			row.nodes.push(n);
			row.bottom = Math.max(row.bottom, n.y + n.height);
		} else rows.push({ bottom: n.y + n.height, nodes: [n] });
	}
	return rows.map((r) => r.nodes.sort((a, b) => a.x - b.x));
}

const STUB = 22;

/**
 * Lines down from one step to the next that keep clear of the boxes between
 * them: across just above the target or just below the source, else along
 * the edge of a lane.
 */
function routesBetween(
	graph: DiagramGraph,
	at: ReadonlyMap<string, Placed>,
	lanes: readonly Boundary[]
): Map<number, Route> {
	const routes = new Map<number, Route>();
	const boxes = [...at.values()];
	const channels = [...lanes.map((l) => l.x), lanes.at(-1)!.x + lanes.at(-1)!.width];
	graph.edges.forEach((e, i) => {
		const from = at.get(e.source);
		const to = at.get(e.target);
		if (!from || !to || from === to) return;
		const a = { x: from.x + from.width / 2, y: from.y + from.height };
		const b = { x: to.x + to.width / 2, y: to.y };
		const out = a.y + STUB;
		const into = b.y - STUB;
		const by = (...middle: XY[]) => [a, ...middle, b];
		const straight = Math.abs(a.x - b.x) < 1 && b.y > a.y ? [by()] : [];
		const across =
			b.y - a.y >= 2 * STUB
				? [into, out].map((y) => by({ x: a.x, y }, { x: b.x, y }))
				: b.y > a.y
					? [by({ x: a.x, y: (a.y + b.y) / 2 }, { x: b.x, y: (a.y + b.y) / 2 })]
					: [];
		// Lines along the same edge keep a little apart.
		const shift = (i % 3) * 6 - 6;
		const around = channels
			.map((x) => x + shift)
			.sort((p, q) => Math.abs(p - a.x) - Math.abs(q - a.x))
			.map((x) => by({ x: a.x, y: out }, { x, y: out }, { x, y: into }, { x: b.x, y: into }));
		const options = [...straight, ...across, ...around];
		const others = boxes.filter((n) => n !== from && n !== to);
		const points = options.find((o) => !others.some((n) => crosses(o, n))) ?? options[0]!;
		routes.set(i, { points, label: labelAt(points) });
	});
	return routes;
}

/** Whether an orthogonal line runs through a box, or touches it. */
function crosses(points: readonly XY[], box: Placed): boolean {
	return points.slice(1).some((q, i) => {
		const p = points[i]!;
		return (
			Math.max(p.x, q.x) >= box.x &&
			Math.min(p.x, q.x) <= box.x + box.width &&
			Math.max(p.y, q.y) >= box.y &&
			Math.min(p.y, q.y) <= box.y + box.height
		);
	});
}

/** A line's label sits in the middle of its longest stretch. */
function labelAt(points: readonly XY[]): XY {
	let best = { length: -1, x: 0, y: 0 };
	points.slice(1).forEach((q, i) => {
		const p = points[i]!;
		const length = Math.abs(q.x - p.x) + Math.abs(q.y - p.y);
		if (length > best.length) best = { length, x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
	});
	return { x: best.x, y: best.y };
}
