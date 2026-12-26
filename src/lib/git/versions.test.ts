import { describe, expect, it } from 'vitest';
import { combine, type Conflict } from './sync.ts';
import { toChoose, versionLines, wordDiff } from './versions.ts';

/** `a -gone- +new+` */
const marked = (before: string, text: string) =>
	wordDiff(before, text)
		.map(({ op, text }) => (op === 'add' ? `+${text}+` : op === 'del' ? `-${text}-` : text))
		.join('');

describe('what a version changed', () => {
	it('is marked word by word', () => {
		expect(marked('attribute mass = 3;', 'attribute mass = 4;')).toBe('attribute mass = -3-+4+;');
		expect(marked('part def Arm;', 'part def Boom :> Limb;')).toBe('part def -Arm-+Boom :> Limb+;');
		expect(marked('part x;', 'part x;')).toBe('part x;');
	});

	it('is shown line by line, with long unchanged stretches folded', () => {
		expect(versionLines('part a;', 'part b {\n}')).toEqual([
			[
				{ op: 'equal', text: 'part ' },
				{ op: 'del', text: 'a;' },
				{ op: 'add', text: 'b {' }
			],
			[{ op: 'add', text: '}' }]
		]);
		const text = Array.from({ length: 30 }, (_, i) => `part p${i};`).join('\n');
		const lines = versionLines(text, text.replace('p15;', 'p15x;'));
		expect(lines.map((l) => (typeof l === 'number' ? l : l.map((s) => s.text).join('')))).toEqual([
			'part p0;',
			12,
			'part p13;',
			'part p14;',
			'part p15p15x;',
			'part p16;',
			'part p17;',
			12
		]);
	});
});

it('says how much there is to choose', () => {
	const model = combine(
		'A.sysml',
		'part a = 1;\npart b = 1;\n',
		'part a = 2;\npart b = 2;\n',
		'part a = 3;\npart b = 3;\n'
	) as Conflict;
	const file = combine('A.md', 'a', 'b', 'c') as Conflict;
	expect(toChoose([model])).toBe('2 elements');
	expect(toChoose([file])).toBe('1 file');
	expect(toChoose([model, file, file])).toBe('2 elements and 2 files');
});
