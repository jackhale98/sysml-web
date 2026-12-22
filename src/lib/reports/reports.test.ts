import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import type { Analysis, ViewInfo } from '#lib/engine/types.ts';
import { buildTree, collectElements } from '#lib/project/elements.ts';
import { collectRequirements } from '#lib/project/requirements.ts';
import { isLibraryFile } from '#lib/project/workspace.svelte.ts';
import { buildReport, chapterKind } from './build.ts';
import type { ReportContext } from './context.ts';
import { flatten, plain, type Block, type ReportDocument, type Section } from './document.ts';
import { prepareReport, type ReportSource } from './gather.ts';
import { icdModel } from './icd.ts';
import { filteredKinds } from './elements.ts';
import { reportEntries, reportKindOf, wholeModel } from './kinds.ts';
import { toMarkdown } from './markdown.ts';
import { defaultExposes, reportDefinition, reportLibrary } from './save.ts';

const ROOT = join(import.meta.dirname, '../../demo/drone');

function walk(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
		e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]
	);
}

let host: ToolkitHost;
let demo: Record<string, string>;
const DATE = new Date('2026-10-21T12:00:00Z');

function sourceFor(texts: Record<string, string>): ReportSource {
	const list = Object.entries(texts).map(([path, text]) => ({ path, text }));
	const analyses: Analysis[] = host.analyzeProject(list);
	const views: ViewInfo[] = host.listViews(list);
	return {
		views,
		analyses,
		texts,
		tree: buildTree(collectElements(analyses)),
		requirements: collectRequirements(analyses),
		project: { name: 'Drone UAV', description: 'A parcel-delivery drone.', version: '0.2.0' },
		isLibrary: isLibraryFile
	};
}

function report(name: string, texts = demo): { ctx: ReportContext; doc: ReportDocument } {
	const ctx = prepareReport(name, sourceFor(texts), DATE);
	return { ctx, doc: buildReport(ctx) };
}

const section = (doc: ReportDocument, title: string): Section => {
	const found = flatten(doc.sections).find((s) => s.title === title);
	if (!found) throw new Error(`no section ${title}`);
	return found;
};
const blocks = (s: Section, type: Block['type']) => s.blocks.filter((b) => b.type === type);
const facts = (s: Section) =>
	Object.fromEntries(
		s.blocks.flatMap((b) =>
			b.type === 'facts' ? b.facts.map((f) => [f.label, plain(f.value)]) : []
		)
	);

beforeAll(async () => {
	host = await loadHost();
	demo = Object.fromEntries(
		walk(ROOT)
			.filter((f) => f.endsWith('.sysml'))
			.map((f) => [relative(ROOT, f), readFileSync(f, 'utf8')])
	);
});

describe('report views', () => {
	it('recognises reports by their view def', () => {
		const { views } = sourceFor(demo);
		const spec = views.find((v) => v.name === 'droneSpecification')!;
		expect(reportKindOf(spec)).toBe('specification');
		expect(reportKindOf(views.find((v) => v.name === 'droneInterfaceControl')!)).toBe('icd');
		expect(reportKindOf(views.find((v) => v.name === 'systemRequirements')!)).toBeNull();
		const entries = reportEntries(views, isLibraryFile);
		expect(entries.map((e) => [e.name, e.saved])).toEqual([
			['droneSpecification', true],
			['droneInterfaceControl', true],
			['deliveryOperations', true],
			['SystemDescription', false]
		]);
		expect(wholeModel(views, isLibraryFile).name).toBe('SystemDescription');
		// A project without saved copies is offered the standard ones.
		const unsaved = views.filter((v) => v.name !== 'droneSpecification');
		expect(reportEntries(unsaved, isLibraryFile).map((e) => e.name)).toEqual([
			'droneInterfaceControl',
			'deliveryOperations',
			'SystemDescription',
			'SpecificationDocument'
		]);
	});

	it('takes its chapters from the subviews of the report def', () => {
		const { ctx } = report('droneSpecification');
		expect(ctx.chapters.map((c) => chapterKind(c))).toEqual([
			'requirements',
			'traceability',
			'coverage',
			'gaps'
		]);
		const icd = report('droneInterfaceControl').ctx;
		expect(icd.chapters.map((c) => chapterKind(c))).toEqual([
			'interconnection',
			'connections',
			'interfaces',
			'portDefinitions',
			'items',
			'portUsage'
		]);
	});
});

