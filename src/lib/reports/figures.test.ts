import { beforeAll, describe, expect, it } from 'vitest';
import { hostEngine, openWorkspace, analysed, problemsOf } from '#lib/create/testing.ts';
import { LAYOUT_FILE } from '#lib/diagram/positions.ts';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { demoFiles, loadHost } from '#lib/engine/toolkit/testing.ts';
import { buildTree, collectElements } from '#lib/project/elements.ts';
import { collectRequirements } from '#lib/project/requirements.ts';
import { isLibraryFile } from '#lib/project/workspace.svelte.ts';
import { savedViews } from '#lib/workbench/views.ts';
import { buildReport } from './build.ts';
import { flatten, type Section } from './document.ts';
import { darkFigures, diagramsToAdd, type DrawnBefore, type Figure } from './figures.ts';
import { prepareReport, renderParts } from './gather.ts';
import { toMarkdown } from './markdown.ts';
import { addDiagramChapter } from './save.ts';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 120_000);

const drawnBefore: DrawnBefore = new Map();
async function documentOf(
	name: string,
	files = demoFiles(),
	layout?: object,
	drawn: DrawnBefore = drawnBefore
) {
	const analyses = host.analyzeProject(files);
	const texts = Object.fromEntries(files.map((f) => [f.path, f.text]));
	if (layout) texts[LAYOUT_FILE] = JSON.stringify(layout);
	const ctx = prepareReport(name, {
		views: host.listViews(files),
		analyses,
		texts,
		tree: buildTree(collectElements(analyses)),
		requirements: collectRequirements(analyses),
		project: { name: 'Drone' },
		isLibrary: isLibraryFile
	});
	return buildReport(await renderParts(ctx, hostEngine(host), files, false, drawn));
}
const figures = (s: Section) => s.blocks.filter((b): b is Figure => b.type === 'diagram');
const edited = (path: string, change: (text: string) => string) =>
	demoFiles().map((f) => {
		if (!f.path.endsWith(path)) return f;
		const text = change(f.text);
		expect(text).not.toBe(f.text);
		return { ...f, text };
	});

