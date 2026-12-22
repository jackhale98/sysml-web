/**
 * Requirements of one name in two packages: every view of a derivation names
 * the one the connection means.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { DiagramGraph } from '../types';
import type { ToolkitHost } from './host';
import { demoFiles, loadHost } from './testing';

const FILES = [
	{
		path: 'libraries/DependencyMatrices.sysml',
		text: demoFiles().find((f) => f.path === 'libraries/DependencyMatrices.sysml')!.text
	},
	{
		path: 'm.sysml',
		text: `package Airframe { requirement mass; }
package Needs { requirement light; }
package Payload {
	private import RequirementDerivation::*;
	requirement mass;
	#derivation connection {
		end #original ::> Needs::light;
		end #derive ::> mass;
	}
}
package Drawings {
	private import DependencyMatrices::*;
	view links : RequirementDsm {
		expose Airframe::*;
		expose Needs::*;
		expose Payload::*;
	}
	view drawn { expose Airframe::*; expose Needs::*; expose Payload::*; }
}
`
	}
];

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const usage = (qualified: string) =>
	host
		.analyzeProject(FILES)
		.flatMap((a) => a.model.usages)
		.find((u) => u.qualified_name === qualified)!;

/** What the drawing derives from what, by where each is written. */
function derives(g: DiagramGraph) {
	const at = new Map(g.nodes.map((n) => [n.id, n.element?.start_byte]));
	return g.edges
		.filter((e) => e.label === '<<derive>>')
		.map((e) => [at.get(e.source), at.get(e.target)]);
}
const at = (qualified: string) => usage(qualified).span.start_byte;

describe('a derivation between requirements of one name in two packages', () => {
	it.each([
		['the requirements diagram', 'requirements', null],
		['a saved view', 'general', 'Drawings::drawn']
	] as const)('is drawn to the one meant: %s', (_, view, scope) => {
		expect(derives(host.diagram(view, FILES, scope))).toEqual([
			[at('Payload::mass'), at('Needs::light')]
		]);
	});

	it('is related to the one meant', () => {
		const derived = (name: string) =>
			host.related(FILES, usage(name).id!).filter((r) => r.kind === 'derives');
		expect(derived('Payload::mass')).toHaveLength(1);
		expect(derived('Airframe::mass')).toEqual([]);
	});

	it('is in the matrix at the one meant', () => {
		const { links, items } = host.dependencyMatrix(FILES, 'links');
		const derived = links.filter((l) => l.kind === 'derivation');
		expect(derived.map((l) => [items[l.from]!.id, items[l.to]!.id])).toEqual([
			[usage('Needs::light').id, usage('Payload::mass').id]
		]);
	});
});
