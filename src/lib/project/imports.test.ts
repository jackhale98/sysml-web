import { describe, expect, it } from 'vitest';
import { importsAt, isImported } from './imports.ts';

describe('the imports in force at a place', () => {
	const text = `private import Top::*;
package A {
    doc /* About A; import NotThis::*; */
    private import SI::*;
    // import Commented::*;
    public import all Lib :: 'A Name';
    package Inner {
        import Deep::**;
        part inner;
    }
    part a;
}
package B {
    import Late::*[@Safety];
    part b { attribute c = 1; }
}
`;
	const at = (place: string) => importsAt(text, text.indexOf(place));

	it('are those of the packages around it, not of others in the file or in comments', () => {
		expect(at('part a;')).toEqual(['Top::*', 'SI::*', "Lib::'A Name'"]);
		expect(at('part inner')).toEqual(['Top::*', 'SI::*', "Lib::'A Name'", 'Deep::**']);
		expect(at('attribute c')).toEqual(['Top::*', 'Late::*[@Safety]']);
		expect(importsAt(text, text.length)).toEqual(['Top::*']);
	});

	it('bring in a name themselves, with its package, or with one around that', () => {
		const imports = ['SI::kg', 'ISQ::*', 'Lib::**', 'Late::*[@Safety]'];
		for (const name of ['SI::kg', 'ISQ::mass', 'ISQ::*', 'Lib::Motor', 'Lib::Inner::Rotor'])
			expect(isImported(imports, name), name).toBe(true);
		for (const name of ['SI::m', 'SI::*', 'ISQ::Base::x', 'Library::x', 'Late::x', 'kg'])
			expect(isImported(imports, name), name).toBe(false);
	});
});
