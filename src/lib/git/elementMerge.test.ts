/**
 * Combining two versions of a file element by element. Each case is one
 * base text and what each side did to it; the result is read as text, and
 * the questions by what they are about.
 */
import { describe, expect, it } from 'vitest';
import { demoFiles } from '#lib/engine/toolkit/testing.ts';
import { mergedText, mergeElements, type ElementMerge, type Side } from './elementMerge.ts';
import { bodyText, normalized, splitMembers, type Body } from './members.ts';

const RIG = `package Rig {
    private import ScalarValues::*;

    // Structure

    part def Frame {
        attribute mass = 3; // kg
        attribute width = 40;
    }
    part def Arm;
    part def Rotor {
        doc /* Turns. */
        attribute speed;
    }

    satisfy 'Flight endurance' by drone;
}
`;

type Edit = [string, string] | ((text: string) => string);
const edit = (text: string, edits: Edit[]) =>
	edits.reduce((t, e) => {
		if (typeof e === 'function') return e(t);
		expect(t).toContain(e[0]);
		return t.replace(e[0], e[1]);
	}, text);

function merge(base: string, mine: Edit[], theirs: Edit[]): ElementMerge {
	const merged = mergeElements(base, edit(base, mine), edit(base, theirs));
	expect(merged).not.toBeNull();
	return merged!;
}
/** The combined text, when nothing is left to ask. */
function combined(base: string, mine: Edit[], theirs: Edit[]): string {
	const merged = merge(base, mine, theirs);
	expect(merged.conflicts.map((c) => c.what)).toEqual([]);
	// Whoever merges, both sides' changes are there.
	const other = merge(base, theirs, mine);
	expect(words(mergedText(other))).toEqual(words(mergedText(merged)));
	return mergedText(merged);
}
const words = (text: string) => normalized(text).split(' ').sort();
const asked = (merged: ElementMerge) =>
	merged.conflicts.map(({ what, where, mine, theirs }) => ({ what, where, mine, theirs }));
const chosen = (merged: ElementMerge, side: Side) => mergedText(merged, () => side);

describe('changes to different elements', () => {
	it('combine, on the same or neighbouring lines too', () => {
		expect(
			combined(
				RIG,
				[['mass = 3', 'mass = 4']],
				[
					['width = 40', 'width = 45'],
					['part def Arm;', 'part def Arm { attribute length; }']
				]
			)
		).toBe(
			edit(RIG, [
				['mass = 3', 'mass = 4'],
				['width = 40', 'width = 45'],
				['part def Arm;', 'part def Arm { attribute length; }']
			])
		);
	});

	it('combine when both add in the same place, mine first', () => {
		expect(
			combined(
				RIG,
				[['part def Arm;', 'part def Arm;\n    part def Mast;']],
				[['part def Arm;', 'part def Arm;\n\n    // Holds it up\n    part def Keel;']]
			)
		).toBe(
			RIG.replace(
				'part def Arm;',
				'part def Arm;\n    part def Mast;\n\n    // Holds it up\n    part def Keel;'
			)
		);
	});

	it('combine what is said about an element with what is in it', () => {
		expect(
			combined(
				RIG,
				[['part def Rotor {', 'abstract part def Rotor :> Spinner {']],
				[['attribute speed;', 'attribute speed;\n        attribute blades = 2;']]
			)
		).toContain(
			'abstract part def Rotor :> Spinner {\n        doc /* Turns. */\n        attribute speed;\n        attribute blades = 2;\n    }'
		);
	});

	it('keep an element renamed here with what was added to it there', () => {
		expect(
			combined(
				RIG,
				[['part def Frame {', 'part def Chassis {']],
				[['width = 40;', 'width = 40;\n        attribute height = 10;']]
			)
		).toContain(
			'part def Chassis {\n        attribute mass = 3; // kg\n        attribute width = 40;\n        attribute height = 10;\n    }'
		);
	});

	it('take out what one side deleted, and leave the notes of the rest', () => {
		const both = combined(
			RIG,
			[['    part def Arm;\n', '']],
			[["satisfy 'Flight endurance' by drone;", '// To do\n    part def Tail;']]
		);
		expect(both).toBe(
			RIG.replace('    part def Arm;\n', '').replace(
				"satisfy 'Flight endurance' by drone;",
				'// To do\n    part def Tail;'
			)
		);
	});

	it('follow the side that put the elements in another order', () => {
		const swapped: Edit = (t) =>
			t
				.replace('    part def Arm;\n', '')
				.replace('    // Structure\n\n', '    // Structure\n\n    part def Arm;\n');
		const both = combined(RIG, [swapped], [['part def Arm;', 'part def Arm;\n    part def Leg;']]);
		expect(both).toContain(
			'// Structure\n\n    part def Arm;\n    part def Leg;\n    part def Frame'
		);
		expect(both.match(/part def Arm/g)).toHaveLength(1);
	});

	it('count the same change on both sides once', () => {
		const same: Edit = ['part def Arm;', 'part def Arm;\n    part def Leg;'];
		expect(combined(RIG, [same, ['mass = 3', 'mass = 4']], [same])).toBe(
			edit(RIG, [same, ['mass = 3', 'mass = 4']])
		);
	});

	it('leave a heading above what both added under it once', () => {
		const both = combined(
			RIG,
			[['// Structure\n', '// Structure\n\n    part def Mast;']],
			[['// Structure\n', '// Structure\n\n    part def Keel;']]
		);
		expect(both.match(/Structure/g)).toHaveLength(1);
		expect(both.indexOf('// Structure')).toBeLessThan(both.indexOf('part def Mast'));
		expect(both.indexOf('part def Mast')).toBeLessThan(both.indexOf('part def Keel'));
	});

	it('combine lines of a long description', () => {
		const base = 'part def A {\n    doc /*\n     * One.\n     * Two.\n     * Three.\n     */\n}\n';
		expect(combined(base, [['One.', 'First.']], [['Three.', 'Third.']])).toBe(
			edit(base, [
				['One.', 'First.'],
				['Three.', 'Third.']
			])
		);
	});
});

