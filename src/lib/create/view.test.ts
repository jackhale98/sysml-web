import { describe, expect, it } from 'vitest';
import { missingFor, viewKind } from './view';

const usage = (kind: string) => ({ kind, isDefinition: false });
const definition = (kind: string) => ({ kind, isDefinition: true });
const missing = (id: string, elements: { kind: string; isDefinition: boolean }[], options = 0) =>
	missingFor(viewKind(id)!, elements, options);

describe('views of what a project doesn’t have yet', () => {
	it('say what is missing and what to add first', () => {
		const start = [definition('package'), definition('requirement')];
		expect(missing('requirements', start)).toEqual({
			label: 'No requirements yet',
			add: { kind: 'requirement', label: 'Add a requirement' }
		});
		expect(missing('states', start)?.add?.kind).toBe('state def');
		expect(missing('bom', [definition('part')])?.add?.kind).toBe('part');
		expect(missing('interfaces', start)?.label).toBe('No ports yet');
		// No form makes one: only said.
		expect(missing('variants', start)).toEqual({ label: 'No product configurations yet' });
	});

	it('are offered once there is something to show, or when they can start empty', () => {
		expect(missing('requirements', [usage('requirement')])).toBeNull();
		expect(missing('states', [usage('exhibit')])).toBeNull();
		expect(missing('sequence', [definition('part')])).toBeNull();
		expect(missing('variants', [], 1)).toBeNull();
		expect(missing('general', [])).toBeNull();
		expect(missing('usecases', [])).toBeNull();
	});
});
