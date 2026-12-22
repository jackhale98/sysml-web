/** Views written with standard SysML alone (`expose`, `filter`, `render`): what they show here is what they say anywhere. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { ToolkitHost } from '../host';
import { loadHost } from '../testing';
import { presentationOf } from '#lib/workbench/views.ts';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const MODEL = `package M {
	private import Requirements::*;
	private import ScalarValues::*;
	metadata def Safety { attribute isMandatory : Boolean default false; }
	metadata def Critical :> Safety;
	part def Battery { attribute mass = 2; }
	package Reqs {
		requirement <'A'> a : FunctionalRequirementCheck { doc /* It flies. */ @Safety { isMandatory = true; } }
		requirement <'B'> b { @Safety; }
		requirement <'C'> c { @Critical; }
		requirement <'D'> d;
		part p : Battery;
	}
`;
const files = (views: string) => [{ path: 'm.sysml', text: `${MODEL}${views}\n}` }];
const TABLE = 'render Views::asElementTable;';
/** The names a standard table shows, and what it warned about. */
const shown = (body: string) => {
	const t = host.renderView(files(`view v { ${body} ${TABLE} }`), 'v');
	const at = Math.max(t.columns.indexOf('title'), t.columns.indexOf('name'));
	return [t.rows.map((r) => r[at]).join(' '), ...t.warnings];
};

describe('standard views', () => {
	it.each([
		['expose Reqs::*;', 'a b c d p'],
		['expose Reqs::*[@Safety];', 'a b c'],
		['expose Reqs::**[not (@Safety)];', 'mass Reqs d p'],
		['expose Reqs::a; expose Reqs::*[@SysML::PartUsage];', 'a p'],
		['expose Reqs::*[@SysML::RequirementUsage][@Critical];', 'c'],
		['expose Reqs::*; filter @Critical;', 'c'],
		['expose Reqs::*; filter @Safety and (as Safety).isMandatory;', 'a'],
		['expose Reqs::*; filter @Safety and not Safety::isMandatory;', 'b c'],
		['expose Reqs::*; filter (as SysML::Element).declaredShortName == "D";', 'd'],
		[
			'expose Reqs::*; filter (@SysML::RequirementUsage or @SysML::RequirementDefinition) and not (as SysML::Element).isLibraryElement;',
			'a b c d'
		],
		['expose Reqs::*; filter @SysML::PartUsage | @Critical;', 'c p']
	])('%s', (body, names) => {
		expect(shown(body)).toEqual([names]);
	});

	it('says which condition it can’t read, and shows the rest', () => {
		expect(shown('expose Reqs::a; filter size(ownedElement) > 2;')).toEqual([
			'a',
			'filter `size(ownedElement) > 2` is not supported for tables; ignored'
		]);
	});

	it('a table of requirements has a requirement table’s columns, others the element’s', () => {
		const project = files(`view reqs { expose Reqs::*[@SysML::RequirementUsage]; ${TABLE} }
	view one { expose Reqs::p; ${TABLE} }`);
		const reqs = host.renderView(project, 'reqs');
		expect(reqs.columns).toEqual(['id', 'title', 'text', 'kind']);
		expect(reqs.rows[0]).toEqual(['A', 'a', 'It flies.', 'functional']);
		expect(host.renderView(project, 'one')).toMatchObject({
			columns: ['name', 'kind', 'type', 'owner'],
			rows: [['p', 'part', 'Battery', 'Reqs']]
		});
		// Its own name can be typed in the table; where it is and what it is can't.
		expect(host.renderView(project, 'one').editable?.map((e) => e?.field ?? null)).toEqual([
			'name',
			null,
			null,
			null
		]);
	});

	it('opens a view by how it, or its view def, says to render', () => {
		const views = host.listViews(
			files(`view def Breakdown { filter @SysML::PartUsage; render Views::asTreeDiagram; }
	view def List { filter @SysML::RequirementUsage; ${TABLE} }
	view tree : Breakdown { expose Reqs::*; }
	view list : List { expose Reqs::*; }
	view custom { expose Reqs::*; render asElementTable { view :>> columnView[1] { render asTextualNotation; } } }
	view plain { expose Reqs::**; }
	view inner { expose Reqs::p::*[@SysML::PartUsage]; render asInterconnectionDiagram; }`)
		);
		const kind = (name: string) => {
			const p = presentationOf(views.find((v) => v.name === name)!);
			return p.kind === 'diagram' ? `${p.view} of ${p.scope}` : p.kind;
		};
		expect(['tree', 'list', 'custom', 'plain', 'inner'].map(kind)).toEqual([
			'general of M::tree',
			'table',
			'table',
			'general of M::plain',
			'interconnection of p'
		]);
	});
});
