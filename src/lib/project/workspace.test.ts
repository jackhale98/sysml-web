import { beforeAll, describe, expect, it, vi } from 'vitest';
import { hostEngine } from '#lib/create/testing.ts';
import type { Engine } from '#lib/engine/client.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import { applyChanges, minimalChange, Workspace } from './workspace.svelte.ts';

describe('minimalChange', () => {
	it('keeps the common prefix and suffix', () => {
		const from = 'part def A;\npart def B;\n';
		const to = 'part def A;\n    part x;\npart def B;\n';
		const change = minimalChange(from, to)!;
		expect(change).toEqual({ from: 12, to: 12, insert: '    part x;\n' });
		expect(applyChanges(from, [change])).toBe(to);
	});

	it('round-trips deletions and replacements', () => {
		for (const [a, b] of [
			['abcdef', 'abef'],
			['aaa', 'aaaa'],
			['xyz', ''],
			['', 'new']
		] as const) {
			expect(applyChanges(a, [minimalChange(a, b)!])).toBe(b);
		}
		expect(minimalChange('same', 'same')).toBeNull();
	});
});

describe('when a part of the model can’t be worked out', () => {
	const text = `package P {
    private import ScalarValues::*;
    part def Arm {
        attribute m : Real = 80.0;
        assert constraint light { m <= 60.0 }
    }
}`;

	let working: Engine;
	beforeAll(async () => {
		working = hostEngine(await loadHost());
	}, 60_000);

	/** A project opened on an engine whose calls named here fail. */
	async function openedWith(broken: Set<string>) {
		const engine = new Proxy(working, {
			get: (target, method: string) =>
				broken.has(method)
					? () => Promise.reject(new Error(`bug in ${method}`))
					: target[method as keyof Engine]
		});
		const workspace = new Workspace();
		await workspace.open(
			{ id: 't', info: { name: 'T' }, files: [{ path: 'a.sysml', text }] },
			engine
		);
		return workspace;
	}
	const said = (workspace: Workspace) =>
		workspace.problems.filter((p) => p.code === 'engine').map((p) => p.message);

	it.each(['listViews', 'stateMachines', 'variability', 'actionFlows', 'machineSystems'])(
		'the rest is shown without it, and it is said (%s)',
		async (method) => {
			const workspace = await openedWith(new Set([method]));
			expect(workspace.state.phase).toBe('ready');
			expect(workspace.elements.map((e) => e.name)).toContain('Arm');
			if (method !== 'listViews') expect(workspace.views.length).toBeGreaterThan(0);
			expect(said(workspace)).toEqual([
				expect.stringMatching(new RegExp(`^The .* could not be read: bug in ${method}$`))
			]);
		}
	);

	it('checks that did not run are a problem, not “no problems”, until they do', async () => {
		const broken = new Set(['checks']);
		const workspace = await openedWith(broken);
		await vi.waitFor(() =>
			expect(said(workspace)).toEqual([
				'The checks could not run, so what they would find is not listed: bug in checks'
			])
		);
		broken.clear();
		workspace.setText('a.sysml', `${text}\n`);
		await vi.waitFor(() => expect(workspace.checks).not.toBeNull(), 10_000);
		expect(said(workspace)).toEqual([]);
	});

	it('nothing after the analysis working means the engine stopped', async () => {
		const workspace = await openedWith(
			new Set(['listViews', 'stateMachines', 'variability', 'actionFlows', 'machineSystems'])
		);
		expect(workspace.state).toEqual({ phase: 'error', message: 'bug in listViews' });
	});
});
