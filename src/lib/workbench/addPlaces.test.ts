import { beforeAll, describe, expect, it } from 'vitest';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import { openWorkspace } from '#lib/create/testing.ts';
import type { Workspace } from '#lib/project/workspace.svelte.ts';
import { addPlaces, type AddRequest } from './addPlaces';

let host: ToolkitHost;
let ws: Workspace;
beforeAll(async () => {
	host = await loadHost();
	ws = await openWorkspace(host, [
		{
			path: 'design.sysml',
			text: `package Design {
    part def Frame;
    part def Rover {
        part chassis : Frame;
        attribute mass;
    }
}
`
		},
		{
			path: 'needs.sysml',
			text: `package Needs {
    requirement <'REQ-001'> 'Range';
    requirement <'REQ-002'> 'Mass';
}
`
		},
		{ path: 'libraries/Lib.sysml', text: 'package Lib {\n    part def Base;\n}\n' }
	]);
}, 60_000);

const el = (label: string) => ws.elements.find((e) => e.label === label)!;
function places(request: AddRequest) {
	const { places, start } = addPlaces(ws.elements, ws.tree, request);
	return { labels: places.map((p) => p.label), start: start?.label };
}

describe('where a new element goes', () => {
	it('offers the selection, what holds it and the packages, and never a library', () => {
		expect(places({ selected: el('mass').key })).toEqual({
			labels: ['Rover', 'Design', 'Needs'],
			start: 'Rover'
		});
		expect(places({ selected: el('chassis').key }).start).toBe('chassis');
		expect(places({ selected: el('Base').key }).labels).toEqual(['Design', 'Needs']);
	});

	it('starts with the place asked for, else the one the open view shows', () => {
		expect(places({ owner: el('chassis').key, selected: el('Needs').key }).start).toBe('chassis');
		expect(places({ context: el('Needs') }).start).toBe('Needs');
	});

	it('starts where the kind fits: requirements with the others, a package in a package', () => {
		expect(places({ kind: 'requirement', selected: el('Rover').key }).start).toBe('Needs');
		expect(places({ kind: 'part', selected: el('Rover').key }).start).toBe('Rover');
		expect(places({ kind: 'package', selected: el('Rover').key }).start).toBe('Design');
		// Nothing selected takes a port: every part and part definition is offered.
		expect(places({ kind: 'port' }).labels).toContain('Rover');
		expect(places({ kind: 'port' }).start).toBe('Frame');
	});
});
