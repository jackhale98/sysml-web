import { beforeAll, describe, expect, it } from 'vitest';
import type { Analysis } from '../types';
import type { ToolkitHost } from './host';
import { demoFiles, loadHost } from './testing';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const found = (text: string) =>
	host
		.analyzeProject([{ path: 'a.sysml', text }])
		.flatMap((a) => a.diagnostics)
		.filter((d) => d.code === 'connection-ends' || d.code === 'render-rendering')
		.map((d) => `${d.span.start_row} ${d.message}`);

describe('rules other tools reject a model for', () => {
	it('a connection connects something, unless it is abstract or gets its ends elsewhere', () => {
		expect(
			found(`package A {
	port def P;
	part def T { port p : P; }
	connection def Cable { end [1] port a : P; end [1] port b : P; }
	part x : T; part y : T;
	connection cable : Cable;
	connection 'connect it' : Cable;
	allocation nowhere;
	connection c1 : Cable connect x.p to y.p;
	connection c2 : Cable connect (x.p, y.p);
	connection c3 : Cable { end ::> x.p; end ::> y.p; }
	connect x.p to y.p;
	interface x.p to y.p;
	allocate x to y;
	abstract connection pattern : Cable;
	connection again :> c1;
	bind x.p = y.p;
}`)
		).toEqual([
			'6 `cable` connects nothing: write its two ends, `connect a to b`, or make it abstract.',
			'7 `connect it` connects nothing: write its two ends, `connect a to b`, or make it abstract.',
			'8 `nowhere` allocates nothing: write what goes where, `allocate a to b`.'
		]);
	});

	it('a view renders with a rendering', () => {
		expect(
			found(`package A {
	private import Views::*;
	part drone;
	rendering mine : TabularRendering;
	view v1 { expose drone; render drone; }
	view v2 { expose drone; render asTreeDiagram; }
	view v3 { expose drone; render mine; }
	view v4 { expose drone; render rendering own : TabularRendering; }
}`)
		).toEqual([
			'5 `drone` is a part, not a rendering: render as `asTreeDiagram`, `asElementTable` or another rendering, and `expose drone` to show it.'
		]);
	});

	it('`not` takes parentheses around a test', () => {
		const text = `package A {
	metadata def Safety;
	part p;
	/* not @Safety */
	view v1 { expose p; filter not @Safety; }
	view v2 { expose p::**[not (@Safety)]; }
}`;
		const [{ diagnostics }] = host.analyzeProject([{ path: 'a.sysml', text }]) as [Analysis];
		expect(diagnostics.map((d) => [d.message, text.slice(d.span.from, d.span.to)])).toEqual([
			[
				'Write `not (@Safety)`: without the parentheses, other SysML tools can’t read it.',
				'not @Safety'
			]
		]);
	});

	it('finds nothing in the demo', () => {
		expect(
			host
				.analyzeProject(demoFiles().filter((f) => f.path.endsWith('.sysml')))
				.flatMap((a) => a.diagnostics)
				.filter((d) =>
					['connection-ends', 'render-rendering', 'not-parentheses'].includes(d.code ?? '')
				)
		).toEqual([]);
	});
});

describe('requirements by kind, package and subject', () => {
	it('reads the kinds the standard library defines, and what each is about', () => {
		const files = [
			{
				path: 'r.sysml',
				text: `package Reqs {
	private import Requirements::*;
	part def Battery;
	action def Survey;
	enum def Kind { safety; legal; }
	requirement def Own { attribute kind : Kind; subject b : Battery; }
	package BatteryReqs {
		requirement <'B-1'> capacity : PerformanceRequirementCheck { subject b : Battery; }
		requirement <'B-2'> guard : Own { attribute :>> kind = Kind::safety; }
	}
	package FlightReqs {
		requirement def Function :> FunctionalRequirementCheck { subject s : Survey; }
		requirement <'F-1'> survey : Function;
		requirement <'F-2'> plain;
	}
	view def ByKind { @Reporting::TableRendering { rows = "requirements"; columns = "id; kind; package; subject"; where = "kind == \\"functional\\" or package == \\"BatteryReqs\\""; } }
	view def All { @Reporting::TableRendering { rows = "requirements"; columns = "id; kind; package; subject"; sortBy = "id"; } }
}`
			}
		];
		expect(host.renderView(files, 'All').rows).toEqual([
			['B-1', 'performance', 'BatteryReqs', 'Battery'],
			['B-2', 'safety', 'BatteryReqs', 'Battery'],
			['F-1', 'functional', 'FlightReqs', 'Survey'],
			['F-2', '', 'FlightReqs', '']
		]);
		expect(host.renderView(files, 'ByKind').rows.map((r) => r[0])).toEqual(['B-1', 'B-2', 'F-1']);
	});

	it('counts `satisfy` and `verify requirement : R` for R, and takes a bound subject’s type from the definition', () => {
		const files = [
			{
				path: 'v.sysml',
				text: `package V {
	part def Drone;
	part drone : Drone { satisfy requirement : PowersUp; not satisfy light; }
	requirement def PowersUp { subject d : Drone; }
	requirement def Light { subject d : Drone; }
	requirement light : Light { subject d = drone; }
	verification def PowerUpTest {
		subject drone : Drone;
		objective { verify requirement : PowersUp; verify light; }
	}
	view def Reqs { @Reporting::TableRendering { rows = "requirements"; columns = "title; subject; satisfiedBy; verifiedBy"; } }
}`
			}
		];
		expect(host.renderView(files, 'Reqs').rows).toEqual([
			['PowersUp', 'Drone', 'drone', 'PowerUpTest'],
			['light', 'Drone', '', 'PowerUpTest']
		]);
	});

	it('reads a derivation to a nested requirement', () => {
		const files = [
			{
				path: 'd.sysml',
				text: `package D {
	private import RequirementDerivation::*;
	requirement need;
	requirement def Spec { requirement light; }
	requirement spec : Spec;
	requirement other { requirement quiet; }
	#derivation connection { end #original ::> need; end #derive ::> spec.light; end #derive ::> other.quiet; }
	view def Reqs { @Reporting::TableRendering { rows = "requirements"; columns = "title; satisfiedBy"; } }
}`
			}
		];
		host.analyzeProject(files);
		const g = host.diagram('requirements', files, null);
		expect(g.edges.filter((e) => e.kind !== 'containment').length).toBe(2);
	});
});

describe('what the toolkit reports and the standard allows', () => {
	const problems = (body: string) => {
		const [a] = host.analyzeProject([{ path: 'x.sysml', text: `package X {\n${body}\n}` }]);
		return [...a!.model.syntax_errors, ...a!.diagnostics].map((d) => d.message);
	};

	it.each([
		'part def U; attribute t = (U @@ SysML::PartDefinition);',
		'part def U; attribute t = (U meta SysML::PartDefinition).isAbstract;',
		"part def 'A U'; attribute t = ('A U' meta SysML::PartDefinition).isAbstract;",
		'part a; part b; connection : Occurrences::HappensDuring connect a to b;'
	])('%s', (body) => {
		expect(problems(body)).toEqual([]);
	});

	it('reports a misspelt name once', () => {
		expect(problems('requirement s { requirement light; }\npart p { satisfy s.lihgt; }')).toEqual([
			'unresolved reference `lihgt`'
		]);
		expect(problems('part q; part p { satisfy q; }')).toHaveLength(1);
		expect(problems('part def U; attribute t = U;')).not.toEqual([]);
	});
});
