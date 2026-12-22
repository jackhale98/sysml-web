import { beforeAll, describe, expect, it } from 'vitest';
import { analysed, openWorkspace } from '#lib/create/testing.ts';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import { problemMarks } from './problemMarks.ts';

describe('marks on the text', () => {
	let host: ToolkitHost;
	beforeAll(async () => {
		host = await loadHost();
	}, 60_000);

	it('are of the text the problems were found in, never of a newer one', async () => {
		const text = 'package P {\n    part a : Missing;\n}\n';
		const workspace = await openWorkspace(host, [{ path: 'p.sysml', text }]);
		const marked = (now: string) =>
			problemMarks(workspace, 'p.sysml', now)?.map((m) => now.slice(m.from, m.to));
		expect(marked(text)).toEqual(['Missing']);
		// A line typed above: the places known are of the text before it.
		const typed = `// é, typed\n${text}`;
		await analysed(workspace, () => {
			workspace.setText('p.sysml', typed);
			expect(marked(typed)).toBeUndefined();
			return Promise.resolve();
		});
		expect(marked(typed)).toEqual(['Missing']);
	});
});