describe('diagrams in documents', () => {
	it('puts each saved diagram beside the element it shows', async () => {
		const doc = await documentOf('SystemDescription');
		const placed = flatten(doc.sections).flatMap((s) =>
			figures(s).map((f) => `${s.title}: ${f.caption}`)
		);
		expect(placed.toSorted()).toEqual([
			'DeliverParcel: Delivery use cases',
			'DeliveryFlight: Delivery flight DSM',
			'DeliveryFlight: Delivery flight flow',
			'Drone components: Component catalogue',
			'FlightModes: Flight mode states',
			'ParcelDelivery: Delivery sequence',
			'Stakeholder needs: Requirement DSM',
			'Stakeholder needs: Requirement tree',
			'deliveryService: Service context',
			'drone: Drone DSM',
			'drone: Drone N2',
			'drone: Drone breakdown',
			'drone: Drone interconnection',
			'droneFalls: Drone falls tree'
		]);
		expect(toMarkdown(doc)).toContain('Flight mode states (The flight modes and what makes');
	}, 120_000);

	it('draws the diagram views of a document as its chapters', async () => {
		const doc = await documentOf('deliveryOperations');
		expect(doc.title).toBe('Delivery operations');
		const chapters = doc.sections.slice(1);
		expect(chapters.map((s) => [s.title, figures(s).length])).toEqual([
			['Who takes part', 1],
			['Steps of the flight', 1],
			['Messages', 1],
			['Flight modes', 1]
		]);
		expect(figures(chapters[3]!)[0]!.svg).toContain('returningHome');
		expect(figures(chapters[3]!)[0]!.alt).toMatch(/^Flight modes, a diagram of .*idle/);
		// Its chapters are not views of their own.
		const names = savedViews(host.listViews(demoFiles()), isLibraryFile).map((v) => v.name);
		expect(names).toContain('deliveryOperations');
		expect(names).not.toContain('stepsOfTheFlight');
	}, 120_000);

	it('draws a fault tree as a chapter: its own top events, or those the document covers', async () => {
		const chapter = async (own: string, document = '') => {
			const files = edited('views/Views.sysml', (t) =>
				t.replace(
					'        view messages : SequenceView {',
					`${document}        view causes : FaultTreeAnalysis::FaultTreeDiagram { ${own} }\n$&`
				)
			);
			const doc = await documentOf('deliveryOperations', files);
			return doc.sections.find((s) => s.title === 'Causes')!;
		};
		const [tree] = figures(await chapter('expose DroneFaultTree::droneFalls;'));
		expect(tree!.alt).toMatch(
			/^Causes, a fault tree\. droneFalls: probability 8\.5E-6, .*Its events: droneFalls, lossOfThrust/
		);
		expect(tree!.svg).toContain('>batteryRunsFlat<');
		expect(figures(await chapter('', '        expose DroneFaultTree::*;\n'))).toHaveLength(1);
		const none = await chapter('', '        expose DroneComponents::*;\n');
		expect(none.blocks.at(-1)).toMatchObject({
			label: 'Not drawn',
			text: [{ text: 'There is no top event in it to draw yet.' }]
		});
	}, 120_000);

	it('draws a dependency matrix as a chapter, and writes it as a table in Markdown', async () => {
		const chapter = async (own: string, document = '') => {
			const files = edited('views/Views.sysml', (t) =>
				t.replace(
					'        view messages : SequenceView {',
					`${document}        view links : DependencyMatrix { ${own} }\n$&`
				)
			);
			const doc = await documentOf('deliveryOperations', files);
			return { doc, section: doc.sections.find((s) => s.title === 'Links')! };
		};
		const { doc, section } = await chapter('expose DroneArchitecture::drone::*;');
		const [matrix] = figures(section);
		expect(matrix!.alt).toMatch(
			/^Links, a dependency matrix\. 12 parts of drone, 14 links\. .* is connected to /
		);
		expect(matrix!.svg).toContain('>Power distribution<');
		const text = toMarkdown(doc);
		expect(text).toMatch(/\*\*Links\*\*\n\n\| # \| Element \| 1 \| 2 \|/);
		expect(text).toContain('C: connected (a connection or interface); F: passes an item to');
		// Without an `expose` of its own, what the document covers.
		const covered = await chapter('', '        expose DroneArchitecture::drone::*;\n');
		expect(figures(covered.section)[0]!.alt).toContain('12 parts of drone');
		const none = await chapter('', '        expose StakeholderNeeds::*;\n');
		expect(none.section.blocks.at(-1)).toMatchObject({ type: 'note', label: 'Not drawn' });
	}, 120_000);

	it('shows in a chapter what the chapter itself exposes', async () => {
		const files = edited('views/Views.sysml', (t) =>
			t.replace(
				'        view messages : SequenceView {',
				`        view stakeholders : RequirementsTable { expose StakeholderNeeds::*; }
        view system : RequirementsTable { expose SystemRequirements::*; expose StakeholderNeeds::*; }
$&`
			)
		);
		const doc = await documentOf('deliveryOperations', files);
		expect(doc.scope).toEqual([
			'DeliveryMission::DeliverParcel',
			'DeliveryMission::DeliveryFlight',
			'StakeholderNeeds::*',
			'SystemRequirements::*',
			'DeliverySequence::ParcelDelivery',
			'FlightControl::FlightModes'
		]);
		const titles = (name: string) =>
			flatten(doc.sections.filter((s) => s.title === name)).map((s) => s.title);
		expect(titles('Stakeholders')).toContain('Safe operation');
		expect(titles('Stakeholders')).not.toContain('Flight endurance');
		expect(titles('System')).toEqual(
			expect.arrayContaining(['Safe operation', 'Flight endurance'])
		);
		// What both show can be told apart, for links and for the page.
		const ids = flatten(doc.sections).map((s) => s.id);
		expect(new Set(ids).size).toBe(ids.length);
	}, 120_000);

	it('says why a chapter is not drawn', async () => {
		// An interconnection view is of the inside of one thing.
		const files = edited('views/Views.sysml', (t) =>
			t.replace(
				/view messages : SequenceView (\{[\s\S]*?)expose DeliverySequence::ParcelDelivery;/,
				'view messages : InterconnectionView $1expose DroneArchitecture::*; expose DeliverySequence::*;'
			)
		);
		const messages = (await documentOf('deliveryOperations', files)).sections.find(
			(s) => s.title === 'Messages'
		)!;
		expect(figures(messages)).toEqual([]);
		expect(messages.blocks.at(-1)).toMatchObject({ type: 'note', label: 'Not drawn' });
	}, 120_000);

	it('draws a diagram as it was arranged, and only again when something changed', async () => {
		const modes = async (layout?: object) =>
			figures((await documentOf('deliveryOperations', demoFiles(), layout)).sections.at(-1)!)[0]!;
		const plain = await modes();
		const before = drawnBefore.get('DroneViews::deliveryOperations::flightModes');
		expect(before).toBeDefined();
		await modes();
		expect(drawnBefore.get('DroneViews::deliveryOperations::flightModes')).toBe(before);
		const hidden = await modes({ 'states:FlightModes': { '#hidden': ['failsafe'] } });
		expect(plain.svg).toContain('>failsafe<');
		expect(hidden.svg).not.toContain('>failsafe<');
		const moved = await modes({ 'states:FlightModes': { idle: [3000, 0], failsafe: [0, 0] } });
		expect(moved.width).toBeGreaterThan(3000);
	}, 120_000);

	it('has a dark colour for every colour the pictures use', async () => {
		const css = darkFigures();
		const doc = await documentOf('SystemDescription');
		const colours = flatten(doc.sections)
			.flatMap(figures)
			.flatMap((f) => [...f.svg.matchAll(/(fill|stroke)="(#[0-9a-f]+)"/g)])
			.map((m) => `[${m[1]}='${m[2]}']`);
		expect(new Set(colours).size).toBeGreaterThan(15);
		expect([...new Set(colours)].filter((c) => !css.includes(c))).toEqual([]);
	}, 120_000);

	it('holds names that look like markup only as text', async () => {
		const files = edited('FlightControl.sysml', (t) =>
			t.replaceAll(/\bfailsafe\b/g, `'<script>alert(1)</script>'`)
		);
		const svg = figures((await documentOf('deliveryOperations', files)).sections.at(-1)!)[0]!.svg;
		expect(svg).toContain('&lt;script&gt;');
		expect(svg).not.toMatch(/<script/i);
	}, 120_000);
});

describe('adding a diagram to a document', () => {
	it('writes the view inside the document, once', async () => {
		const workspace = await openWorkspace(host, demoFiles());
		const spec = () => workspace.views.find((v) => v.name === 'droneSpecification')!;
		const offered = () => diagramsToAdd(spec(), workspace.views).map((v) => v.name);
		expect(offered()).toEqual(expect.arrayContaining(['requirementTree', 'droneFallsTree']));
		expect(offered()).not.toContain('systemRequirements');
		const tree = workspace.views.find((v) => v.name === 'requirementTree')!;
		const result = await analysed(workspace, () => addDiagramChapter(workspace, spec(), tree));
		expect(result.error).toBeNull();
		const text = workspace.text(spec().file)!;
		const written = text.slice(text.indexOf('view droneSpecification'));
		expect(written.slice(0, written.indexOf('view droneInterfaceControl'))).toContain(`
        view requirementTreeChapter : GeneralView {
            doc /* Stakeholder needs and the system requirements derived from them. */
            expose StakeholderNeeds::*;
            expose SystemRequirements::*;
            filter @SysML::RequirementUsage or @SysML::ConnectionUsage;
        }
    }
`);
		expect(problemsOf(workspace)).toEqual([]);
		expect(offered()).not.toContain('requirementTree');
	}, 120_000);
});
