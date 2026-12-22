/** Lines drawn between the nodes of a state or action diagram, as the canvas draws them. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import { buildTree, collectElements } from '#lib/project/elements.ts';
import type { Workspace } from '#lib/project/workspace.svelte.ts';
import { Behavior, refOf, type BehaviorForm, type Canvas } from './behavior.svelte.ts';
import { drawnEdges, drawnNodes, layouts } from './drawing.ts';
import { ownersOf, resolveNode } from './model.ts';
import type { XY } from './positions.ts';
import type { Plan } from './relationships.ts';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const PATH = 'model/M.sysml';
const LAMP = `package M {
	state def Lamp {
		entry; then off;
		state off;
		state on;
		transition off if true then on;
	}
}
`;
const CHECK = `package M {
	action def Check {
		attribute ok : ScalarValues::Boolean;
		first start;
		then action look;
		then decide pick;
		if ok then done;
		action fix;
	}
}
`;

/** A diagram of one file: edits are written to it, and it is drawn again. */
async function draw(view: 'states' | 'actions', scope: string, text: string) {
	const lay = layouts();
	const focused: (string | undefined)[] = [];
	const canvas = {
		view,
		behavior: true,
		elementOf: (id: string) => {
			const node = canvas.nodes.find((n) => n.id === id);
			return resolveNode(
				id,
				node?.data.node.is_definition,
				scope,
				canvas.ctx.elements,
				canvas.ctx.owners
			);
		},
		formAt: (p: XY) => p,
		underNode: () => ({ x: 7, y: 7 }),
		focusNode: (id: string | undefined) => void focused.push(id),
		settle: () => redraw(),
		apply: async (plan: Plan) => {
			for (const step of plan.steps) {
				if (step.kind !== 'patch') return `unexpected ${step.kind}`;
				text = step.after;
			}
			await redraw();
			return null;
		}
	} as unknown as { -readonly [K in keyof Canvas]: Canvas[K] };
	const redraw = async () => {
		const files = [{ path: PATH, text }];
		const analyses = host.analyzeProject(files);
		const elements = collectElements(analyses);
		canvas.ctx = {
			elements,
			owners: ownersOf(buildTree(elements)),
			textOf: (path) => (path === PATH ? text : undefined),
			analyses
		};
		canvas.workspace = { elements, current: () => undefined } as unknown as Workspace;
		const graph = host.diagram(view, files, scope);
		const auto = await lay(graph, 'DOWN', view);
		canvas.nodes = drawnNodes({
			graph,
			view,
			direction: 'DOWN',
			sizes: new Map(),
			places: new Map(),
			elementOf: () => undefined,
			editable: () => true,
			selectedKey: undefined,
			selected: new Set(),
			markOf: () => null
		});
		canvas.edges = drawnEdges(graph, view, auto, true);
	};
	await redraw();
	const idOf = (kindOrName: string) =>
		canvas.nodes.find((n) => n.data.node.kind === kindOrName || n.data.node.label === kindOrName)!
			.id;
	return { canvas, behavior: new Behavior(canvas), idOf, focused, text: () => text };
}

const as = <K extends BehaviorForm['kind']>(form: BehaviorForm | null, kind: K) => {
	expect(form?.kind).toBe(kind);
	return form as Extract<BehaviorForm, { kind: K }>;
};

describe('drawing on a state diagram', () => {
	it('a line between states asks for the transition, then writes it', async () => {
		const { behavior, idOf, focused, text } = await draw('states', 'M::Lamp', LAMP);
		await behavior.link(idOf('on'), idOf('off'), { x: 1, y: 2 });
		const form = as(behavior.form, 'transition');
		expect(form).toMatchObject({ from: 'on', to: 'off', submit: 'Add transition', x: 1, y: 2 });
		const plan = form.plan({ trigger: { kind: 'none' }, guard: 'false', effect: '' });
		if (typeof plan === 'string') throw new Error(plan);
		expect(await behavior.submit(plan)).toBeNull();
		expect(text()).toMatch(/on\s+if false\s+then off/);
		expect(behavior.form).toBeNull();
		expect(focused).toEqual([idOf('on')]);
	});

	it('a line from the start says where the machine starts, with no form', async () => {
		const { behavior, idOf, text } = await draw('states', 'M::Lamp', LAMP);
		await behavior.link(idOf('initial_state'), idOf('on'), { x: 0, y: 0 });
		expect(behavior.form).toBeNull();
		await expect.poll(text).toMatch(/entry; then on;/);
	});

	it('an existing line opens with what it says, and is changed in place', async () => {
		const { behavior, canvas, idOf, text } = await draw('states', 'M::Lamp', LAMP);
		const line = canvas.edges.find((e) => e.source === idOf('off') && e.target === idOf('on'))!;
		expect(behavior.lineNow(refOf(line))).toBe(line);
		expect(behavior.linesAt(idOf('on'))).toHaveLength(1);
		await behavior.edit(line.id);
		const form = as(behavior.form, 'transition');
		expect(form).toMatchObject({ submit: 'Save', x: 7, initial: { guard: 'true' } });
		const plan = form.plan({ ...form.initial, guard: 'false' });
		if (typeof plan === 'string') throw new Error(plan);
		await behavior.submit(plan);
		expect(text()).toMatch(/off\s+if false\s+then on/);
		expect(text().match(/transition/g)).toHaveLength(1);
	});

	it('says so when the line has gone while its form was open', async () => {
		const { behavior, canvas, idOf } = await draw('states', 'M::Lamp', LAMP);
		const line = canvas.edges.find((e) => e.source === idOf('off') && e.target === idOf('on'))!;
		await behavior.edit(line.id);
		const form = as(behavior.form, 'transition');
		canvas.edges = [];
		expect(form.plan(form.initial)).toBe('This line is no longer in the model.');
	});

	it('opens what a state does', async () => {
		const { behavior, idOf } = await draw('states', 'M::Lamp', LAMP);
		await behavior.openState(idOf('on'));
		expect(as(behavior.form, 'state').state.label).toBe('on');
	});
});

describe('drawing on an action diagram', () => {
	it('a line from a decision asks for the branch, any other is the next step', async () => {
		const { behavior, idOf, text } = await draw('actions', 'M::Check', CHECK);
		await behavior.link(idOf('pick'), idOf('fix'), { x: 0, y: 0 });
		const form = as(behavior.form, 'branch');
		expect(form).toMatchObject({ from: 'pick', to: 'fix', submit: 'Add branch' });
		expect(form.values).toContain('ok');
		const plan = form.plan('not ok');
		if (typeof plan === 'string') throw new Error(plan);
		expect(await behavior.submit(plan)).toBeNull();
		expect(text()).toMatch(/if not ok then fix/);
		await behavior.link(idOf('fix'), idOf('look'), { x: 0, y: 0 });
		expect(behavior.form).toBeNull();
		expect(text()).toMatch(/fix[\s\S]*then look/);
	});
});
