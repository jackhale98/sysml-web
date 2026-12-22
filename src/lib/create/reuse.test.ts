import { beforeAll, describe, expect, it } from 'vitest';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import { modelContext } from '#lib/diagram/modelContext.ts';
import type { Workspace } from '#lib/project/workspace.svelte.ts';
import {
	definitionOf,
	isUsable,
	nameFor,
	placesFor,
	reusable,
	useElement,
	useText,
	waysToUse,
	type Way
} from './reuse';
import { openWorkspace, problemsOf } from './testing';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const KIT = `package Kit {
    part def Battery;
    part def Pump { part seal; }
    part rig { part battery : Battery; }
    part spare : Battery;
    action deliver;
    state modes;
    attribute reserve;
    enum def Colour { enum red; }
    requirement <'R-1'> 'Light enough';
}
`;
const DESIGN = `package Design {
    part def Tester {
        part own;
    }
    part bench;
    part spare;
    requirement <'D-1'> group;
    action day;
}
`;
const open = () =>
	openWorkspace(host, [
		{ path: 'kit.sysml', text: KIT },
		{ path: 'design.sysml', text: DESIGN }
	]);
const el = (w: Workspace, label: string, file = 'kit.sysml') =>
	w.elements.find((e) => e.label === label && e.file === file)!;
const inDesign = (w: Workspace, label: string) => el(w, label, 'design.sysml');
const ways = (w: Workspace, owner: string, e: string, file?: string) =>
	waysToUse(inDesign(w, owner), el(w, e, file), modelContext(w));

/** Use it, and give back the design's text, once there are no problems. */
async function used(owner: string, e: string, id: Way['id'], many?: string) {
	const w = await open();
	const at = inDesign(w, owner);
	const element = el(w, e);
	const way = ways(w, owner, e).find((x) => x.id === id)!;
	const name = way.named ? nameFor(at, element, modelContext(w)) : '';
	const use = { element, way, name, ...(many ? { many } : {}) };
	const preview = useText(w, at, use)!.text;
	const result = await useElement(w, at, use);
	if (result.error !== null) throw new Error(result.error);
	expect((await result.created)?.label ?? '').toBe(name);
	expect(await w.whenSettled()).toBe(true);
	expect(problemsOf(w)).toEqual([]);
	const text = w.text('design.sysml')!;
	expect(text).toContain(preview);
	return text;
}

describe('using what the project has', () => {
	it('a definition: a new part of that type, as many as asked', async () => {
		const text = await used('bench', 'Battery', 'typed', '2');
		expect(text).toContain('part battery : Battery[2];');
		expect(text).toContain('private import Kit::Battery;');
	});

	it('a part elsewhere: a reference to it by its path, or another of its type', async () => {
		expect(await used('Tester', 'battery', 'refer')).toContain('ref part battery :> rig.battery;');
		expect(await used('bench', 'battery', 'typed')).toContain('part battery : Battery;');
	});

	it('one whose name is taken here is named in full', async () => {
		expect(await used('bench', 'spare', 'refer')).toContain('ref part spare :> Kit::spare;');
	});

	it.each([
		['bench', 'deliver', 'perform', 'perform deliver;'],
		['day', 'deliver', 'perform', 'perform deliver;'],
		['Tester', 'modes', 'exhibit', 'exhibit modes;'],
		['bench', 'Light enough', 'satisfy', "satisfy 'Light enough';"],
		['group', 'Light enough', 'require', "require 'Light enough';"],
		['bench', 'reserve', 'refer', 'ref attribute reserve :>'],
		['bench', 'Colour', 'typed', 'attribute colour : Colour;']
	] as const)('%s uses %s: %s', async (owner, e, way, text) => {
		expect(await used(owner, e, way)).toContain(text);
	});

	it('not itself, its own members, what holds it, or a definition’s part from outside', async () => {
		const w = await open();
		expect(ways(w, 'Tester', 'Tester', 'design.sysml')).toEqual([]);
		expect(ways(w, 'Tester', 'own', 'design.sysml')).toEqual([]);
		expect(ways(w, 'own', 'Tester', 'design.sysml').map((x) => x.id)).not.toContain('refer');
		expect(ways(w, 'bench', 'seal')).toEqual([]);
		// A package holds elements; it refers to none.
		expect(ways(w, 'Design', 'rig')).toEqual([]);
		expect(ways(w, 'Design', 'Battery').map((x) => x.id)).toEqual(['typed']);
	});

	it('says where a definition or a part can go, assemblies first, and what a usage’s type is', async () => {
		const w = await open();
		const ctx = modelContext(w);
		const places = (e: string, query = '') =>
			placesFor(el(w, e), query, ctx).map((r) => r.element.label);
		expect(places('Battery').slice(0, 3)).toEqual(['Tester', 'Pump', 'rig']);
		expect(places('Battery').slice(-2).sort()).toEqual(['Design', 'Kit']);
		expect(places('Battery')).not.toContain('Battery');
		expect(places('Battery', 'bench')).toEqual(['bench']);
		expect(places('Light enough')).toContain('bench');
		expect(definitionOf(el(w, 'spare'), ctx)?.label).toBe('Battery');
		expect(definitionOf(inDesign(w, 'bench'), ctx)).toBeNull();
		expect([el(w, 'Battery'), el(w, 'Kit'), el(w, 'reserve')].map(isUsable)).toEqual([
			true,
			false,
			false
		]);
	});

	it('lists what can be used: the kind asked for, parts and definitions first, then by search', async () => {
		const w = await open();
		const list = (query: string, kind?: 'requirement') =>
			reusable(inDesign(w, 'bench'), query, modelContext(w), { kind }).map((r) => r.element.label);
		expect(list('').slice(0, 3)).toEqual(['Tester', 'Battery', 'Pump']);
		expect(list('', 'requirement').slice(0, 2)).toEqual(['group', 'Light enough']);
		expect(list('batt')).toEqual(['Battery', 'battery']);
		expect(list('R-1')).toContain('Light enough');
		expect(list('')).not.toContain('seal');
	});
});
