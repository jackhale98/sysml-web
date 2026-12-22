/** Moving elements (`move.ts`), on the toolkit: the texts it leaves, and what it refuses. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { SourceFile } from '../protocol';
import type { ElementRecord } from './model';
import type { ToolkitHost } from './host';
import { applyTextChanges } from './header';
import { demoFiles, loadHost } from './testing';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const problems = (files: SourceFile[]) =>
	host
		.analyzeProject(files)
		.flatMap((a) => a.diagnostics.map((d) => d.message))
		.sort();

const plain = (q: string | null) => (q ?? '').replace(/'/g, '');

function idOf(files: SourceFile[], qualifiedName: string): string {
	host.analyzeProject(files);
	const { extracted } = (
		host as unknown as { build(f: SourceFile[]): { extracted: { elements: ElementRecord[] } } }
	).build(files);
	const record = extracted.elements.find((e) => plain(e.qualifiedName) === qualifiedName);
	if (!record) throw new Error(`no ${qualifiedName}`);
	return record.id;
}

/** Move by names; the files after it (a new problem fails the test), or the refusal. */
function move(
	texts: Record<string, string>,
	what: string,
	to: { owner?: string; file?: string }
): Record<string, string> | string {
	const files = Object.entries(texts).map(([path, text]) => ({ path, text }));
	const before = problems(files);
	const id = idOf(files, what);
	const owner = to.owner ? idOf(files, to.owner) : null;
	const result = host.move(files, { id, owner, file: to.file ?? '' });
	if ('refused' in result) return result.refused;
	const after = files.map((f) => ({
		path: f.path,
		text: applyTextChanges(
			f.text,
			result.changes.filter((c) => c.path === f.path)
		)
	}));
	expect(problems(after)).toEqual(before);
	expect(result.path.join('::')).toBe(
		[...(to.owner?.split('::') ?? []), what.split('::').at(-1)].join('::')
	);
	return Object.fromEntries(after.map((f) => [f.path, f.text]));
}

const KIT = `package Kit {
    private import ScalarValues::*;

    // What turns the wheels.
    // Bought from the usual place.
    part def Motor {
        attribute power : Real; // in watts
    }

    part def Wheel;
}
`;
const ROVER = `package Rover {
    private import Kit::*;
    part def Vehicle {
        part motor : Motor;
        part spare : Kit::Motor;
    }
}
package Parts2 {
}
`;

