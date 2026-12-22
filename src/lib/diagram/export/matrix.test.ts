import { describe, expect, it } from 'vitest';
import type { DependencyMatrix, MatrixItem, MatrixLink } from '#lib/engine/types.ts';
import { matrixSvg } from './matrix.ts';

const item = (name: string, over: Partial<MatrixItem> = {}): MatrixItem => ({
	id: name,
	name,
	qualifiedName: name,
	path: name,
	kind: 'part',
	type: null,
	depth: 0,
	parent: null,
	file: 'a.sysml',
	start: 0,
	end: 0,
	...over
});
const link = (from: number, to: number, over: Partial<MatrixLink> = {}): MatrixLink => ({
	from,
	to,
	kind: 'flow',
	mutual: false,
	file: 'a.sysml',
	start: 0,
	end: 0,
	...over
});
const cable = { kind: 'connection', mutual: true, definition: 'PowerCable' } as const;
const matrix = (over: Partial<DependencyMatrix> = {}): DependencyMatrix => ({
	view: 'v',
	elements: 'parts',
	kinds: ['connection', 'flow'],
	available: ['connection', 'flow', 'binding'],
	order: 'model',
	cells: 'marks',
	scope: 'drone',
	items: [item('pump'), item('<tank>'), item('valve'), item('frame')],
	links: [
		link(0, 1, { item: 'Water' }),
		link(0, 1, { item: 'Air' }),
		link(0, 2, cable),
		link(1, 2, { kind: 'binding', mutual: true })
	],
	outside: [],
	warnings: [],
	...over
});
const words = (svg: string) => [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!);

describe('dependency matrix export', () => {
	it('is a standalone SVG, with no CSS and names only as text', () => {
		const { svg } = matrixSvg(matrix(), 'Parts');
		expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
		for (const banned of ['<style', 'class=', 'var(', '<tank', 'NaN', 'undefined'])
			expect(svg).not.toContain(banned);
		expect(svg).toContain('&lt;tank&gt;');
	});

	it('marks the links that count, says what the marks mean, and flags what has none', () => {
		const said = words(matrixSvg(matrix(), 'Parts').svg);
		expect(said[0]).toBe('4 parts of drone, 3 links');
		// Two flows one way; a connection in both its cells; each mark once more in the key.
		expect(said.filter((w) => w === 'F')).toHaveLength(2);
		expect(said.filter((w) => w === 'C')).toHaveLength(3);
		expect(said.filter((w) => w === 'B')).toHaveLength(0);
		expect(said).toContain('passes an item to');
		const one = matrix({ kinds: ['connection', 'flow', 'binding'], links: [link(0, 1)] });
		expect(words(matrixSvg(one, 'Parts').svg).join()).not.toMatch(/connected|bound/);
		expect(said).not.toContain('no interface definition');
		expect(said.filter((w) => w === 'No links')).toHaveLength(1);
		const plain = matrix({ links: [link(0, 2, { ...cable, definition: undefined })] });
		expect(words(matrixSvg(plain, 'Parts').svg)).toContain('no interface definition');
	});

	it('names what passes in an N² chart', () => {
		const said = words(matrixSvg(matrix({ cells: 'names' }), 'Parts').svg);
		expect(said).toEqual(expect.arrayContaining(['Water, Air', 'Power cable']));
		expect(said).not.toContain('F');
		// The parts are on the diagonal alone, and the text says which way to read.
		expect(said.filter((w) => w === 'Pump')).toHaveLength(1);
		expect(said).toContain('No links');
		expect(said).toContain('Interfaces and items, from the row to the column');
	});

	it('outlines suggested modules when the view asks for them', () => {
		expect(words(matrixSvg(matrix(), 'Parts').svg).join()).not.toMatch(/odule/);
		const said = words(matrixSvg(matrix({ order: 'clustered' }), 'Parts').svg);
		expect(said.filter((w) => /odule 1$/.test(w))).toHaveLength(1);
	});

	it('keeps every cell, and the key, inside the picture', () => {
		const items = Array.from({ length: 30 }, (_, i) => item(`aRatherLongNameForPart${i}`));
		const all = matrix().available.concat('allocation', 'typing');
		const links = all.map((kind) => link(29, 28, { kind }));
		const { svg, width, height } = matrixSvg(matrix({ items, links, kinds: all }), 'Parts');
		for (const [, x, y, w, h] of svg.matchAll(
			/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g
		)) {
			expect(Number(x) + Number(w)).toBeLessThanOrEqual(width);
			expect(Number(y) + Number(h)).toBeLessThanOrEqual(height);
		}
	});
});
