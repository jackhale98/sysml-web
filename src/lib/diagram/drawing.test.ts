import { describe, expect, it } from 'vitest';
import type { DiagramGraph } from '#lib/engine/types.ts';
import type { ModelElement } from '#lib/project/elements.ts';
import {
	addedTo,
	allPlaces,
	directionOf,
	drawingBounds,
	drawnEdges,
	drawnNodes,
	hasForm,
	keptPlaces,
	layouts,
	sameShape,
	shapeOf,
	viewportFor
} from './drawing.ts';

type Line = Partial<DiagramGraph['edges'][number]> & { source: string; target: string };
const graphOf = (ids: string[], lines: Line[] = []) =>
	({
		title: 'gv [A]',
		nodes: ids.map((id) => ({
			id,
			label: id,
			kind: 'part',
			is_definition: false,
			stereotype: null,
			attributes: []
		})),
		edges: lines.map((l) => ({ kind: 'composition', label: null, ...l })),
		subgraphs: []
	}) as unknown as DiagramGraph;
const sizes = (ids: string[]) => new Map(ids.map((id) => [id, { width: 100, height: 40 }]));

describe('which way a diagram reads', () => {
	const wide = (n: number, kind: string) =>
		graphOf(
			[],
			Array.from({ length: n }, (_, i) =>
				kind === 'composition'
					? { source: 'a', target: `b${i}`, kind }
					: { source: `b${i}`, target: 'a', kind }
			) as Line[]
		);

	it('goes down, unless one box has many below it', () => {
		expect(directionOf(wide(5, 'composition'), 'general')).toBe('DOWN');
		expect(directionOf(wide(6, 'composition'), 'general')).toBe('RIGHT');
		// A specialization is drawn under its general end.
		expect(directionOf(wide(6, 'specialization'), 'general')).toBe('RIGHT');
		expect(directionOf(wide(1, 'composition'), 'interconnection')).toBe('RIGHT');
	});
});

describe('what an edit adds', () => {
	it('is the new boxes and lines, whatever the labels say', () => {
		const before = shapeOf(graphOf(['a', 'b'], [{ source: 'a', target: 'b', label: 'x' }]));
		const relabelled = shapeOf(graphOf(['a', 'b'], [{ source: 'a', target: 'b', label: 'y' }]));
		expect(sameShape(before, relabelled)).toBe(true);
		expect(sameShape(null, before)).toBe(false);
		const now = shapeOf(
			graphOf(
				['a', 'b', 'c'],
				[
					{ source: 'a', target: 'b' },
					{ source: 'b', target: 'c' }
				]
			)
		);
		expect(addedTo(before, now)).toEqual({ nodes: new Set(['c']), lines: new Set(['b>c']) });
		expect(addedTo(null, now)).toBeUndefined();
	});
});

describe('where nodes go', () => {
	const ids = ['pinned', 'was', 'new'];

	it('is where they are pinned, else where they were', () => {
		const { fixed, dropped } = keptPlaces(
			graphOf(ids),
			sizes(ids),
			{ pinned: [5, 6] },
			new Map([
				['pinned', { x: 1, y: 1 }],
				['was', { x: 300, y: 0 }]
			]),
			null
		);
		expect(Object.fromEntries(fixed)).toEqual({ pinned: { x: 5, y: 6 }, was: { x: 300, y: 0 } });
		expect(dropped).toBeNull();
	});

	it('puts an added one at the point, but not on top of another', () => {
		const add = (at: { x: number; y: number }) =>
			keptPlaces(graphOf(ids), sizes(ids), { pinned: [0, 0], was: [300, 0] }, new Map(), {
				is: (id) => id === 'new',
				at
			});
		expect(add({ x: 200, y: 400 })).toMatchObject({ dropped: 'new' });
		expect(add({ x: 200, y: 400 }).fixed.get('new')).toEqual({ x: 150, y: 380 });
		const { x, y } = add({ x: 50, y: 20 }).fixed.get('new')!;
		expect(x < 100 && y < 40 && x > -100 && y > -40).toBe(false);
	});

	it('lays the others out around the ones that keep their place', async () => {
		const graph = graphOf(['a', 'b'], [{ source: 'a', target: 'b' }]);
		const lay = layouts();
		const auto = await lay(graph, 'DOWN', 'general');
		expect(await lay(graph, 'DOWN', 'general')).toBe(auto);
		expect(await lay(graph, 'RIGHT', 'general')).not.toBe(auto);
		const places = allPlaces(graph, auto, new Map([['a', { x: 1000, y: 1000 }]]));
		expect(places.get('a')).toEqual({ x: 1000, y: 1000 });
		expect(places.get('b')!.y).toBeGreaterThan(1000);
	});
});

