import { beforeAll, describe, expect, it } from 'vitest';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import type { Workspace } from '#lib/project/workspace.svelte.ts';
import { projectSuggestions } from '#lib/workbench/typeSuggestions.ts';
import { referTo, referToName, referToSuggestion } from './refer';
import { openWorkspace } from './testing';

let host: ToolkitHost;
let ws: Workspace;
beforeAll(async () => {
	host = await loadHost();
	ws = await openWorkspace(host, [
		{
			path: 'design.sysml',
			text: `package Design {
    private import Power::*;
    private import Drive::Motor;
    part def Rover {
        part def Axle;
        part arm;
    }
    package Cabin {
        part def Seat;
        part def Window;
    }
}
part def Loose;
`
		},
		{
			path: 'kit.sysml',
			text: `package Power {
    part def Battery;
    part def Window;
}
package Drive {
    part def Motor;
    part def Gear;
    part def Axle;
}
package Other {
    part def Battery;
}
`
		}
	]);
}, 60_000);

const el = (label: string, parent?: string) =>
	ws.elements.find((e) => e.label === label && (!parent || e.parent === parent))!;
const from = (at: string, label: string, parent?: string) => {
	const r = referTo(ws, el(at), el(label, parent).key)!;
	return [r.text, ...r.imports.map((i) => `${i.pkg.name}: ${i.targets.join()}`)];
};

describe('a reference to a definition', () => {
	it('is its name where that finds it', () => {
		expect(from('Rover', 'Axle', 'Rover')).toEqual(['Axle']);
		expect(from('arm', 'Axle', 'Rover')).toEqual(['Axle']);
		expect(from('Cabin', 'Rover')).toEqual(['Rover']);
		// Imported already, by name or with its package.
		expect(from('Rover', 'Motor')).toEqual(['Motor']);
		expect(from('Rover', 'Battery', 'Power')).toEqual(['Battery']);
	});

	it('is its name with an import, in the innermost package', () => {
		expect(from('Rover', 'Gear')).toEqual(['Gear', 'Design: Drive::Gear']);
		expect(from('Cabin', 'Gear')).toEqual(['Gear', 'Cabin: Drive::Gear']);
		expect(from('Rover', 'Seat')).toEqual(['Seat', 'Design: Design::Cabin::Seat']);
		const mass = referToName(ws, el('Rover'), 'ISQBase::MassValue');
		expect([mass.text, mass.imports[0]!.targets]).toEqual(['MassValue', ['ISQBase::MassValue']]);
	});

	it('is qualified where the name means another element', () => {
		expect(from('Rover', 'Axle', 'Drive')).toEqual(['Drive::Axle']);
		expect(from('Rover', 'Battery', 'Other')).toEqual(['Other::Battery']);
		expect(from('Cabin', 'Window', 'Power')).toEqual(['Power::Window']);
	});

	it('is qualified outside any package', () => {
		expect(from('Loose', 'Gear')).toEqual(['Drive::Gear']);
	});

	it('comes from a suggestion as the definition it shows', () => {
		const [gear] = projectSuggestions(ws.elements, ['part'], 'Gear');
		expect(referToSuggestion(ws, el('Rover'), gear!)).toMatchObject({
			text: 'Gear',
			imports: [{ targets: ['Drive::Gear'] }]
		});
		expect(
			referToSuggestion(ws, el('Rover'), { ...gear!, id: 'library:SI::kg', source: 'library' }).text
		).toBe('kg');
	});
});
