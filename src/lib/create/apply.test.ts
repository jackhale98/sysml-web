import { beforeAll, describe, expect, it } from 'vitest';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import { write } from './apply';
import { createElement, newElementText } from './element';
import { openWorkspace, problemsOf } from './testing';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const KIT = `package Kit {
    part def Battery;
    part def Pump;
}
`;
const TALK = `package Talk {
    part def Rover;
    occurrence def Recall {
        ref part rover : Rover;
        ref part base : Rover;

        message stop from base to rover;
    }
    package Later {
        part def Kept;
    }
}
`;

async function open() {
	const w = await openWorkspace(host, [
		{ path: 'kit.sysml', text: KIT },
		{ path: 'talk.sysml', text: TALK }
	]);
	const el = (name: string) => w.elements.find((e) => e.name === name)!;
	return { w, el };
}

describe('writing members and imports together', () => {
	it('a part in an interaction is referred to, beside the others, with its import', async () => {
		const { w, el } = await open();
		const battery = {
			kind: 'part',
			name: 'battery',
			type: { element: el('Battery').key }
		} as const;
		expect(newElementText(battery, 'Battery', el('Recall'))).toBe('ref part battery : Battery;');
		expect((await createElement(w, el('Recall'), battery)).error).toBeNull();
		expect(await w.whenSettled()).toBe(true);
		expect(problemsOf(w)).toEqual([]);
		const text = w.text('talk.sysml')!;
		expect(text).toContain('private import Kit::Battery;');
		expect(text).toContain(
			'        ref part base : Rover;\n        ref part battery : Battery;\n\n        message stop'
		);
	});

	it('a package and one inside it each get the import they need', async () => {
		const { w, el } = await open();
		const error = await write(w, 'Added pumps', {
			imports: [
				{ pkg: el('Talk'), targets: ['Kit::Pump'] },
				{ pkg: el('Later'), targets: ['Kit::Battery'] }
			],
			members: [{ parent: el('Recall'), text: 'ref part pump : Pump;', after: 'ref part' }]
		});
		expect(error).toBeNull();
		expect(await w.whenSettled()).toBe(true);
		expect(problemsOf(w)).toEqual([]);
		const text = w.text('talk.sysml')!;
		expect(text.match(/private import Kit::/g)).toHaveLength(2);
		expect(text).toMatch(/package Later \{\n {8}private import Kit::Battery;/);
	});
});