describe('what is drawn', () => {
	const element = { key: 'f@1', id: 'e1', label: 'Rover' } as ModelElement;

	it('says what each node stands for, and its review mark aloud', () => {
		const [a, b] = drawnNodes({
			graph: graphOf(['a', 'b']),
			view: 'general',
			direction: 'DOWN',
			sizes: sizes(['a', 'b']),
			places: new Map([['a', { x: 1, y: 2 }]]),
			elementOf: (n) => (n.id === 'a' ? element : undefined),
			editable: () => true,
			selectedKey: 'f@1',
			selected: new Set(['b']),
			markOf: (id) => (id ? 'added' : null)
		});
		expect(a).toMatchObject({ position: { x: 1, y: 2 }, width: 100, selected: false });
		expect(a!.data).toMatchObject({ selected: true, editable: true, name: 'Rover' });
		expect(a!.ariaLabel).toMatch(/^part a, /);
		expect(b).toMatchObject({ selected: true, ariaLabel: 'part b' });
		expect(b!.data).toMatchObject({ selected: false, editable: false, elementKey: null });
	});

	it('draws a specialization from its general end, and no line to what is not there', async () => {
		const graph = graphOf(
			['a', 'b'],
			[
				{ source: 'a', target: 'b', kind: 'specialization' },
				{ source: 'a', target: 'gone' }
			]
		);
		const auto = await layouts()(
			graphOf(['a', 'b'], [{ source: 'a', target: 'b' }]),
			'DOWN',
			'general'
		);
		const edges = drawnEdges(graph, 'general', auto, true);
		expect(edges).toHaveLength(1);
		expect(edges[0]).toMatchObject({
			source: 'b',
			target: 'a',
			ariaLabel: 'specialization from a to b',
			data: { reversed: true, editable: false }
		});
	});

	it('opens a form from transitions and decision branches only', () => {
		const at = { file: 'f', start_byte: 1, end_byte: 2 };
		const graph = graphOf(['s', 't']);
		graph.nodes[0]!.kind = 'initial_state' as never;
		const line = (l: Partial<Line>) =>
			({ source: 't', target: 's', kind: 'transition', label: null, element: at, ...l }) as never;
		expect(hasForm(line({}), graph, 'states')).toBe(true);
		expect(hasForm(line({ source: 's' }), graph, 'states')).toBe(false);
		expect(hasForm(line({ element: undefined }), graph, 'states')).toBe(false);
		expect(hasForm(line({ kind: 'succession', label: '[x > 1]' }), graph, 'actions')).toBe(true);
		expect(hasForm(line({ kind: 'succession', label: 'x' }), graph, 'actions')).toBe(false);
		expect(hasForm(line({}), graph, 'general')).toBe(false);
	});
});

describe('where to look', () => {
	const box = (id: string, x: number, y: number) =>
		({ id, position: { x, y }, width: 100, height: 40 }) as never;

	it('covers the nodes and boundaries, or only what changed', () => {
		const nodes = [box('a', 0, 0), box('b', 200, 100)];
		expect(drawingBounds(nodes, [], [])).toEqual({ x: 0, y: 0, width: 300, height: 140 });
		expect(drawingBounds(nodes, [], [{ x: -50, y: 0, width: 10, height: 500 }])).toEqual({
			x: -50,
			y: 0,
			width: 350,
			height: 500
		});
		const focus = { nodes: new Set(['b']), lines: new Set<string>() };
		expect(drawingBounds(nodes, [], [], focus)).toEqual({ x: 200, y: 100, width: 100, height: 40 });
		expect(drawingBounds([], [], [])).toBeNull();
	});

	it('fits a diagram below the toolbar, and stays readable on a phone', () => {
		const big = { x: 0, y: 0, width: 4000, height: 3000 };
		const desk = viewportFor(big, { width: 1200, height: 800, top: 60 }, null, null);
		expect(desk.zoom).toBeLessThan(0.65);
		expect(desk.y).toBeGreaterThanOrEqual(60);
		const phone = { width: 390, height: 700, top: 60 };
		expect(viewportFor(big, phone, null, null)).toEqual({ zoom: 0.65, x: 12, y: 68 });
		// With an empty corner, from its first box; one in sight changes nothing.
		const first = { x: 1000, y: 60, width: 100, height: 40 };
		const start = viewportFor(big, phone, null, null, first);
		expect(start.x + 1050 * 0.65).toBeCloseTo(195);
		expect(start.y).toBe(68);
		expect(viewportFor(big, phone, null, null, { ...first, x: 40 }).x).toBe(12);
		// After an edit, on what it drew; a line longer than the screen, on its label.
		const changed = { x: 1000, y: 1000, width: 100, height: 40 };
		const at = viewportFor(big, phone, changed, null);
		expect(at.x + (changed.x + 50) * at.zoom).toBeCloseTo(195);
		const long = { x: 0, y: 1000, width: 3000, height: 40 };
		expect(viewportFor(big, phone, long, changed)).toEqual(at);
	});
});
