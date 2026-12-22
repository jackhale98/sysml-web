import { beforeAll, describe, expect, it } from 'vitest';
import type { Analysis, Span } from '#lib/engine/types.ts';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import { buildContext } from '#lib/dataio/import-plan.ts';
import { collectElements } from './elements';
import { collectRequirements, requirementsSatisfiedBy } from './requirements';
import { displayReference, stringValue, unescapeName } from './names';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const span = (start_byte: number): Span => ({
	start_row: 1,
	start_col: 1,
	end_row: 1,
	end_col: 1,
	start_byte,
	end_byte: start_byte + 1
});

const analysis: Analysis = {
	diagnostics: [],
	model: {
		file: 'requirements/System.sysml',
		definitions: [],
		syntax_errors: [],
		usages: [
			{
				kind: 'requirement',
				name: "'Max take-off mass'",
				short_name: "'SYS-002'",
				type_ref: 'EngineeringRequirement',
				doc: 'The MTOW shall not exceed 2 kg.',
				span: span(10)
			},
			{
				kind: 'attribute',
				name: 'priority',
				type_ref: null,
				parent_def: "'Max take-off mass'",
				redefinition: 'priority',
				value_expr: 'Priority::high',
				span: span(20)
			},
			{
				kind: 'attribute',
				name: 'verificationMethod',
				type_ref: null,
				parent_def: "'Max take-off mass'",
				redefinition: 'verificationMethod',
				value_expr: '(VerificationMethod::test, VerificationMethod::analysis)',
				span: span(30)
			},
			{
				kind: 'requirement',
				name: 'geofence',
				type_ref: null,
				span: span(40)
			}
		],
		annotations: [
			{
				metadata_type: 'StatusInfo',
				values: [
					['status', 'StatusKind::open'],
					['owner', '"J. Hale"']
				],
				target: "'Max take-off mass'",
				span: span(50)
			},
			{
				metadata_type: 'ModelingMetadata::Rationale',
				values: [['text', '"Class C1 limit."']],
				target: "'Max take-off mass'",
				span: span(60)
			}
		],
		satisfactions: [
			{ requirement: "'Max take-off mass'", by: 'droneSystem.airframe', span: span(70) },
			{ requirement: "Reqs::'SYS-002'", by: "droneSystem.'flight controller'", span: span(80) }
		],
		verifications: []
	}
};

describe('collectRequirements', () => {
	const [mtow, geofence] = collectRequirements([analysis]);

	it('reads ids, titles and text', () => {
		expect(mtow).toMatchObject({
			id: 'SYS-002',
			title: 'Max take-off mass',
			text: 'The MTOW shall not exceed 2 kg.'
		});
	});

	it('reads attributes and standard metadata', () => {
		expect(mtow).toMatchObject({
			priority: 'high',
			kind: null,
			verificationMethods: ['test', 'analysis'],
			status: 'open',
			owner: 'J. Hale',
			rationale: 'Class C1 limit.'
		});
	});

	it('matches trace links by name, short name and qualified name', () => {
		expect(mtow?.satisfiedBy).toEqual(['droneSystem.airframe', 'droneSystem.flight controller']);
		expect(mtow?.verifiedBy).toEqual([]);
	});

	it('tolerates bare requirements', () => {
		expect(geofence).toMatchObject({ id: null, title: 'geofence', status: null, satisfiedBy: [] });
	});
});