describe('moving an element', () => {
	it('takes the comments above it, and what it and its users import', () => {
		const after = move({ 'kit.sysml': KIT, 'rover.sysml': ROVER }, 'Kit::Motor', {
			owner: 'Parts2'
		});
		expect(after).toEqual({
			'kit.sysml': `package Kit {
    private import ScalarValues::*;

    part def Wheel;
}
`,
			'rover.sysml': `package Rover {
    private import Kit::*;
    private import Parts2::Motor;
    part def Vehicle {
        part motor : Motor;
        part spare : Parts2::Motor;
    }
}
package Parts2 {
    private import ScalarValues::*;

    // What turns the wheels.
    // Bought from the usual place.
    part def Motor {
        attribute power : Real; // in watts
    }
}
`
		});
	});

	it('moves into the package that used it, whose import of it goes', () => {
		const after = move(
			{
				'kit.sysml': 'package Kit {\n\tpart def Motor;\n\tpart def Wheel;\n}\n',
				'rover.sysml': 'package Rover {\n\tprivate import Kit::Motor;\n\tpart motor : Motor;\n}\n'
			},
			'Kit::Motor',
			{ owner: 'Rover' }
		);
		expect(after).toEqual({
			'kit.sysml': 'package Kit {\n\tpart def Wheel;\n}\n',
			'rover.sysml': 'package Rover {\n\tpart motor : Motor;\n\tpart def Motor;\n}\n'
		});
	});

	it('gives a definition without a body one', () => {
		const text =
			'package Rover {\n    part def Vehicle;\n    part def Kit {\n        part jack;\n        part pump;\n    }\n}\n';
		expect(move({ 'a.sysml': text }, 'Rover::Kit::jack', { owner: 'Rover::Vehicle' })).toEqual({
			'a.sysml':
				'package Rover {\n    part def Vehicle {\n        part jack;\n    }\n    part def Kit {\n        part pump;\n    }\n}\n'
		});
	});

	it('moves a package to a file, with everything that names what is in it', () => {
		const after = move(
			{
				'a.sysml':
					'package Rover {\n    package Drive {\n        part def Motor;\n    }\n    part m : Drive::Motor;\n    private import Drive::*;\n    part n : Motor;\n}\n',
				'b.sysml': '\n'
			},
			'Rover::Drive',
			{ file: 'b.sysml' }
		);
		expect(after).toEqual({
			'a.sysml':
				'package Rover {\n    part m : Drive::Motor;\n    private import Drive::*;\n    part n : Motor;\n}\n',
			'b.sysml': 'package Drive {\n    part def Motor;\n}\n'
		});
	});

	it('moves a package into another', () => {
		const after = move(
			{
				'a.sysml':
					'package Drive {\n    part def Motor;\n}\npackage Rover {\n    private import Drive::*;\n    part m : Motor;\n    part n : Drive::Motor;\n}\npackage Design {\n}\n'
			},
			'Drive',
			{ owner: 'Design' }
		);
		expect(after).toEqual({
			'a.sysml':
				'package Rover {\n    private import Design::Drive::*;\n    part m : Motor;\n    part n : Design::Drive::Motor;\n}\npackage Design {\n    package Drive {\n        part def Motor;\n    }\n}\n'
		});
	});

	it('qualifies a name that means something else at the new place', () => {
		const after = move(
			{
				'a.sysml':
					'package Kit {\n    part def Bolt;\n    part def Motor {\n        part bolt : Bolt;\n    }\n}\npackage Design {\n    item def Bolt;\n}\n'
			},
			'Kit::Motor',
			{ owner: 'Design' }
		) as Record<string, string>;
		expect(after['a.sysml']).toContain('part bolt : Kit::Bolt;');
	});

	it('keeps Windows line breaks', () => {
		const after = move(
			{
				'a.sysml':
					'package Kit {\r\n    // M\r\n    part def Motor {\r\n        part a;\r\n    }\r\n    part def Wheel;\r\n}\r\npackage Design {\r\n    part def B;\r\n}\r\n'
			},
			'Kit::Motor',
			{ owner: 'Design' }
		) as Record<string, string>;
		expect(after['a.sysml']!.replace(/\r\n/g, '\n')).toBe(
			'package Kit {\n    part def Wheel;\n}\npackage Design {\n    part def B;\n    // M\n    part def Motor {\n        part a;\n    }\n}\n'
		);
	});

	it('moves a requirement with what satisfies and refines it', () => {
		const after = move(
			{
				'a.sysml':
					"package Needs {\n    requirement def Basic;\n    requirement <'R-1'> range : Basic {\n        doc /* Far. */\n    }\n}\npackage Later {\n    part rover {\n        satisfy Needs::range;\n    }\n}\npackage Mission {\n    private import Needs::*;\n    part r2 {\n        satisfy range;\n    }\n}\npackage Archive {\n}\n"
			},
			'Needs::range',
			{ owner: 'Archive' }
		) as Record<string, string>;
		expect(after['a.sysml']).toContain('satisfy Archive::range;');
		expect(after['a.sysml']).toContain('private import Archive::range;');
		expect(after['a.sysml']).toContain(
			"package Archive {\n    private import Needs::Basic;\n\n    requirement <'R-1'> range : Basic {\n        doc /* Far. */\n    }\n}"
		);
	});
});

