import { beforeAll, describe, expect, it } from 'vitest';
import { analysed, openWorkspace, problemsOf } from '#lib/create/testing.ts';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import { ownersOf, referenceFrom } from './model.ts';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

describe('how a statement names an element', () => {
	it('is short only where the package it is written in imports it', async () => {
		const text = `package Lib { part def Motor; }
package A { private import Lib::Motor; part x : Motor; }
package B { /* import Lib::Motor; */ part y; }
`;
		const workspace = await openWorkspace(host, [{ path: 'm.sysml', text }]);
		const from = (name: string) =>
			referenceFrom(
				workspace.elements.find((e) => e.name === 'Motor')!,
				workspace.elements.find((e) => e.name === name)!,
				ownersOf(workspace.tree),
				(path) => workspace.text(path)
			);
		expect([from('A'), from('x')]).toEqual(['Motor', 'Motor']);
		expect([from('B'), from('y')]).toEqual(['Lib::Motor', 'Lib::Motor']);
		await analysed(workspace, () =>
			workspace.setText('m.sysml', text.replace('part y;', `part y : ${from('y')};`))
		);
		expect(problemsOf(workspace)).toEqual([]);
	});
});
