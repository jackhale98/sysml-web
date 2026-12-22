import { describe, expect, it } from 'vitest';
import type { Workspace } from '#lib/project/workspace.svelte.ts';
import { Arrangement } from './arrangement.svelte.ts';
import { diagramKey, LAYOUT_FILE, LAYOUT_FORMAT, parseLayout, parseShown } from './positions.ts';

const [A, B] = [diagramKey('general', 'A'), diagramKey('general', 'B')];

/** The two methods of a workspace an arrangement uses, over one file. */
function project(text?: string) {
	const files: Record<string, string | undefined> = { [LAYOUT_FILE]: text };
	let writes = 0;
	const workspace = {
		text: (path: string) => files[path],
		setText: (path: string, t: string) => {
			files[path] = t;
			writes++;
		}
	} as unknown as Workspace;
	return {
		workspace,
		of: (key: string) =>
			new Arrangement(
				() => workspace,
				() => key
			),
		text: () => files[LAYOUT_FILE],
		writes: () => writes
	};
}

describe('how a diagram is arranged', () => {
	it('keeps each diagram on its own, and pins, drops and clears places', () => {
		const p = project();
		const [a, b] = [p.of(A), p.of(B)];
		expect(a.byHand).toBe(false);
		a.pin({ rover: { x: 1, y: 2 }, wheel: { x: 3, y: 4 } });
		b.pin({ rover: { x: 9, y: 9 } });
		expect(a.pinned()).toEqual({ rover: [1, 2], wheel: [3, 4] });
		// A renamed node takes its place along.
		a.pin({ tyre: { x: 3, y: 4 } }, ['wheel']);
		expect(a.pinned()).toEqual({ rover: [1, 2], tyre: [3, 4] });
		a.pin(null);
		expect(a.byHand).toBe(false);
		expect(b.pinned()).toEqual({ rover: [9, 9] });
	});

	it('copies the places and what is hidden to another diagram', () => {
		const p = project();
		const a = p.of(A);
		expect(a.copyTo(p.workspace, B)).toBeNull();
		expect(p.writes()).toBe(0);
		a.pin({ rover: { x: 1, y: 2 } });
		expect(a.show(p.workspace, { hidden: ['wheel'] })).toBeNull();
		expect(a.copyTo(p.workspace, B)).toBeNull();
		expect(parseLayout(p.text())[B]).toEqual({ rover: [1, 2] });
		expect(parseShown(p.text())[B]).toEqual({ hidden: ['wheel'], added: [] });
		expect(p.of(B).shown.hidden).toEqual(['wheel']);
	});

	it('leaves a file from a newer version alone, and says so', () => {
		const newer = JSON.stringify({ '#format': LAYOUT_FORMAT + 1 });
		const p = project(newer);
		expect(p.of(A).show(p.workspace, { hidden: ['x'] })).toMatch(/./);
		p.of(A).pin({ rover: { x: 1, y: 2 } });
		expect(p.text()).toBe(newer);
	});
});
