import { describe, expect, it } from 'vitest';
import { ADD_OPTIONS, addableIn, canOwnMembers, elementText, formatName } from './templates';

describe('templates', () => {
	it('quotes names that are not basic identifiers', () => {
		expect(formatName('Battery')).toBe('Battery');
		expect(formatName(' flight controller ')).toBe("'flight controller'");
		expect(formatName("it's")).toBe("'it’s'");
		expect(formatName('interface')).toBe("'interface'");
	});

	it('writes idiomatic SysML for each kind', () => {
		expect(elementText('part def', 'Battery')).toBe('part def Battery {\n}');
		expect(elementText('part', 'battery', 'Battery')).toBe('part battery : Battery;');
		expect(elementText('port', 'powerIn', '')).toBe('port powerIn;');
		expect(elementText('requirement', 'max mass')).toContain("requirement 'max mass' {");
	});

	it('knows which elements can own members', () => {
		expect(canOwnMembers('package', true)).toBe(true);
		expect(canOwnMembers('part', true)).toBe(true);
		// A part of a design has parts of its own, as its definition has.
		expect(canOwnMembers('part', false)).toBe(true);
		expect(canOwnMembers('requirement', false)).toBe(true);
		expect(canOwnMembers('attribute', false)).toBe(false);
		expect(canOwnMembers('view', false)).toBe(false);
		expect(canOwnMembers('transition', false)).toBe(false);
	});

	it('offers what each element takes, the everyday kinds first', () => {
		const inPackage = addableIn({ kind: 'package', isDefinition: true });
		expect(inPackage.slice(0, 3)).toEqual(['requirement', 'part', 'package']);
		expect(inPackage).toContain('requirement def');
		const inPart = addableIn({ kind: 'part', isDefinition: true });
		expect(inPart).toContain('port');
		expect(inPart).not.toContain('package');
		expect(addableIn({ kind: 'part', isDefinition: false })).toEqual(inPart);
		expect(addableIn({ kind: 'enum', isDefinition: true })).toEqual(['enum']);
		expect(addableIn({ kind: 'use case', isDefinition: false })).toEqual(['action', 'attribute']);
		for (const kind of [...inPackage, ...inPart])
			expect(ADD_OPTIONS.some((o) => o.kind === kind)).toBe(true);
	});
});