describe('requirements that share a name', () => {
	it('each keep their own attributes and metadata, in the rows and for an import', () => {
		const text = `package A {
    private import ModelingMetadata::*;
    requirement def Req { attribute priority : ScalarValues::String; }
    package Air {
        requirement <'A-1'> mass : Req { :>> priority = "high"; @StatusInfo { owner = "Ann"; status = StatusKind::open; } }
    }
    package Ground {
        requirement <'G-1'> mass : Req { :>> priority = "low"; @StatusInfo { owner = "Bob"; status = StatusKind::open; } }
    }
}
`;
		const analyses = host.analyzeProject([{ path: 'a.sysml', text }]);
		const rows = collectRequirements(analyses);
		expect(rows.map((r) => [r.id, r.priority, r.owner])).toEqual([
			['A-1', '"high"', 'Ann'],
			['G-1', '"low"', 'Bob']
		]);
		const { byId } = buildContext(analyses, { 'a.sysml': text }, rows);
		for (const [id, priority, owner] of [
			['A-1', 'high', 'Ann'],
			['G-1', 'low', 'Bob']
		] as const)
			expect(byId.get(id)?.values).toMatchObject({
				'feature:priority': priority,
				'metadata:StatusInfo.owner': owner
			});
	});
});

describe('coverage through derived requirements', () => {
	it('goes by the requirement a derivation names, as the tables do, when names repeat', () => {
		const text = (satisfied: string) => `package M {
    private import RequirementDerivation::*;
    part drone;
    package A { requirement mass { doc /* its own */ } }
    package B { requirement mass { doc /* derived from the need */ } }
    requirement need { doc /* the need */ }
    #derivation connection {
        end #original ::> need;
        end #derive ::> B::mass;
    }
    satisfy ${satisfied} by drone;
}
`;
		for (const [satisfied, covered] of [
			['A::mass', null],
			['B::mass', 'derived']
		] as const) {
			const files = [{ path: 'm.sysml', text: text(satisfied) }];
			const analyses = host.analyzeProject(files);
			expect(analyses.flatMap((a) => a.model.syntax_errors)).toEqual([]);
			const rows = collectRequirements(analyses, { 'm.sysml': files[0]!.text });
			const need = rows.find((r) => r.title === 'need')!;
			expect(need.satisfied).toBe(covered);
			expect(need.derivedInto).toEqual([rows.find((r) => r.text === 'derived from the need')!.key]);
			const gaps = host.renderView(files, 'RequirementGaps');
			const gap = gaps.rows.find((r) => r.includes('need'))!;
			expect(gap[gaps.columns.indexOf('satisfied')]).toBe(covered ? '1' : '0');
		}
	});
});

describe('names', () => {
	it('unescapes unrestricted names', () => {
		expect(unescapeName("'it\\'s'")).toBe("it's");
		expect(unescapeName('plain')).toBe('plain');
		expect(displayReference("a::'b c'.d")).toBe('a::b c.d');
		expect(stringValue('"x \\"y\\""')).toBe('x "y"');
	});
});

describe('requirements an element satisfies', () => {
	it('goes by the element, not by its name', async () => {
		const text = `package Model {
    package A { part drone; requirement mass; satisfy mass by drone; }
    package B { part drone; requirement range; satisfy range by drone; }
}
`;
		const analyses = host.analyzeProject([{ path: 'm.sysml', text }]);
		const elements = collectElements(analyses);
		const rows = collectRequirements(analyses);
		const drones = elements.filter((e) => e.label === 'drone');
		expect(
			drones.map((d) => requirementsSatisfiedBy(d, rows, elements, analyses).map((r) => r.title))
		).toEqual([['mass'], ['range']]);
	}, 60_000);
});

describe('kinds of requirement from the standard library', () => {
	it('are read from the definition a requirement has, directly or further up', () => {
		const text = `package P {
			private import Requirements::*;
			requirement def Function :> FunctionalRequirementCheck;
			requirement def Lift :> Function;
			requirement def Own { attribute kind; }
			requirement a : PerformanceRequirementCheck;
			requirement b : Lift;
			requirement c : Own { :>> kind = 1; }
			requirement d : Own;
		}`;
		const rows = collectRequirements(host.analyzeProject([{ path: 'p.sysml', text }]));
		expect(Object.fromEntries(rows.map((r) => [r.title, r.kind]))).toEqual({
			a: 'performance',
			b: 'functional',
			c: '1',
			d: null
		});
	});
});