describe('layout and notes', () => {
	it('stay as the side that changed them has them', () => {
		const tabs: Edit = (t) => t.replaceAll('    ', '\t');
		expect(combined(RIG, [tabs], [['width = 40', 'width = 45']])).toBe(
			tabs(edit(RIG, [['width = 40', 'width = 45']])) as string
		);
	});

	it('open up an element written on one line when the other side did', () => {
		expect(
			combined(
				RIG,
				[['part def Arm;', 'part def Arm { attribute length; }']],
				[['part def Arm;', 'part def Arm {\n        attribute mass; // kg\n    }']]
			)
		).toContain(
			'part def Arm {\n        attribute length;\n        attribute mass; // kg\n    }\n    part def Rotor'
		);
	});

	it('keep notes both sides wrote on an element', () => {
		const both = combined(
			RIG,
			[['    part def Arm;', '    // Ask Kim\n    part def Arm;']],
			[['    part def Arm;', '    // Carbon?\n    part def Arm;']]
		);
		expect(both).toContain('// Ask Kim');
		expect(both).toContain('// Carbon?');
	});

	it('keep Windows line endings, also when only one side has them', () => {
		const windows: Edit = (t) => t.replaceAll('\n', '\r\n');
		const mine: Edit = ['mass = 3', 'mass = 4'];
		const theirs: Edit = ['width = 40', 'width = 45'];
		const both = windows(edit(RIG, [mine, theirs])) as string;
		expect(combined(windows(RIG) as string, [mine], [theirs])).toBe(both);
		expect(combined(RIG, [mine, windows], [theirs])).toBe(both);
	});
});

