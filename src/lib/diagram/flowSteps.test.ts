/**
 * Steps that send, wait, set, choose and repeat, as the action flow's forms
 * write them: each plan is applied, the result analysed (no problems) and
 * read back as the form shows it.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import { buildTree, collectElements } from '#lib/project/elements.ts';
import { planAddFlowNode, planSuccession } from './behaviorEdits.ts';
import { clausesIn } from './flowClauses.ts';
import {
	emptyStep,
	insidePlace,
	planAddStep,
	planEditStep,
	planNameStep,
	readStep,
	routesFrom,
	stepPlaces,
	type StepKind,
	type StepSpec
} from './flowSteps.ts';
import { ownersOf } from './model.ts';
import type { ModelContext, Plan } from './relationships.ts';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const PATH = 'model/Patrol.sysml';
const START = `package Demo {
    private import ScalarValues::*;

    item def Alarm;
    port def Radio;
    part def Camera {
        port link : Radio;
    }

    action def Patrol {
        attribute level : Real;
        attribute ready : Boolean;
        part camera : Camera;
    }
}
`;

class Project {
	text: string;
	ctx!: ModelContext;
	constructor(text = START) {
		this.text = text;
		this.analyse();
	}
	private analyse() {
		const analyses = host.analyzeProject([{ path: PATH, text: this.text }]);
		const elements = collectElements(analyses);
		this.ctx = {
			elements,
			owners: ownersOf(buildTree(elements)),
			textOf: (path) => (path === PATH ? this.text : undefined),
			analyses
		};
	}
	apply(plan: Plan | string): this {
		if (typeof plan === 'string') throw new Error(plan);
		const step = plan.steps[0]!;
		if (step.kind !== 'patch') throw new Error(`unexpected ${step.kind}`);
		this.text = step.after;
		this.analyse();
		const problems = this.ctx.analyses.flatMap((a) =>
			[...a.model.syntax_errors, ...a.diagnostics].map((d) => d.message)
		);
		expect(problems, this.text).toEqual([]);
		return this;
	}
	el(name: string) {
		const found = this.ctx.elements.find((e) => e.label === name && e.file === PATH);
		if (!found) throw new Error(`no ${name} in\n${this.text}`);
		return found;
	}
	add(kind: StepKind, name: string, spec: Partial<StepSpec>, owner = 'Patrol', clause?: string) {
		return this.apply(
			planAddStep(this.el(owner), kind, name, { ...emptyStep(), ...spec }, false, this.ctx, clause)
		);
	}
	change(name: string, spec: Partial<StepSpec>) {
		const read = readStep(this.el(name), this.ctx)!;
		return this.apply(planEditStep(this.el(name), { ...read.spec, ...spec }, this.ctx));
	}
	drawn(): string[] {
		return host
			.diagram('actions', [{ path: PATH, text: this.text }], 'Patrol')
			.nodes.map((n) => n.id);
	}
}

const STEPS: [kind: StepKind, spec: Partial<StepSpec>, written: string][] = [
	['send', { signal: 'Alarm' }, 'action x send new Alarm();'],
	[
		'send',
		{ signal: 'Alarm', route: 'via camera.link' },
		'action x send new Alarm() via camera.link;'
	],
	['send', { signal: 'Alarm', route: 'to camera' }, 'action x send new Alarm() to camera;'],
	['accept', { signal: 'Alarm' }, 'action x accept Alarm;'],
	[
		'accept',
		{ signal: 'heard : Alarm', route: 'via camera.link' },
		'action x accept heard : Alarm via camera.link;'
	],
	['accept', { wait: 'change', condition: 'level > 0.5' }, 'action x accept when level > 0.5;'],
	['accept', { wait: 'after', seconds: '5' }, 'action x accept after 5 [SI::s];'],
	['assign', { target: 'level', value: 'level + 0.1' }, 'action x assign level := level + 0.1;'],
	['if', { condition: 'level > 0.5' }, 'action x if level > 0.5 {'],
	['loop', { while: 'level < 0.9', until: 'ready' }, 'action x while level < 0.9 {'],
	['loop', { until: 'ready' }, 'action x loop {'],
	['loop', { repeat: 'for', variable: 'i', collection: '1..4' }, 'action x for i in 1..4 {']
];

describe('a step that says what it does', () => {
	it.each(STEPS)('%s %j', (kind, spec, written) => {
		const p = new Project().add(kind, 'x', spec);
		expect(p.text).toContain(`        ${written}\n`);
		expect(p.drawn()).toContain('x');
		// The form shows what was typed, and saving it as it is changes nothing.
		expect(readStep(p.el('x'), p.ctx)).toEqual({ kind, spec: { ...emptyStep(), ...spec } });
		const before = p.text;
		expect(p.change('x', {}).text).toBe(before);
	});

	it('declares what it sends or waits for when that is new', () => {
		const p = new Project().add('send', 'report', { signal: 'low battery' });
		expect(p.text).toContain('    item def LowBattery;');
		expect(p.text).toContain('action report send new LowBattery();');
		p.add('accept', 'listen', { signal: 'go : Launch' });
		expect(p.text).toContain('    item def Launch;');
		expect(p.text).toContain('action listen accept go : Launch;');
	});

	it.each<[StepKind, Partial<StepSpec>]>([
		['send', {}],
		['accept', {}],
		['accept', { wait: 'change' }],
		['accept', { wait: 'after', seconds: 'soon' }],
		['assign', { target: 'level' }],
		['if', {}],
		['if', { condition: 'level >' }],
		['loop', {}],
		['loop', { repeat: 'for' }]
	])('says what is missing: %s %j', (kind, spec) => {
		const p = new Project();
		const plan = planAddStep(p.el('Patrol'), kind, 'x', { ...emptyStep(), ...spec }, false, p.ctx);
		expect(plan).toBeTypeOf('string');
	});
});

describe('changing a step', () => {
	it('keeps the steps inside a loop as it goes between while, until and for', () => {
		const p = new Project().add('loop', 'again', { while: 'level < 0.9' });
		p.apply(planAddFlowNode(p.el('again'), 'action', 'charge', false, p.ctx));
		p.change('again', { until: 'ready' });
		expect(p.text).toMatch(/while level < 0\.9 \{\s+action charge;\s+\} until ready;/);
		p.change('again', { repeat: 'for', collection: '1..3' });
		expect(p.text).toMatch(/action again for i in 1\.\.3 \{\s+action charge;\s+\}\n/);
		expect(p.text).not.toContain('until');
	});

	it('leaves to the text what the form can’t show', () => {
		const p = new Project(
			START.replace(
				'part camera : Camera;',
				'part camera : Camera;\n        action over for i : Integer in 1..4 { }\n        action pass send camera;'
			)
		);
		expect(readStep(p.el('over'), p.ctx)).toBeNull();
		expect(readStep(p.el('pass'), p.ctx)).toBeNull();
		expect(readStep(p.el('Patrol'), p.ctx)).toBeNull();
	});
});

describe('the branches of an if', () => {
	it('take steps of their own, and write the else with its first', () => {
		const p = new Project().add('if', 'check', { condition: 'level > 0.5' });
		expect(clausesIn(p.text, p.el('check')).map((c) => [c.id, !!c.missing])).toEqual([
			['then', false],
			['else', true]
		]);
		const into = (clause: string, name: string, start = false) =>
			p.apply(planAddFlowNode(p.el('check'), 'action', name, start, p.ctx, { clause }));
		into('then', 'fly', true);
		into('else', 'wait', true);
		into('else', 'rest');
		into('then', 'land');
		p.apply(planSuccession(p.el('wait'), p.el('rest'), null, p.ctx));
		p.apply(planSuccession(p.el('fly'), p.el('land'), null, p.ctx));
		p.add('send', 'report', { signal: 'Alarm' }, 'check', 'else');
		expect(p.drawn()).toEqual(
			expect.arrayContaining([
				'check.then.fly',
				'check.then.land',
				'check.else.wait',
				'check.else.rest',
				'check.else.report'
			])
		);
		// Each succession is in its own branch.
		const [then, otherwise] = clausesIn(p.text, p.el('check'));
		expect(p.text.slice(then!.from, then!.to)).toContain('first fly then land;');
		expect(p.text.slice(otherwise!.from, otherwise!.to)).toContain('first wait then rest;');
		expect(planSuccession(p.el('fly'), p.el('wait'), null, p.ctx)).toBe(
			'These are in different branches of check.'
		);
		// The condition changes; the branches stay.
		p.change('check', { condition: 'ready' });
		expect(p.text).toContain('action check if ready {');
		expect(p.drawn()).toContain('check.else.report');
	});

	it('are found with an else if between them', () => {
		const p = new Project(
			START.replace(
				'part camera : Camera;',
				'part camera : Camera;\n        action check if ready { } else if level > 0.5 { action a; } else { action b; }'
			)
		);
		expect(clausesIn(p.text, p.el('check')).map((c) => [c.id, c.condition])).toEqual([
			['then', undefined],
			['else if', 'level > 0.5'],
			['else', undefined]
		]);
		expect(clausesIn(p.text, p.el('Patrol'))).toEqual([]);
	});
});

it('names a step written without one', () => {
	const p = new Project(
		START.replace(
			'part camera : Camera;',
			'part camera : Camera;\n        first start;\n        then if ready { action a; }\n        then done;'
		)
	);
	const drawn = host
		.diagram('actions', [{ path: PATH, text: p.text }], 'Patrol')
		.nodes.find((n) => n.id === 'if#1')!;
	p.apply(planNameStep(drawn.element!, 'checkLevel', p.ctx));
	expect(p.text).toContain('then action checkLevel if ready { action a; }');
	expect(p.drawn()).toContain('checkLevel.then.a');
});

it('says where a new step can go: the flow, or inside what is selected', () => {
	const p = new Project()
		.add('if', 'check', { condition: 'ready' })
		.add('loop', 'again', { until: 'ready' }, 'check', 'then')
		.add('send', 'report', { signal: 'Alarm' });
	const places = (selected?: string) =>
		stepPlaces(p.el('Patrol'), selected ? p.el(selected) : undefined, p.ctx).map((x) => x.label);
	expect(places()).toEqual(['Patrol']);
	expect(places('report')).toEqual(['Patrol']);
	expect(places('again')).toEqual(['Patrol', 'Inside again', 'check, then', 'check, else']);
	expect(insidePlace(p.el('check'), p.ctx)).toBe(`${p.el('check').key}#then`);
	expect(insidePlace(p.el('report'), p.ctx)).toBeUndefined();
});

it('offers the ports and parts around a flow', () => {
	const p = new Project();
	expect(routesFrom(p.el('Patrol'), p.ctx)).toEqual({ ports: ['camera.link'], parts: ['camera'] });
});
