/**
 * A diagram as a picture without a canvas: the engine's graph laid out and
 * arranged as its canvas would show it (places set by hand, what it hides,
 * its swimlanes), then drawn by the same code as an exported file.
 */
import { getSmoothStepPath, Position } from '@xyflow/svelte';
import type { DiagramGraph, DiagramView } from '#lib/engine/types.ts';
import { roundedPath } from '#lib/sim/layout.ts';
import { allPlaces, directionOf } from '../drawing.ts';
import { hasLanes, laneLayout } from '../laneLayout.ts';
import { edgeText, layout, movedRoute, nodeSize, portAnchors, UPWARD, type XY } from '../layout.ts';
import { notationOf } from '../notation.ts';
import type { DiagramPositions, DiagramShown } from '../positions.ts';
import { layoutSequence } from '../sequenceLayout.ts';
import { boundaries, outlineOf, straightLine } from '../useCaseLayout.ts';
import { withoutHidden } from '../viewEdits.ts';
import { sequenceMeasure, sequenceSvg } from './sequence.ts';
import {
	buildSvg,
	type BuiltSvg,
	type ExportEdge,
	type IconShape,
	type SvgOptions
} from './svg.ts';

/** How the person arranged a diagram (`layout/diagrams.json`). */
export interface Arranged {
	pinned?: DiagramPositions;
	shown?: DiagramShown;
}

export interface PictureOptions extends SvgOptions {
	/** The icon shown before a node's keyword, by kind; none without it. */
	icon?: (kind: string) => IconShape[] | undefined;
}

export async function drawPicture(
	whole: DiagramGraph,
	view: DiagramView,
	{ pinned = {}, shown }: Arranged = {},
	options: PictureOptions = {}
): Promise<BuiltSvg> {
	const { icon, ...svgOptions } = options;
	const iconFor = (node: DiagramGraph['nodes'][number]) =>
		icon?.(notationOf(node, view).base.replace(/ /g, '_'));
	if (view === 'sequence') {
		const drawn = layoutSequence(whole, options.measure && sequenceMeasure(options.measure));
		return sequenceSvg(drawn, {
			...svgOptions,
			icons: drawn.lifelines.map((l) => iconFor(l.node))
		});
	}

	const graph = withoutHidden(whole, shown?.hidden ?? []);
	const inLanes = view === 'actions' && !!shown?.lanes && hasLanes(graph);
	const direction = inLanes ? 'DOWN' : directionOf(graph, view);
	const plain = await layout(graph, direction, view);
	const laned = inLanes ? laneLayout(graph, plain) : null;
	const auto = laned ?? plain;
	const fixed = new Map<string, XY>(
		inLanes
			? []
			: graph.nodes.flatMap((n) => {
					const at = pinned[n.id];
					return at ? [[n.id, { x: at[0], y: at[1] }] as const] : [];
				})
	);
	const places = allPlaces(graph, auto, fixed);
	const laidOut = new Map(auto.nodes.map((p) => [p.node.id, p]));
	const boxes = new Map(
		graph.nodes.map((n) => [
			n.id,
			{ ...(places.get(n.id) ?? { x: 0, y: 0 }), ...nodeSize(n, view) }
		])
	);
	const nodeOf = new Map(graph.nodes.map((n) => [n.id, n]));

	/** Where a line drawn afresh leaves a box or meets it: at its port, else in the middle of a side. */
	const end = (id: string, port: string | undefined, leaving: boolean) => {
		const box = boxes.get(id)!;
		const at = port ? portAnchors(nodeOf.get(id)!, view).get(port) : undefined;
		if (at)
			return {
				x: box.x + at.x,
				y: box.y + at.y,
				side: at.side === 'left' ? Position.Left : Position.Right
			};
		return direction === 'DOWN'
			? {
					x: box.x + box.width / 2,
					y: box.y + (leaving ? box.height : 0),
					side: leaving ? Position.Bottom : Position.Top
				}
			: {
					x: box.x + (leaving ? box.width : 0),
					y: box.y + box.height / 2,
					side: leaving ? Position.Right : Position.Left
				};
	};
	/** Whether a node is where the layout put it, so the routes to it hold. */
	const still = (id: string) => {
		const [a, b] = [laidOut.get(id), boxes.get(id)];
		return !!a && !!b && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5;
	};

	const edges = graph.edges.flatMap((e, i): ExportEdge[] => {
		if (!boxes.has(e.source) || !boxes.has(e.target)) return [];
		// Drawn from the general end, as it is laid out.
		const reversed = UPWARD.has(e.kind);
		const ends = [
			{ id: e.source, port: e.source_port },
			{ id: e.target, port: e.target_port }
		];
		const [from, to] = (reversed ? ends.reverse() : ends) as [
			(typeof ends)[number],
			(typeof ends)[number]
		];
		const laid = auto.routes.get(i);
		const route =
			laid && e.source === e.target
				? movedRoute(laid, {
						x: boxes.get(e.source)!.x - laidOut.get(e.source)!.x,
						y: boxes.get(e.source)!.y - laidOut.get(e.source)!.y
					})
				: still(e.source) && still(e.target)
					? laid
					: undefined;
		let path: string;
		let labelAt: XY | null = null;
		if (view === 'usecases') {
			const [a, b] = straightLine(
				outlineOf(nodeOf.get(from.id)!, boxes.get(from.id)!),
				outlineOf(nodeOf.get(to.id)!, boxes.get(to.id)!)
			);
			path = `M${a.x} ${a.y} L${b.x} ${b.y}`;
		} else if (route) {
			path = roundedPath(route.points, 6);
			labelAt = route.label;
		} else {
			const a = end(from.id, from.port, true);
			const b = end(to.id, to.port, false);
			const [d, x, y] = getSmoothStepPath({
				sourceX: a.x,
				sourceY: a.y,
				sourcePosition: a.side,
				targetX: b.x,
				targetY: b.y,
				targetPosition: b.side,
				borderRadius: 6
			});
			path = d;
			labelAt = { x, y };
		}
		return [{ kind: e.kind, path, reversed, text: edgeText(e.kind, e.label), labelAt }];
	});

	const frames =
		view === 'usecases'
			? boundaries(
					graph.subgraphs,
					[...boxes].map(([id, box]) => ({ id, ...box }))
				)
			: (laned?.lanes ?? []);
	return buildSvg(
		{
			title: graph.title,
			view,
			nodes: graph.nodes.map((node) => ({
				id: node.id,
				...boxes.get(node.id)!,
				node,
				icon: iconFor(node)
			})),
			edges,
			...(frames.length ? { boundaries: frames } : {})
		},
		svgOptions
	);
}
