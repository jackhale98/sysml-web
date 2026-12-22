/**
 * Action flows in swimlanes: who does each step as the model says it, the
 * columns, the lines between them, and giving a step to another part.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import type { DiagramGraph } from '#lib/engine/types.ts';
import { buildTree, collectElements } from '#lib/project/elements.ts';
import { hasLanes, LANE, laneLayout, laneOf, NOBODY } from './laneLayout.ts';
import { layout } from './layout.ts';
import { ownersOf } from './model.ts';
import { performerChoices, performerOf, planPerformer } from './performerEdits.ts';
import type { ModelContext, Plan } from './relationships.ts';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const PATH = 'model/Flight.sysml';
const START = `package Demo {
    action def Flight {
        action climb;
        action look;
        action drop;
        action land;
        action park;
        fork split;
        join both;
        first start then climb;
        first climb then split;
        first split then look;
        first split then drop;
        first look then both;
        first drop then both;
        first both then land;
        first land then park;
        first park then done;
    }
    part drone {
        perform action flight : Flight;
        part autopilot;
        part camera;
        part gripper {
            perform flight.drop;
        }
    }
    allocate drone.flight.climb to drone.autopilot;
    allocate drone.flight.look to drone.camera;
    allocate drone.flight.land to drone.autopilot;
}
`;

class Project {
	text = START;
	ctx!: ModelContext;
	graph!: DiagramGraph;
	constructor() {
		this.analyse();
	}
	private analyse() {
		const files = [{ path: PATH, text: this.text }];
		const analyses = host.analyzeProject(files);
		const elements = collectElements(analyses);
		this.ctx = {
			elements,
			owners: ownersOf(buildTree(elements)),
			textOf: (path) => (path === PATH ? this.text : undefined),
			analyses
		};
		this.graph = host.diagram('actions', files, 'Flight');
	}
	apply(plan: Plan | string): this {
		if (typeof plan === 'string') throw new Error(plan);
		for (const step of plan.steps) {
			if (step.kind !== 'patch') throw new Error(`unexpected ${step.kind}`);
			this.text = step.after;
		}
		this.analyse();
		const problems = this.ctx.analyses.flatMap((a) =>
			[...a.model.syntax_errors, ...a.diagnostics].map((d) => d.message)
		);
		expect(problems, this.text).toEqual([]);
		return this;
	}
	el = (name: string) => this.ctx.elements.find((e) => e.label === name && e.file === PATH)!;
	node = (id: string) => this.graph.nodes.find((n) => n.id === id)!;
	give = (step: string, to: string | null) =>
		planPerformer(this.el(step), this.node(step), to ? this.el(to) : null, this.ctx);
	lanes = () => this.graph.subgraphs.map((s) => [s.label, s.node_ids]);
}

describe('who does each step', () => {
	it('is what it is allocated to, else the part that performs it', () => {
		const p = new Project();
		expect(p.lanes()).toEqual([
			['autopilot', ['climb', 'land']],
			['camera', ['look']],
			['gripper', ['drop']]
		]);
		expect(performerOf(p.node('drop'), p.ctx)?.label).toBe('gripper');
		expect(p.node('drop').performer?.allocation).toBeUndefined();
		expect(p.node('park').performer).toBeUndefined();
	});

	it('changes in the allocation that says it, written the same way', () => {
		const p = new Project();
		p.apply(p.give('climb', 'camera'));
		expect(p.text).toContain('allocate drone.flight.climb to drone.camera;');
		expect(p.text).not.toContain('flight.climb to drone.autopilot');
		p.apply(p.give('look', null));
		expect(p.text).not.toContain('flight.look');
		expect(p.lanes()).toEqual([
			['camera', ['climb']],
			['gripper', ['drop']],
			['autopilot', ['land']]
		]);
	});

	it('is written as an allocation for a step nobody does', () => {
		const p = new Project();
		p.apply(p.give('park', 'autopilot'));
		expect(p.text).toMatch(/allocate \S*park to \S*autopilot;/);
		expect(p.lanes()[0]).toEqual(['autopilot', ['climb', 'land', 'park']]);
		expect(p.give('park', 'autopilot')).toBe('autopilot already does park.');
	});

	it('that performs it is changed where it is performed', () => {
		const p = new Project();
		expect(p.give('drop', null)).toMatch(/gripper performs drop/);
	});

	it('offers the parts that do some of it first', () => {
		const p = new Project();
		expect(performerChoices(p.graph.nodes, p.ctx).map((c) => c.label)).toEqual([
			'drone.autopilot',
			'drone.camera',
			'drone.gripper',
			'drone'
		]);
	});
});

describe('the lanes', () => {
	it('hold control nodes with the step they follow, and what nobody does', () => {
		const lanes = laneOf(new Project().graph);
		const [autopilot] = new Project().graph.subgraphs;
		for (const id of ['__initial__', 'climb', 'split', 'land'])
			expect(lanes.get(id), id).toBe(autopilot!.id);
		// The join goes with a step before it, not with the one after.
		expect(lanes.get('both')).not.toBe(autopilot!.id);
		expect(lanes.get('park')).toBe(NOBODY);
		expect(lanes.get('__final__')).toBe(NOBODY);
	});

	it('are drawn side by side, each around its steps, with no line through another step', async () => {
		const { graph } = new Project();
		expect(hasLanes(graph)).toBe(true);
		const drawn = laneLayout(graph, await layout(graph, 'DOWN', 'actions'));
		expect(drawn.lanes.map((l) => l.label)).toEqual([
			'autopilot',
			'camera',
			'gripper',
			'Not allocated'
		]);
		drawn.lanes.slice(1).forEach((l, i) => {
			expect(l.x).toBe(drawn.lanes[i]!.x + drawn.lanes[i]!.width - LANE.line);
			expect([l.y, l.height]).toEqual([drawn.lanes[0]!.y, drawn.lanes[0]!.height]);
		});
		const lanes = laneOf(graph);
		for (const n of drawn.nodes) {
			const lane = drawn.lanes.find((l) => l.id === lanes.get(n.node.id))!;
			expect(n.x).toBeGreaterThan(lane.x);
			expect(n.x + n.width).toBeLessThan(lane.x + lane.width);
			expect(n.y).toBeGreaterThan(lane.y);
			expect(n.y + n.height).toBeLessThan(lane.y + lane.height);
		}
		expect(drawn.routes.size).toBe(graph.edges.length);
		for (const [i, { points }] of drawn.routes) {
			const edge = graph.edges[i]!;
			for (const n of drawn.nodes) {
				if (n.node.id === edge.source || n.node.id === edge.target) continue;
				points.slice(1).forEach((q, j) => {
					const at = points[j]!;
					const through =
						Math.max(at.x, q.x) >= n.x &&
						Math.min(at.x, q.x) <= n.x + n.width &&
						Math.max(at.y, q.y) >= n.y &&
						Math.min(at.y, q.y) <= n.y + n.height;
					expect(through, `${edge.source} to ${edge.target} runs through ${n.node.id}`).toBe(false);
				});
			}
		}
	});
});
