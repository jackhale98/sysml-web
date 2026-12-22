/**
 * Action flow views of steps written with their own syntax: `if`, loops,
 * `send`, `accept` and `assign`, named or not.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { DiagramGraph } from '../../types';
import type { ToolkitHost } from '../host';
import { loadHost } from '../testing';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const patrol = (body: string) => `package M {
    private import ScalarValues::*;
    item def Alarm { attribute level : Integer; }
    port def Radio;
    part def Camera { port radio : Radio; }
    action def Patrol {
        attribute level : Real;
        attribute ready : Boolean;
        part camera : Camera;
        first start;
        ${body}
        then done;
    }
}
`;

function draw(body: string): DiagramGraph {
	const files = [{ path: 'm.sysml', text: patrol(body) }];
	const problems = host
		.analyzeProject(files)
		.flatMap((a) => [...a.model.syntax_errors, ...a.diagnostics].map((d) => d.message));
	expect(problems).toEqual([]);
	return host.diagram('actions', files, 'Patrol');
}
const node = (g: DiagramGraph, id: string) => {
	const n = g.nodes.find((x) => x.id === id);
	expect(n, g.nodes.map((x) => x.id).join(', ')).toBeDefined();
	return [n!.stereotype, n!.label, ...n!.attributes.map(([k, t]) => `${k}: ${t}`)];
};
const inside = (g: DiagramGraph, id: string) =>
	g.edges.filter((e) => e.kind === 'containment' && e.source === id).map((e) => e.target);
const flow = (g: DiagramGraph) =>
	g.edges.filter((e) => e.kind === 'succession').map((e) => `${e.source} > ${e.target}`);

describe('steps with their own syntax', () => {
	it('an if shows its condition, and its branches as then, else if and else', () => {
		const g = draw(`then if level > 0.5 {
            action fly;
            then action land;
        } else if level > 0.2 {
            action wait;
        } else {
            action charge;
        }`);
		expect(node(g, 'if#1')).toEqual(['<<if>>', 'level > 0.5']);
		expect(inside(g, 'if#1')).toEqual(['if#1.then', 'if#1.else']);
		expect(node(g, 'if#1.then')).toEqual([null, 'then']);
		expect(inside(g, 'if#1.then')).toEqual(['if#1.then.fly', 'if#1.then.land']);
		expect(node(g, 'if#1.else')).toEqual(['<<else if>>', 'level > 0.2']);
		expect(inside(g, 'if#1.else')).toEqual(['if#1.else.then', 'if#1.else.else']);
		expect(inside(g, 'if#1.else.else')).toEqual(['if#1.else.else.charge']);
		expect(flow(g)).toEqual([
			'__initial__ > if#1',
			'if#1.then.fly > if#1.then.land',
			'if#1 > __final__'
		]);
	});

	it('loops hold their steps, with what they test', () => {
		const g = draw(`then action again while level < 0.9 {
            action charge;
        } until ready;
        then while not ready {
            action poll;
        }
        then loop {
            action listen;
        } until ready;
        then for i : Integer in 1..4 {
            action turn;
        }`);
		expect(node(g, 'again')).toEqual([
			'<<loop>>',
			'again',
			'while condition: level < 0.9',
			'until condition: ready'
		]);
		expect(inside(g, 'again')).toEqual(['again.charge']);
		expect(node(g, 'loop#1')).toEqual(['<<loop>>', 'while not ready']);
		expect(node(g, 'loop#2')).toEqual(['<<loop>>', 'until ready']);
		expect(node(g, 'for#1')).toEqual(['<<for>>', 'i in 1..4']);
		expect(inside(g, 'for#1')).toEqual(['for#1.turn']);
	});

	it('send, accept and assign show what they send, wait for and set', () => {
		const g = draw(`then accept go : Alarm via camera.radio;
        then action hear accept Alarm;
        then accept after 5 [SI::s];
        then send new Alarm(3) via camera.radio;
        then action report send new Alarm() to camera;
        then assign level := 0.0;`);
		expect(node(g, 'accept#1')).toEqual(['<<accept>>', 'go : Alarm via camera.radio']);
		expect(node(g, 'hear')).toEqual(['<<accept>>', 'hear', 'accepts: Alarm']);
		expect(node(g, 'accept#2')).toEqual(['<<accept>>', 'after 5 [SI::s]']);
		expect(node(g, 'send#1')).toEqual(['<<send>>', 'Alarm(3) via camera.radio']);
		expect(node(g, 'report')).toEqual(['<<send>>', 'report', 'sends: Alarm to camera']);
		expect(node(g, 'assign#1')).toEqual(['<<assign>>', 'level := 0.0']);
	});

	it('steps inside a branch or a loop are elements of the model, whatever holds them', () => {
		const text = patrol(`then action check if ready { action a; } else if level > 0.5 {
            action b;
        } else {
            action c { action d; }
        }
        then while ready { action e; }
        then action again while ready { action f; }`);
		const [model] = host.analyzeProject([{ path: 'm.sysml', text }]).map((a) => a.model);
		const found = model!.usages
			.filter((u) => /^[a-f]$/.test(u.name))
			.map((u) => [u.parent_def, u.qualified_name]);
		expect(found).toEqual([
			['check', 'M::Patrol::check::thenClause::a'],
			['check', 'M::Patrol::check::elseClause::thenClause::b'],
			['check', 'M::Patrol::check::elseClause::elseClause::c'],
			['c', 'M::Patrol::check::elseClause::elseClause::c::d'],
			['Patrol', 'M::Patrol::body::e'],
			['again', 'M::Patrol::again::body::f']
		]);
	});
});
