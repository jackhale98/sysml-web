import { beforeAll, describe, expect, it } from 'vitest';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import type { Workspace } from '#lib/project/workspace.svelte.ts';
import {
	createElement,
	fieldsOf,
	newElementText,
	nextIdIn,
	usualRequirementDef,
	type NewElement
} from './element';
import { openWorkspace, problemsOf } from './testing';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const DESIGN = `package Design {
    part def Rover {
        attribute mass;
    }
    part rover : Rover;
}
`;
const PARTS = `package Kit {
    part def Wheel;
    part def Battery;
    package Small {
        part def Battery;
    }
}
`;
const NEEDS = `package Needs {
    requirement def SystemNeed {
        attribute risk;
    }
    requirement def SafetyNeed;
    requirement <'SYS-011'> 'Range' : SystemNeed;
    requirement <'SYS-012'> 'Mass' : SystemNeed;
}
`;

const open = (extra: { path: string; text: string }[] = []) =>
	openWorkspace(host, [
		{ path: 'design.sysml', text: DESIGN },
		{ path: 'kit.sysml', text: PARTS },
		{ path: 'needs.sysml', text: NEEDS },
		...extra
	]);
const el = (ws: Workspace, label: string, file?: string) =>
	ws.elements.find((e) => e.label === label && (!file || e.file === file))!;

/** Add it, and give back the file's text, once there are no problems. */
async function added(ws: Workspace, owner: string, e: NewElement) {
	const at = el(ws, owner);
	const result = await createElement(ws, at, e);
	if (result.error !== null) throw new Error(result.error);
	expect((await result.created)?.label).toBe(e.name);
	expect(problemsOf(ws)).toEqual([]);
	return ws.text(at.file)!;
}

describe('a requirement', () => {
	it('has its ID as its short name and its statement as its doc comment', async () => {
		const ws = await open();
		const def = usualRequirementDef(ws, el(ws, 'Needs'))!;
		expect(def.name).toBe('SystemNeed');
		const text = await added(ws, 'Needs', {
			kind: 'requirement',
			name: 'Climb rate',
			id: nextIdIn(ws, el(ws, 'Needs')),
			doc: 'The rover shall climb 20 degrees.',
			type: { element: def.key }
		});
		expect(text).toContain(
			`    requirement <'SYS-013'> 'Climb rate' : SystemNeed {\n        doc /* The rover shall climb 20 degrees. */\n    }\n`
		);
		expect(ws.requirements.find((r) => r.title === 'Climb rate')).toBeTruthy();
	});

	it('gets the next ID of the ones beside it, else of the project, else REQ-001', async () => {
		const ws = await open([
			{
				path: 'more.sysml',
				text: `package More {
    requirement <'SAF-7'> 'Stop' {
        requirement <'SAF-7.1'> 'Brake';
    }
}
`
			}
		]);
		expect(nextIdIn(ws, el(ws, 'Needs'))).toBe('SYS-013');
		expect(nextIdIn(ws, el(ws, 'More'))).toBe('SAF-8');
		expect(nextIdIn(ws, el(ws, 'Stop'))).toBe('SAF-7.2');
		expect(nextIdIn(ws, el(ws, 'Design'))).toBe('SYS-013');
		const blank = await openWorkspace(host, [{ path: 'a.sysml', text: 'package A {\n}\n' }]);
		expect(nextIdIn(blank, el(blank, 'A'))).toBe('REQ-001');
		expect(usualRequirementDef(blank, el(blank, 'A'))).toBeNull();
	});

	it('is typed by the definition used beside it, imported from another package', async () => {
		const ws = await open();
		const def = usualRequirementDef(ws, el(ws, 'Design'))!;
		const text = await added(ws, 'Design', {
			kind: 'requirement',
			name: 'Weight',
			id: 'DES-1',
			type: { element: def.key }
		});
		expect(text).toContain('private import Needs::SystemNeed;');
		expect(text).toContain("    requirement <'DES-1'> Weight : SystemNeed;\n");
		expect(ws.undoStack.length).toBe(1);
	});

	it('writes no filler for what is left empty', () => {
		expect(newElementText({ kind: 'requirement', name: 'Max mass' })).toBe(
			"requirement 'Max mass';"
		);
		expect(newElementText({ kind: 'requirement', name: 'Max mass', id: ' ', doc: ' ' })).toBe(
			"requirement 'Max mass';"
		);
	});
});

