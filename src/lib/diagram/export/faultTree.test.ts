import { describe, expect, it } from 'vitest';
import type { FaultTreeDrawing, FaultTreeEvent } from '#lib/engine/types.ts';
import { layoutFaultTrees } from '../faultTreeLayout.ts';
import { faultTreeSvg } from './faultTree.ts';
import { TOKENS } from './palette.ts';

const event = (id: string, over: Partial<FaultTreeEvent> = {}): FaultTreeEvent => ({
	id,
	name: id,
	kind: 'basic',
	description: null,
	inputs: [],
	probability: 0.01,
	...over
});
const tree = (over: Partial<FaultTreeDrawing> = {}): FaultTreeDrawing => ({
	top: 'falls',
	events: [
		event('falls', { kind: 'top', gate: 'or', inputs: ['a', 'vote'], probability: 8.5e-6 }),
		event('vote', { kind: 'intermediate', gate: 'atLeast', k: 2, inputs: ['a', 'b', 'c'] }),
		event('a', {
			description: 'The <board> fails & takes everything that hangs on it with it, always'
		}),
		event('b', { kind: 'undeveloped' }),
		event('c', { probability: null })
	],
	probability: 8.5e-6,
	tolerable: { value: 1e-5, from: 'its hazard' },
	status: 'satisfied',
	cutSets: 6,
	smallestCutSet: 1,
	problems: [],
	...over
});
const draw = (...trees: FaultTreeDrawing[]) => faultTreeSvg(layoutFaultTrees(trees), 'Falls');
const words = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!);

describe('fault tree export', () => {
	it('is a standalone SVG, with no CSS and names only as text', () => {
		const { svg } = draw(tree());
		expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
		for (const banned of ['<style', 'class=', 'var(', '<board', 'foreignObject'])
			expect(svg).not.toContain(banned);
		expect(svg).toContain('The &lt;board&gt; fails &amp;');
	});

	it('says what the analysis made of the tree, and each event with its gate and probability', () => {
		const said = words(draw(tree()).svg);
		expect(said.slice(0, 2)).toEqual([
			'falls: probability 8.5E-6, at most 1E-5 · 6 minimal cut sets',
			'Satisfied'
		]);
		expect(said).toEqual(expect.arrayContaining(['OR', 'P = 8.5E-6', '2 of 3', '2/3', 'P = —']));
		// Under both gates, and marked so.
		expect(said.filter((w) => w === 'a')).toHaveLength(2);
		expect(said.filter((w) => w === 'repeated')).toHaveLength(2);
		// Two lines of text at most, cut where it goes on.
		expect(said.filter((w) => w.endsWith('…'))).toHaveLength(2);
	});

	it('marks a top event that is too likely, and says what is missing', () => {
		const { danger, dangerWeak } = TOKENS.light;
		expect(draw(tree()).svg).not.toContain(danger);
		const { svg } = draw(tree({ status: 'violated' }));
		expect(svg).toContain(`fill="${dangerWeak}" stroke="${danger}"`);
		const problem = 'c has no probability, and that is what keeps the tree from being worked out';
		const undone = draw(tree({ probability: null, status: 'undecided', problems: [problem] }));
		expect(words(undone.svg)).toEqual(expect.arrayContaining(['falls: not worked out', problem]));
		expect(undone.height).toBe(draw(tree()).height + 20);
	});

	it('puts one tree under the other, clear of its lines', () => {
		const one = draw(tree());
		const two = draw(tree(), tree());
		expect(two.height).toBeGreaterThan(one.height * 2 - 60);
		expect(two.width).toBe(one.width);
		const moved = [...two.svg.matchAll(/<g transform="translate\(0 (\d+)\)">/g)].map((m) => m[1]);
		expect(moved).toEqual(['28', '56']);
		expect(one.startX).toBe(Math.round(layoutFaultTrees([tree()]).trees[0]!.events[0]!.cx));
	});
});