describe('an element both changed', () => {
	it('is asked about, alone, with both versions', () => {
		const merged = merge(
			RIG,
			[
				['mass = 3', 'mass = 4'],
				['part def Arm;', 'part def Mast;\n    part def Arm;']
			],
			[
				['mass = 3', 'mass = 5'],
				['width = 40', 'width = 45']
			]
		);
		expect(asked(merged)).toEqual([
			{
				what: 'attribute mass',
				where: ['Rig', 'Frame'],
				mine: 'attribute mass = 4;',
				theirs: 'attribute mass = 5;'
			}
		]);
		expect(merged.conflicts[0]!.base).toBe('attribute mass = 3;');
		const rest: Edit[] = [
			['part def Arm;', 'part def Mast;\n    part def Arm;'],
			['width = 40', 'width = 45']
		];
		expect(chosen(merged, 'mine')).toBe(edit(RIG, [['mass = 3', 'mass = 4'], ...rest]));
		expect(chosen(merged, 'theirs')).toBe(edit(RIG, [['mass = 3', 'mass = 5'], ...rest]));
		expect(merged.combined).toEqual({ mine: 1, theirs: 1 });
	});

	it('is asked about when one side deleted it', () => {
		const merged = merge(
			RIG,
			[['    part def Arm;\n', '']],
			[['part def Arm;', 'part def Arm { attribute length; }']]
		);
		expect(asked(merged)).toEqual([
			{
				what: 'part def Arm',
				where: ['Rig'],
				mine: null,
				theirs: 'part def Arm { attribute length; }'
			}
		]);
		expect(chosen(merged, 'mine')).toBe(RIG.replace('    part def Arm;\n', ''));
		expect(chosen(merged, 'theirs')).toContain('part def Arm { attribute length; }');
	});

	it('is asked about when a short one may have been renamed', () => {
		const merged = merge(
			RIG,
			[['part def Arm;', 'part def Boom;']],
			[['part def Arm;', 'part def Arm { attribute length; }']]
		);
		expect(asked(merged)).toEqual([
			{
				what: 'part def Arm',
				where: ['Rig'],
				mine: 'part def Boom;',
				theirs: 'part def Arm { attribute length; }'
			}
		]);
	});

	it('is asked about when both added it, differently', () => {
		const merged = merge(
			RIG,
			[['part def Arm;', 'part def Arm;\n    part def Battery;']],
			[
				[
					"satisfy 'Flight",
					"part def Battery {\n        attribute charge;\n    }\n    satisfy 'Flight"
				]
			]
		);
		expect(asked(merged)).toEqual([
			{
				what: 'part def Battery',
				where: ['Rig'],
				mine: 'part def Battery;',
				theirs: 'part def Battery {\n    attribute charge;\n}'
			}
		]);
		for (const side of ['mine', 'theirs'] as const)
			expect(chosen(merged, side).match(/part def Battery/g)).toHaveLength(1);
	});

	it('is asked about by its first words only, when what is in it combines', () => {
		const merged = merge(
			RIG,
			[
				['part def Rotor {', 'part def Rotor :> Spinner {'],
				['attribute speed;', 'attribute speed;\n        attribute blades;']
			],
			[
				['part def Rotor {', 'part def Rotor :> Turner {'],
				['/* Turns. */', '/* Turns fast. */']
			]
		);
		expect(asked(merged)).toEqual([
			{
				what: 'part def Rotor',
				where: ['Rig'],
				mine: 'part def Rotor :> Spinner { … }',
				theirs: 'part def Rotor :> Turner { … }'
			}
		]);
		expect(chosen(merged, 'theirs')).toContain(
			'part def Rotor :> Turner {\n        doc /* Turns fast. */\n        attribute speed;\n        attribute blades;\n    }'
		);
	});

	it('is asked about when it has no name', () => {
		const merged = merge(RIG, [['by drone;', 'by drone.battery;']], [['by drone;', 'by rig;']]);
		expect(merged.conflicts).toMatchObject([
			{
				what: "satisfy 'Flight endurance' by drone",
				mine: "satisfy 'Flight endurance' by drone.battery;",
				theirs: "satisfy 'Flight endurance' by rig;"
			}
		]);
		const limit = 'constraint def Limit { in mass; mass <= 4 }\n';
		expect(
			merge(limit, [['mass <= 4', 'mass <= 5']], [['mass <= 4', 'mass < 4']]).conflicts
		).toMatchObject([{ where: ['Limit'], mine: 'mass <= 5', theirs: 'mass < 4' }]);
	});

	it('can be kept twice where that says something: two notes of the same kind', () => {
		const merged = merge(
			RIG,
			[['part def Arm;', 'part def Arm { @Risk { level = 1; } }']],
			[['part def Arm;', 'part def Arm { @Risk { level = 2; } }']]
		);
		expect(merged.conflicts).toMatchObject([{ what: '@Risk', where: ['Rig', 'Arm'] }]);
		expect(chosen(merged, 'both')).toContain(
			'part def Arm { @Risk { level = 1; } @Risk { level = 2; } }'
		);
		// Two definitions of one name don't.
		const names = merge(
			RIG,
			[['part def Arm;', 'part def Arm; part def Leg;']],
			[['part def Arm;', 'part def Arm; item def Leg;']]
		);
		expect(names.conflicts[0]!.write.both).toBeUndefined();
	});
});

