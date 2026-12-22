import { beforeAll, describe, expect, it } from 'vitest';
import { analysed, openWorkspace, problemsOf } from '#lib/create/testing.ts';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import { filesFor, moveBy, moveElement, owners, sibling } from './arrange';
import { WorkbenchUi } from './ui.svelte';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const FILES = [
	{
		path: 'model/design.sysml',
		text: `package Design {
    part def Rover {
        part body {
            part seat;
        }
        attribute mass;
    }
    enum def Mode {
        enum idle;
    }
    package Drive {
        part def Motor;
    }
    part motor : Drive::Motor;
}
`
	},
	{ path: 'TOUR.md', text: 'Hello' },
	{ path: 'model/kit.sysml', text: 'package Kit {\n    part def Wheel;\n}\n' }
];
const open = async () => {
	const ws = await openWorkspace(host, FILES);
	const el = (label: string) => ws.elements.find((e) => e.label === label)!;
	const names = (label: string) => {
		const can = owners(ws.tree, el(label));
		return ws.elements
			.filter((e) => can.has(e.key))
			.map((e) => e.label)
			.sort();
	};
	return { ws, ui: new WorkbenchUi(), el, names };
};

describe('where an element can go', () => {
	it('is what can hold its kind, other than itself and where it is', async () => {
		const { ws, el, names } = await open();
		expect(names('seat')).toEqual(['Design', 'Drive', 'Kit', 'Motor', 'Rover', 'Wheel', 'motor']);
		expect(names('Drive')).toEqual(['Kit']);
		expect(names('Rover')).toEqual(['Drive', 'Kit']);
		expect(names('idle')).toEqual([]);
		expect(filesFor(ws.tree, ws.paths, el('Drive'))).toEqual([
			'model/design.sysml',
			'model/kit.sysml'
		]);
		expect(filesFor(ws.tree, ws.paths, el('Design'))).toEqual(['model/kit.sysml']);
		expect(filesFor(ws.tree, ws.paths, el('Rover'))).toEqual([]);
	});

	it('up and down is past what is beside it in the same file', async () => {
		const { ws, el } = await open();
		expect(sibling(ws.tree, el('mass'), -1)?.label).toBe('body');
		expect(sibling(ws.tree, el('mass'), 1)).toBeNull();
		expect(sibling(ws.tree, el('Design'), 1)).toBeNull();
	});
});

describe('moving', () => {
	it('is one step to undo, and the element is shown where it is', async () => {
		const { ws, ui, el } = await open();
		const before = ws.sourceFiles();
		expect(
			await analysed(ws, () => moveElement(ws, ui, el('Drive'), { owner: el('Kit') }))
		).toBeNull();
		expect(ws.text('model/kit.sysml')).toBe(
			'package Kit {\n    part def Wheel;\n    package Drive {\n        part def Motor;\n    }\n}\n'
		);
		expect(ws.text('model/design.sysml')).toContain('part motor : Kit::Drive::Motor;');
		expect(problemsOf(ws)).toEqual([]);
		await expect.poll(() => ui.selection?.key).toBe(el('Drive').key);
		await ws.undo();
		expect(ws.sourceFiles()).toEqual(before);
	});

	it('to a new file makes it, in the same step', async () => {
		const { ws, ui, el } = await open();
		const before = ws.sourceFiles();
		expect(
			await analysed(ws, () => moveElement(ws, ui, el('Drive'), { file: 'model/Drive.sysml' }))
		).toBeNull();
		expect(ws.text('model/Drive.sysml')).toBe('package Drive {\n    part def Motor;\n}\n');
		expect(problemsOf(ws)).toEqual([]);
		await ws.undo();
		expect(ws.sourceFiles()).toEqual(before);
	});

	it('changes nothing when it can’t be made', async () => {
		const { ws, ui, el } = await open();
		const before = ws.sourceFiles();
		expect(await moveElement(ws, ui, el('Design'), { file: 'model/design.sysml' })).toBe(
			'Design is there already.'
		);
		expect(ws.sourceFiles()).toEqual(before);
	});

	it('up and down changes places', async () => {
		const { ws, ui, el } = await open();
		const moved = await analysed(ws, () => moveBy(ws, ui, el('mass'), -1));
		expect(moved?.label).toBe('mass');
		expect(ws.text('model/design.sysml')).toContain(
			'        attribute mass;\n        part body {\n'
		);
		expect(await moveBy(ws, ui, el('mass'), -1)).toBeNull();
	});
});
