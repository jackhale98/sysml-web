import { beforeAll, describe, expect, it } from 'vitest';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import { layout, nodeSize } from '../layout.ts';
import { drawPicture } from './picture.ts';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 120_000);

const MACHINE = `package P {
	state def Pump {
		entry; then idle;
		state idle;
		state running;
		transition start first idle accept Go then running;
		transition tick first running accept after 5 [SI::s] then running;
	}
	item def Go;

	action def Work {
		first start;
		then action one;
		then action two;
	}

}`;
const graphOf = (view: 'states' | 'actions', scope: string) =>
	host.diagram(view, [{ path: 'p.sysml', text: MACHINE }], scope);

describe('a transition from a state to itself', () => {
	it('is a loop beside the state, its label clear of the box', async () => {
		const graph = graphOf('states', 'Pump');
		const { nodes, routes } = await layout(graph, 'DOWN', 'states');
		const at = graph.edges.findIndex((e) => e.source === e.target);
		const route = routes.get(at)!;
		const box = nodes.find((n) => n.node.id === graph.edges[at]!.source)!;
		expect(route.points.length).toBeGreaterThanOrEqual(4);
		const inside = (p: { x: number; y: number }) =>
			p.x > box.x && p.x < box.x + box.width && p.y > box.y && p.y < box.y + box.height;
		expect(route.points.some(inside)).toBe(false);
		expect(inside(route.label!)).toBe(false);
	});

	it('goes where the state is moved to', async () => {
		const graph = graphOf('states', 'Pump');
		const id = graph.edges.find((e) => e.source === e.target)!.source;
		const label = (svg: string) =>
			/<text x="([\d.-]+)"[^>]*>after 5[^<]*</.exec(svg)?.[1] ?? expect.fail('no label');
		const { nodes } = await layout(graph, 'DOWN', 'states');
		const was = nodes.find((n) => n.node.id === id)!;
		const plain = await drawPicture(graph, 'states');
		const moved = await drawPicture(graph, 'states', { pinned: { [id]: [was.x + 500, was.y] } });
		expect(Number(label(moved.svg)) - Number(label(plain.svg))).toBeCloseTo(500, 0);
	});
});

it('draws every node of the graph at its size', async () => {
	const graph = graphOf('actions', 'Work');
	const { svg, width } = await drawPicture(graph, 'actions');
	for (const n of graph.nodes.filter((n) => n.kind === 'action')) {
		expect(svg).toContain(`>${n.label}<`);
		expect(width).toBeGreaterThan(nodeSize(n, 'actions').width);
	}
});