describe('specification', () => {
	it('has a title page from @DocumentInfo and the project', () => {
		const { doc } = report('droneSpecification');
		expect(doc.title).toBe('Delivery drone requirements specification');
		expect(doc.number).toBe('DRN-SPEC-001');
		expect(doc.status).toBe('Draft for review');
		expect(doc.version).toBe('0.2.0');
		expect(doc.date).toBe('21 October 2026');
		expect(doc.scope).toEqual(['StakeholderNeeds::*', 'SystemRequirements::*']);
		expect(doc.sections.map((s) => `${s.number} ${s.title}`)).toEqual([
			'1 Introduction',
			'2 Requirements',
			'3 Traceability',
			'4 Coverage',
			'5 Gaps'
		]);
	});

	it('lists requirements by package with their attributes and trace', () => {
		const { doc } = report('droneSpecification');
		const requirements = section(doc, 'Requirements');
		expect(requirements.sections.map((s) => s.title)).toEqual([
			'Stakeholder needs',
			'System requirements',
			'Derivation'
		]);
		const sys1 = section(doc, 'Flight endurance');
		expect(sys1.tag).toBe('SYS-001');
		expect(sys1.number).toBe('2.2.1');
		expect(sys1.badge).toEqual({ text: 'Done', tone: 'ok' });
		expect(
			plain((blocks(sys1, 'statement')[0] as Extract<Block, { type: 'statement' }>).text)
		).toMatch(
			/^The drone shall fly for at least 25 minutes with a 1 kg payload in still air before/
		);
		expect(facts(sys1)).toMatchObject({
			Kind: 'Performance',
			Priority: 'High',
			Verification: 'Analyze, test',
			Owner: 'J. Hale',
			'Derived from': 'STK-001 Parcel delivery',
			'Satisfied by': 'drone',
			'Verified by': 'enduranceFlightTest'
		});
		const rationale = sys1.blocks.find((b) => b.type === 'note');
		expect(rationale && plain(rationale.text)).toMatch(/^A 3 km delivery/);
		// Trace names link to their elements.
		const satisfied = (blocks(sys1, 'facts')[0] as Extract<Block, { type: 'facts' }>).facts.find(
			(f) => f.label === 'Satisfied by'
		)!;
		expect(satisfied.value[0]!.ref).toMatch(/^system\/DroneArchitecture\.sysml@/);
		expect(facts(section(doc, 'Parcel delivery'))['Derived into']).toBe(
			'REL-001 Drone reliability, SYS-001 Flight endurance, SYS-002 Payload capacity, SYS-010 Command and telemetry link'
		);
	});

	it('shows the derivation tree when derivation links exist', () => {
		const { doc } = report('droneSpecification');
		const tree = blocks(section(doc, 'Derivation'), 'tree')[0] as Extract<Block, { type: 'tree' }>;
		expect(plain(tree.items[0]!.text)).toBe('STK-001 Parcel delivery');
		expect(tree.items[0]!.children.map((c) => plain(c.text))).toEqual([
			'SYS-001 Flight endurance',
			'SYS-002 Payload capacity',
			'SYS-010 Command and telemetry link'
		]);
	});

	it('counts coverage and lists the gaps of the scope', () => {
		const { doc } = report('droneSpecification');
		expect(doc.summary).toEqual([
			{ label: 'Requirements', value: '17' },
			{ label: 'Satisfied', value: '76 %' },
			{ label: 'Verified', value: '65 %' },
			{ label: 'Gaps', value: '6' }
		]);
		const gaps = blocks(section(doc, 'Gaps'), 'table')[0] as Extract<Block, { type: 'table' }>;
		const ids = gaps.rows.map((r) => plain(r[0]!));
		expect(ids).toContain('SYS-005');
		expect(ids).toContain('SYS-006');
		expect(ids).not.toContain('SYS-001');
		// A need is covered through the requirements derived from it, when all of them are.
		expect(ids).not.toContain('STK-001');
		expect(ids).toContain('STK-003');
		expect(facts(section(doc, 'Parcel delivery'))['Satisfied by']).toBe(
			'Through the requirements derived from it'
		);
	});

	it('narrows to what the view exposes', () => {
		const texts = {
			...demo,
			'views/Views.sysml': demo['views/Views.sysml']!.replace(
				/(droneSpecification[\s\S]*?)expose StakeholderNeeds::\*;/,
				'$1'
			)
		};
		const { doc } = report('droneSpecification', texts);
		expect(doc.summary[0]).toEqual({ label: 'Requirements', value: '11' });
		// One package: the requirements sit directly in the chapter, no derivation tree.
		expect(section(doc, 'Flight endurance').number).toBe('2.1');
		expect(flatten(doc.sections).some((s) => s.title === 'Derivation')).toBe(false);
	});

	it('works as a standard report over the whole model without the report defs', () => {
		const texts = { ...demo };
		texts['libraries/ModelViews.sysml'] = texts['libraries/ModelViews.sysml']!.replace(
			reportLibrary(texts['libraries/ModelViews.sysml']),
			''
		);
		const { ctx, doc } = report('SpecificationDocument', texts);
		expect(ctx.chapters).toHaveLength(4);
		expect(doc.title).toBe('Drone UAV requirements specification');
		expect(doc.scope).toEqual([]);
		// Every requirement in the model, risk controls included.
		expect(Number(doc.summary[0]!.value)).toBeGreaterThan(17);
		expect(defaultExposes(ctx)).toContain('SystemRequirements::*');
	});

	it('exports Markdown', () => {
		const md = toMarkdown(report('droneSpecification').doc);
		expect(md).toMatch(/^# Delivery drone requirements specification\n/);
		expect(md).toContain('#### 2.2.1 SYS-001 Flight endurance (Done)');
		expect(md).toContain('> The drone shall fly for at least 25 minutes');
		expect(md).toContain('- **Satisfied by:** drone');
		expect(md).toMatch(/\| ID \| Requirement \| Derived from \| Satisfied by \| Verified by \|/);
	});
});

describe('interface control document', () => {
	it('collects the connections, interfaces, ports and items of its scope', () => {
		const { ctx } = report('droneInterfaceControl');
		const model = icdModel(ctx);
		expect(model.connections.map((c) => c.name)).toEqual([
			'batteryPower',
			'frontLeftPower',
			'frontRightPower',
			'rearLeftPower',
			'rearRightPower',
			'avionicsPower',
			'radioCable'
		]);
		expect(model.interfaces.map((i) => i.element.label)).toEqual(['PowerSupply', 'CommandLink']);
		const power = model.interfaces[0]!;
		expect(power.ends.map((e) => `${e.name} : ${e.type}`)).toEqual([
			'supply : PowerPort',
			'load : ~PowerPort'
		]);
		expect(power.flows).toMatchObject([
			{ item: 'ElectricPower', from: 'supply.power', to: 'load.power' }
		]);
		expect(power.usedBy).toHaveLength(6);
		expect(model.portDefinitions.map((p) => p.element.label)).toContain('CommandLinkPort');
		const link = model.portDefinitions.find((p) => p.element.label === 'CommandLinkPort')!;
		expect(link.features.map((f) => `${f.direction} ${f.element.label}`)).toEqual([
			'out command',
			'in telemetry'
		]);
		const battery = model.parts.find((p) => p.element.label === 'battery')!;
		expect(
			battery.ports.map((p) => [p.element.label, p.direction, p.connections[0]?.other])
		).toEqual([['powerOut', 'out', 'powerDistribution.powerIn']]);
		const fc = model.parts.find((p) => p.element.label === 'flightController')!;
		const powerIn = fc.ports.find((p) => p.element.label === 'powerIn')!;
		expect([powerIn.conjugated, powerIn.direction]).toEqual([true, 'in']);
		expect(model.items.map((i) => i.label)).toContain('ElectricPower');
	});

	it('is a document with a chapter per subview', () => {
		const { doc } = report('droneInterfaceControl');
		expect(doc.title).toBe('Delivery drone interface control document');
		expect(doc.sections.map((s) => s.title)).toEqual([
			'Introduction',
			'Interconnection',
			'Connections',
			'Interfaces',
			'Port definitions',
			'Items',
			'Ports by part'
		]);
		const connections = blocks(section(doc, 'Connections'), 'table')[0] as Extract<
			Block,
			{ type: 'table' }
		>;
		expect(connections.rows[0]!.map(plain)).toEqual([
			'batteryPower',
			'PowerSupply',
			'battery.powerOut',
			'powerDistribution.powerIn',
			expect.any(String)
		]);
		expect(doc.summary).toEqual([
			{ label: 'Connections', value: '7' },
			{ label: 'Interfaces', value: '2' },
			{ label: 'Port definitions', value: '6' },
			{ label: 'Items', value: expect.any(String) }
		]);
	});
});

describe('the model as a document', () => {
	it('reads package by package, needs and requirements before the design and its checks', () => {
		const { doc } = report('SystemDescription');
		expect(doc.title).toBe('Drone UAV system description');
		expect(doc.sections.map((s) => s.title)).toEqual(['Introduction', 'Model', 'Gaps']);
		const order = section(doc, 'Model').sections.map((s) => s.title);
		const read = [
			'Stakeholder needs',
			'System requirements',
			'Drone architecture',
			'Drone performance',
			'Drone verification'
		];
		expect(order.filter((t) => read.includes(t))).toEqual(read);
		// Libraries and packages of views are not the system.
		expect(order).not.toContain('Model views');
		expect(order).not.toContain('Views');
	});

	it('shows an element with its text, what it is made of and the requirements it answers', () => {
		const { doc } = report('SystemDescription');
		const battery = section(doc, 'Battery');
		expect(battery.badge?.text).toBe('part def');
		const table = blocks(battery, 'table')[0] as Extract<Block, { type: 'table' }>;
		expect(table.columns).toContain('Description');
		expect(table.rows.map((r) => plain(r[0]!))).toContain('capacity');
		const test = section(doc, 'enduranceFlightTest');
		expect(facts(test)['Verifies']).toBe('SYS-001 Flight endurance');
		expect(facts(section(doc, 'drone'))['Satisfies']).toMatch(/SYS-001 Flight endurance/);
		// A requirement reads as in the specification.
		expect(blocks(section(doc, 'Flight endurance'), 'statement')).toHaveLength(1);
	});

	it('follows what a saved copy exposes, in its order', () => {
		const text = `package Mine {
			view brief : ModelViews::SystemDescription {
				doc /* For the review. */
				expose DroneArchitecture::**;
				expose SystemRequirements::**;
			}
		}`;
		const { doc } = report('brief', { ...demo, 'views/Mine.sysml': text });
		expect(section(doc, 'Model').sections.map((s) => s.title)).toEqual([
			'Drone architecture',
			'System requirements'
		]);
		expect(doc.prose).toMatchObject({ value: 'For the review.', edit: { field: 'doc' } });
	});

	it('says what each edit changes, and nothing in a library', () => {
		const { ctx } = report('SystemDescription');
		const priority = { field: 'feature:priority', kind: 'enum' as const, options: ['high'] };
		const doc = buildReport({ ...ctx, fields: { priority } });
		const sys1 = section(doc, 'Flight endurance');
		expect(sys1.prose).toMatchObject({ label: 'Statement', edit: { field: 'doc' } });
		expect((sys1.blocks[0] as { edit?: unknown }).edit).toBe(sys1.prose);
		expect(sys1.fields).toMatchObject([{ label: 'Priority', value: 'high', edit: priority }]);
		const sources = flatten(doc.sections).flatMap((s) => (s.prose ? [s.prose.source.file] : []));
		expect(sources.length).toBeGreaterThan(100);
		expect(sources.filter(isLibraryFile)).toEqual([]);
		// Each target writes to the element it is read from.
		const { source, value } = sys1.prose!;
		const { changes, syntaxErrors } = host.edit({
			op: 'setField',
			path: source.file,
			source: demo[source.file]!,
			element: source.element,
			line: source.line,
			...(source.id ? { id: source.id } : {}),
			field: 'doc',
			value: `${value} At least.`
		});
		expect(syntaxErrors).toEqual([]);
		expect(changes).toHaveLength(1);
		const before = demo[source.file]!.slice(0, changes[0]!.from);
		expect(before.lastIndexOf('requirement <')).toBe(before.lastIndexOf("requirement <'SYS-001'>"));
		expect(changes[0]!.insert).toContain('At least.');
	});

	it('draws a general view with any filter on kinds of element', () => {
		const e = (kind: string, isDefinition: boolean) => ({ kind, isDefinition }) as never;
		const states = filteredKinds(['@SysML::StateDefinition or @SysML::StateUsage'])!;
		expect([e('state', true), e('state', false), e('part', true)].map(states)).toEqual([
			true,
			true,
			false
		]);
		expect(filteredKinds(['@SysML::UseCaseUsage'])!(e('use_case', false))).toBe(true);
		expect(filteredKinds(['@Safety and mass > 3'])).toBeNull();
	});

	it('adds only its own def to a project that has the others', () => {
		const path = 'libraries/ModelViews.sysml';
		const def = reportDefinition('SystemDescription', demo[path]);
		expect(def).toMatch(/^ {4}view def SystemDescription \{[\s\S]*render asDocument;\n {4}\}\n$/);
		const older = demo[path]!.replace(def, '');
		const texts = { ...demo, [path]: older.replace(/\}\s*$/, `\n${def}}\n`) };
		const { ctx } = report('SystemDescription', texts);
		expect(ctx.chapters.map((c) => chapterKind(c))).toEqual(['elements', 'gaps']);
		// Without it, the standard chapters are read all the same.
		const { doc } = report('SystemDescription', { ...demo, [path]: older });
		expect(doc.sections.map((s) => s.title)).toEqual(['Introduction', 'Model', 'Gaps']);
		expect(defaultExposes(ctx)).toContain('SystemRequirements::**');
	});
});