describe('steps, which mean something by what they follow', () => {
	const FLY = `action def Fly {
    first start;
    then action takeOff;
    then action cruise { in speed; }
    then action land;
    then done;
}
`;

	it('combine when each side changed other steps', () => {
		expect(
			combined(
				FLY,
				[['then action land;', 'then action hover;\n    then action land;']],
				[['then action takeOff;', 'then action check;\n    then action takeOff;']]
			)
		).toBe(
			edit(FLY, [
				['then action land;', 'then action hover;\n    then action land;'],
				['then action takeOff;', 'then action check;\n    then action takeOff;']
			])
		);
		expect(
			combined(
				FLY,
				[['    then action cruise { in speed; }\n', '']],
				[['land;', 'land { out x; }']]
			)
		).toContain('then action takeOff;\n    then action land { out x; }');
	});

	it('are asked about when both added one in the same place', () => {
		const merged = merge(
			FLY,
			[['then action land;', 'then action hover;\n    then action land;']],
			[['then action land;', 'then action drop;\n    then action land;']]
		);
		expect(asked(merged)).toEqual([
			{
				what: 'After cruise',
				where: ['Fly'],
				mine: 'then action hover;',
				theirs: 'then action drop;'
			}
		]);
		expect(chosen(merged, 'both')).toContain(
			'then action hover;\n    then action drop;\n    then action land;'
		);
		expect(chosen(merged, 'theirs')).toBe(
			FLY.replace('then action land;', 'then action drop;\n    then action land;')
		);
	});

	it('are asked about when one side added after a step the other took out', () => {
		const merged = merge(
			FLY,
			[['    then action land;\n', '']],
			[['then action land;', 'then action land;\n    then action park;']]
		);
		expect(asked(merged)).toEqual([
			{
				what: 'After cruise',
				where: ['Fly'],
				mine: null,
				theirs: 'then action land;\nthen action park;'
			}
		]);
		expect(chosen(merged, 'mine')).toBe(FLY.replace('    then action land;\n', ''));
	});

	it('are asked about as a whole when one side put them in another order', () => {
		const merged = merge(
			FLY,
			[
				(t) =>
					t
						.replace('    then action takeOff;\n', '')
						.replace('    then action land;\n', '    then action land;\n    then action takeOff;\n')
			],
			[['then done;', 'then action park;\n    then done;']]
		);
		expect(merged.conflicts.map((c) => c.what)).toEqual(['action def Fly']);
	});
});

describe('what it leaves to a comparison as text', () => {
	it('is a file whose brackets, comments or quotes don’t pair up', () => {
		for (const broken of ['package A {', 'package A { } }', 'part def A; /* x', "part def 'A;\n"])
			expect(mergeElements('part def A;\n', 'part def B;\n', broken), broken).toBeNull();
	});
	it('is a file whose elements both sides put in other orders', () => {
		const text = (names: string) =>
			names
				.split('')
				.map((n) => `part def ${n};\n`)
				.join('');
		expect(mergeElements(text('ABC'), text('BAC'), text('ACB'))).toBeNull();
	});
});

describe('the demo project', () => {
	const files = demoFiles();

	it('is cut into members without losing a character', () => {
		for (const { path, text } of files) {
			const body = splitMembers(text);
			expect(body && bodyText(body), path).toBe(text);
		}
	});

	it('merges random edits by two people without losing one of them', () => {
		const random = mulberry(20261226);
		const pick = (n: number) => Math.floor(random() * n);
		let questions = 0;
		for (const { path, text } of files)
			for (let round = 0; round < 6; round++) {
				const mine = shuffled(text, 'Mine', pick);
				const theirs = shuffled(text, 'Theirs', pick);
				const merged = mergeElements(text, mine.text, theirs.text);
				if (!merged) continue; // Both in other orders.
				const all = chosen(merged, 'mine') + chosen(merged, 'theirs');
				for (const mark of [...mine.marks, ...theirs.marks])
					expect(all.includes(mark), `${path}: ${mark}`).toBe(true);
				// With one side unchanged, it is the other.
				expect(mergedText(mergeElements(text, mine.text, text)!)).toBe(mine.text);
				expect(mergedText(mergeElements(text, text, theirs.text)!)).toBe(theirs.text);
				questions += merged.conflicts.length;
			}
		expect(questions).toBeGreaterThan(10);
	});
});

/** A small repeatable random number generator. */
function mulberry(seed: number) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** The text with a few members added, noted on or taken out, and what to look for afterwards. */
function shuffled(text: string, who: string, pick: (n: number) => number) {
	const marks: string[] = [];
	const root = splitMembers(text)!;
	const bodies: Body[] = [];
	const collect = (body: Body) => {
		if (body.members.length) bodies.push(body);
		for (const m of body.members) if (m.body) collect(m.body);
	};
	collect(root);
	for (let i = 0; i < 4; i++) {
		const { members } = bodies[pick(bodies.length)]!;
		const at = pick(members.length);
		const member = members[at];
		if (!member) continue;
		const mark = `${who}${i}`;
		const kind = pick(3);
		if (kind === 0) {
			// Before a result expression or a step is as good a place as any.
			members.splice(at, 0, {
				...splitMembers(`part def ${mark};`)!.members[0]!,
				lead: member.lead
			});
			marks.push(mark);
		} else if (kind === 1) {
			member.lead += `/* ${mark} */ `;
			marks.push(mark);
		} else if (members !== root.members) members.splice(at, 1);
	}
	const out = bodyText(root);
	return { text: out, marks: marks.filter((mark) => out.includes(mark)) };
}