describe('moving up and down', () => {
	const swap = (text: string, one: string, other: string) => {
		const files = [{ path: 'a.sysml', text }];
		const id = idOf(files, one);
		const past = idOf(files, other);
		const result = host.move(files, { id, past });
		return 'refused' in result ? result.refused : applyTextChanges(text, result.changes);
	};
	const text = `package Rover {
    // The frame.
    part def Frame; // steel

    part def Wheel {
        part tyre; part hub;
    }
}
`;

	it('changes places with the comments of each', () => {
		const after = `package Rover {
    part def Wheel {
        part tyre; part hub;
    }

    // The frame.
    part def Frame; // steel
}
`;
		expect(swap(text, 'Rover::Frame', 'Rover::Wheel')).toBe(after);
		expect(swap(after, 'Rover::Frame', 'Rover::Wheel')).toBe(text);
		expect(swap(text, 'Rover::Wheel::hub', 'Rover::Wheel::tyre')).toContain('part hub; part tyre;');
	});

	it('leaves alone what means something by its order', () => {
		const steps =
			'package P {\n    action def Go {\n        action a;\n        then action b;\n        action c;\n    }\n}\n';
		const refusal = 'The order in Go is part of what it means. Change it in the text.';
		expect(swap(steps, 'P::Go::a', 'P::Go::b')).toBe(refusal);
		const inputs =
			'package P {\n    action def Go {\n        in item a;\n        in item b;\n    }\n}\n';
		expect(swap(inputs, 'P::Go::a', 'P::Go::b')).toBe(refusal);
		expect(
			swap(
				'package P {\n    port def Go {\n        in item a;\n        in item b;\n    }\n}\n',
				'P::Go::a',
				'P::Go::b'
			)
		).toContain('in item b;\n        in item a;');
	});
});

describe('a move that is refused', () => {
	const text = `package Rover {
    part def Vehicle {
        part motor {
            attribute speed;
        }
        attribute top = motor.speed;
    }
    part def Bus {
        part motor;
    }
    part def Van;
}
package Other {
    part def Van;
}
`;
	const refusal = (what: string, to: { owner?: string; file?: string }) =>
		move({ 'a.sysml': text }, what, to);

	it('says why', () => {
		expect(refusal('Rover::Van', { owner: 'Other' })).toBe(
			'Other already has a Van. Rename one of them first.'
		);
		expect(refusal('Rover::Van', { owner: 'Rover' })).toBe('Van is there already.');
		expect(refusal('Rover::Vehicle', { owner: 'Rover::Vehicle::motor' })).toBe(
			'Vehicle can’t go inside itself.'
		);
		expect(refusal('Rover::Vehicle', { file: 'a.sysml' })).toBe(
			'Only a package can stand in a file by itself. Choose a package.'
		);
		expect(refusal('Rover::Vehicle::motor', { owner: 'Rover::Van' })).toBe(
			'motor is used by Vehicle::top. Change that first, then move it.'
		);
	});

	it('for what a redefinition would no longer find', () => {
		const said = move(
			{
				'a.sysml':
					'package Rover {\n    part def Vehicle {\n        attribute mass;\n    }\n    part def Van :> Vehicle {\n        attribute :>> mass = 3;\n        attribute load :> mass;\n    }\n    part def Bus;\n}\n'
			},
			'Rover::Vehicle::mass',
			{ owner: 'Rover::Bus' }
		);
		expect(said).toEqual(
			expect.stringMatching(/^mass is used by .+\. Change that first, then move it\.$/)
		);
	});
});

// The whole demo is read again for each move.
describe('on the demo', { timeout: 60_000 }, () => {
	const demo = Object.fromEntries(demoFiles().map((f) => [f.path, f.text]));
	it.each([
		['DroneComponents::Battery', 'DroneInterfaces'],
		['DroneComponents::Rotor', 'DroneArchitecture'],
		['DroneComponents::Airframe', 'DeliveryContext'],
		['DeliveryContext::GroundStation', 'GroundLink'],
		['SystemRequirements::Flight endurance', 'StakeholderNeeds'],
		['DroneInterfaces', 'SystemRequirements']
	])('%s goes to %s without a new problem', (what, owner) => {
		const after = move(demo, what, { owner });
		expect(typeof after === 'string' ? after : 'moved').toBe('moved');
	});
});
