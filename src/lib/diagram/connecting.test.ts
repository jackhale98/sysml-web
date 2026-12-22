import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import { buildTree, collectElements } from '#lib/project/elements.ts';
import { toasts } from '#lib/ui/toasts.svelte.ts';
import type { Behavior, Canvas } from './behavior.svelte.ts';
import { Connecting } from './connecting.svelte.ts';
import { DiagramEditing } from './editing.svelte.ts';
import { ownersOf } from './model.ts';
import type { XY } from './positions.ts';
import type { Plan } from './relationships.ts';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const PATH = 'model/M.sysml';
const TEXT = `package M {
	part def Rover { part wheel : Wheel; }
	part def Wheel;
	part def Lamp;
	requirement def Tough;
	requirement safe;
}
`;

/** The canvas of a diagram that shows Rover and Wheel, but not the rest. */
function draw(behavior = false) {
	const analyses = host.analyzeProject([{ path: PATH, text: TEXT }]);
	const elements = collectElements(analyses);
	const find = (id: string) => elements.find((e) => e.label === id);
	const node = (id: string) => ({ id, data: { elementKey: find(id)?.key ?? null } });
	const focused: (string | undefined)[] = [];
	const canvas = {
		view: behavior ? 'states' : 'general',
		behavior,
		workspace: { elements },
		ctx: {
			elements,
			owners: ownersOf(buildTree(elements)),
			textOf: () => TEXT,
			analyses
		},
		nodes: [node('Rover'), node('Wheel'), node('stranger')],
		edges: [],
		elementOf: find,
		formAt: (p: XY, width?: number) => ({ x: p.x, y: width ?? 0 }),
		underNode: (id: string) => ({ x: id.length, y: 0 }),
		focusNode: (id: string | undefined) => void focused.push(id),
		settle: async () => {},
		apply: async (plan: Plan) => (plan.steps.length ? null : 'Nothing to do.')
	} as unknown as Canvas;
	const editing = new DiagramEditing({ rename: async () => null, menu: () => {} });
	const link = vi.fn();
	const connecting = new Connecting(canvas, editing, { link } as unknown as Behavior);
	return { connecting, editing, focused, link };
}

describe('connecting elements', () => {
	it('offers what the diagram shows first, then the rest of the model by kind', () => {
		const { connecting } = draw();
		const targets = connecting.targets('Rover');
		expect(targets[0]).toMatchObject({ id: 'Wheel', group: 'On this diagram' });
		const groups = targets.map((t) => t.group);
		expect(groups.filter((g, i) => groups.indexOf(g) === i)).toEqual(
			['On this diagram', 'Requirements', 'Definitions', 'Parts and other usages'].filter((g) =>
				groups.includes(g)
			)
		);
		// Each once, never itself, and only elsewhere without a node.
		expect(targets.filter((t) => t.element.label === 'Wheel')).toHaveLength(1);
		expect(targets.some((t) => t.element.label === 'Rover')).toBe(false);
		expect(targets.find((t) => t.element.label === 'Lamp')).not.toHaveProperty('id');
		expect(connecting.targets('stranger')).toEqual([]);
	});

	it('picking a target opens the choice of relationship by it; closing goes back', async () => {
		const { connecting, editing, focused } = draw();
		connecting.start('Rover');
		expect(editing.connectingFrom).toBe('Rover');
		connecting.pick(connecting.targets('Rover')[0]!);
		expect(editing.connectingFrom).toBeNull();
		expect(connecting.relation).toMatchObject({ source: 'Rover', target: 'Wheel', x: 5, y: 336 });
		expect(await connecting.submit({ label: 'x', steps: [] } as never)).toBe('Nothing to do.');
		expect(connecting.relation).not.toBeNull();
		connecting.close();
		expect(connecting.relation).toBeNull();
		expect(focused).toEqual(['Rover']);
	});

	it('a dropped line asks the same, but not onto itself or a stranger', () => {
		const say = vi.spyOn(toasts, 'show').mockImplementation(() => undefined as never);
		const { connecting, link } = draw();
		connecting.drop('Rover', 'Rover', { x: 0, y: 0 });
		expect(connecting.relation).toBeNull();
		expect(say).not.toHaveBeenCalled();
		connecting.drop('Rover', 'stranger', { x: 0, y: 0 });
		expect(say).toHaveBeenCalledWith('That node is not an element of the model.');
		connecting.drop('Rover', 'Lamp', { x: 3, y: 0 });
		expect(connecting.relation).toMatchObject({ target: 'Lamp', x: 3 });
		expect(link).not.toHaveBeenCalled();
		say.mockRestore();
	});

	it('on a state diagram a line is a transition, also to the state itself', () => {
		const { connecting, link } = draw(true);
		connecting.drop('Rover', 'Rover', { x: 1, y: 1 });
		expect(link).toHaveBeenCalledWith('Rover', 'Rover', { x: 1, y: 1 });
		expect(connecting.relation).toBeNull();
		// Parts are no states.
		expect(connecting.targets('Rover')).toEqual([]);
	});
});