describe('other elements', () => {
	it('are written as people write them', () => {
		const text = (e: NewElement, type = '') => newElementText(e, type);
		expect(text({ kind: 'part def', name: 'Battery' })).toBe('part def Battery {\n}');
		expect(text({ kind: 'part', name: 'battery' }, 'Battery')).toBe('part battery : Battery;');
		expect(text({ kind: 'port', name: 'powerIn' })).toBe('port powerIn;');
		expect(text({ kind: 'package', name: 'Power train', doc: 'What makes it go.' })).toBe(
			"package 'Power train' {\n    doc /* What makes it go. */\n}"
		);
	});

	it('ask only for what their kind has', () => {
		expect(fieldsOf('part')).toEqual(['type', 'many']);
		expect(fieldsOf('attribute')).toEqual(['type', 'value']);
		expect(fieldsOf('package')).toEqual(['doc']);
		expect(fieldsOf('enum')).toEqual([]);
		// A value given to a kind that has none is left out.
		expect(newElementText({ kind: 'part def', name: 'Arm', value: '3', many: '2' })).toBe(
			'part def Arm {\n}'
		);
	});

	it('a part has a type, imported where it is needed, and how many', async () => {
		const ws = await open();
		const text = await added(ws, 'Rover', {
			kind: 'part',
			name: 'wheel',
			type: { element: el(ws, 'Wheel').key },
			many: '4'
		});
		expect(text).toContain('        part wheel : Wheel[4];\n');
		expect(text).toContain('    private import Kit::Wheel;\n');
		// The import is there now: a second one adds no other.
		const again = await added(ws, 'Rover', {
			kind: 'part',
			name: 'spare',
			type: { element: el(ws, 'Wheel').key }
		});
		expect(again.match(/import/g)).toHaveLength(1);
	});

	it('a name that means something else where it is written is qualified', async () => {
		const ws = await open();
		const [battery, small] = ws.elements.filter((e) => e.label === 'Battery');
		await added(ws, 'Rover', { kind: 'part', name: 'main', type: { element: battery!.key } });
		const text = await added(ws, 'Rover', {
			kind: 'part',
			name: 'cell',
			type: { element: ws.elements.filter((e) => e.label === 'Battery')[1]!.key }
		});
		expect(small).toBeTruthy();
		expect(text).toContain('part main : Battery;');
		expect(text).toContain('part cell : Kit::Small::Battery;');
	});

	it('a new definition is written with the part it types, in one step', async () => {
		const ws = await open();
		const text = await added(ws, 'Rover', { kind: 'part', name: 'arm', type: { create: 'Arm' } });
		expect(text).toContain('part arm : Arm;');
		expect(text).toContain('    part def Arm;\n');
		expect(ws.undoStack.length).toBe(1);
		ws.undo();
		expect(ws.text('design.sysml')).toBe(DESIGN);
	});

	it('an attribute has a value type and a value, with their imports', async () => {
		const ws = await open();
		const text = await added(ws, 'Rover', {
			kind: 'attribute',
			name: 'payload',
			type: { library: 'ISQBase::MassValue' },
			value: '1.5 [kg]'
		});
		expect(text).toContain('attribute payload : MassValue = 1.5 [kg];');
		expect(text).toContain('private import ISQBase::MassValue;');
		expect(text).toContain('private import SI::*;');
		expect(ws.undoStack.length).toBe(1);
	});

	it('goes inside a part that had nothing in it', async () => {
		const ws = await open();
		const text = await added(ws, 'rover', { kind: 'part', name: 'camera' });
		expect(text).toContain('    part rover : Rover {\n        part camera;\n    }\n');
	});
});

describe('answers that can’t be written', () => {
	const refused = async (owner: string, e: NewElement) => {
		const ws = await open();
		const { error } = await createElement(ws, el(ws, owner), e);
		// Nothing of it stays.
		expect(ws.text(el(ws, owner).file)).toBe(owner === 'Needs' ? NEEDS : DESIGN);
		expect(ws.undoStack).toHaveLength(0);
		return error;
	};

	it('say what to do', async () => {
		expect(await refused('Rover', { kind: 'part', name: ' ' })).toBe('Give it a name.');
		expect(await refused('Rover', { kind: 'attribute', name: 'mass' })).toBe(
			'Rover already has a mass. Choose another name.'
		);
		expect(await refused('Needs', { kind: 'requirement', name: 'Noise', id: 'sys-012' })).toBe(
			'sys-012 is the ID of Mass. SYS-013 is free.'
		);
		expect(await refused('Rover', { kind: 'part', name: 'arm', many: 'two or 3' })).toBe(
			'Write how many as a number or a range, such as 4 or 0..2.'
		);
	});

	it('leave the model as it was when the value isn’t one', async () => {
		const error = await refused('Rover', {
			kind: 'attribute',
			name: 'width',
			type: { library: 'ScalarValues::Real' },
			value: '1,2 [oops'
		});
		expect(error).toBe(
			'1,2 [oops can’t be read as a value. Write a number with its unit, such as 1.2 [kg], or an expression.'
		);
	});
});
