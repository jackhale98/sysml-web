/**
 * The SysML that editing a sequence diagram writes: each plan is applied,
 * the result analysed (no problems) and drawn again, in the order it says.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { demoFiles, loadHost } from '#lib/engine/toolkit/testing.ts';
import { buildTree, collectElements } from '#lib/project/elements.ts';
import { ownersOf } from './model.ts';
import type { ModelContext } from './relationships.ts';
import {
	messageId,
	newPayload,
	planAddMessage,
	planEditMessage,
	planMoveMessage,
	planRemoveLifeline,
	planRemoveMessage,
	type DrawnMessage,
	type SequencePlan
} from './sequenceEdits.ts';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const PATH = 'model/Shop.sysml';
const SALE = `package Shopping {
	item def Order;
	item def Bill;
	part def Shop {
		event occurrence got;
	}
	part def Person;

	occurrence def Sale {
		doc /* One sale. */

		ref part shop : Shop;
		ref part who : Person;
		ref part 'the bank' : Person;

		// The person starts.
		message ask of Order from who to shop.got;
		then message bill of Bill from shop to who {
			doc /* The bill; { not a brace }. */
		}
		// Paid in cash.
		then message pay from who to shop; // at the till
		then message thank from shop to who;
	}

	occurrence def Empty {
		ref part a : Person;
		ref part b : Shop;
	}
}
`;

class Sequence {
	text: string;
	ctx!: ModelContext;
	readonly scope: string;
	constructor(text = SALE, scope = 'Shopping::Sale') {
		this.text = text;
		this.scope = scope;
		this.read();
	}
	private get files() {
		return [{ path: PATH, text: this.text }];
	}
	private read() {
		const analyses = host.analyzeProject(this.files);
		const elements = collectElements(analyses);
		this.ctx = {
			elements,
			owners: ownersOf(buildTree(elements)),
			textOf: (path) => (path === PATH ? this.text : undefined),
			analyses
		};
	}
	get subject() {
		return this.el(this.scope.split('::').pop()!);
	}
	el(label: string) {
		return this.ctx.elements.find((e) => e.label === label)!;
	}
	get messages(): DrawnMessage[] {
		return host.diagram('sequence', this.files, this.scope).edges.map((e) => ({
			element: e.element!,
			name: e.message!.name,
			payload: e.message!.payload,
			from: e.source,
			to: e.target
		}));
	}
	get drawn() {
		return this.messages.map((m) =>
			`${m.name ?? '-'}: ${m.from} > ${m.to} ${m.payload ?? ''}`.trim()
		);
	}
	get order() {
		return this.messages.map(messageId);
	}
	/** Apply `make`'s plan and check the project after it. */
	edit(make: (m: DrawnMessage[], find: (name: string) => DrawnMessage) => SequencePlan | string) {
		const messages = this.messages;
		const plan = make(messages, (name) => messages.find((m) => m.name === name)!);
		if (typeof plan === 'string') throw new Error(plan);
		const step = plan.steps[0]!;
		if (step.kind !== 'patch') throw new Error(step.kind);
		expect(step.before).toBe(this.text);
		this.text = step.after;
		this.read();
		const problems = this.ctx.analyses.flatMap((a) =>
			[...a.model.syntax_errors, ...a.diagnostics].map((d) => d.message)
		);
		expect(problems, this.text).toEqual([]);
		expect(this.order, this.text).toEqual(plan.order);
		return plan;
	}
	/** The lines of the text with `word` in them. */
	lines(word: string) {
		return this.text
			.split('\n')
			.filter((l) => l.includes(word))
			.map((l) => l.trim());
	}
}

const spec = (name: string, from: string, to: string, payload = '') => ({
	name,
	from,
	to,
	payload
});

describe('adding a message', () => {
	it('goes right after the one before it, and declares what is new', () => {
		const s = new Sequence();
		const plan = s.edit((m, find) =>
			planAddMessage(
				s.subject,
				m,
				find('bill'),
				spec('ask the bank', 'shop', 'the bank', 'credit check'),
				s.ctx
			)
		);
		expect(s.order).toEqual(['ask', 'bill', 'ask the bank', 'pay', 'thank']);
		expect(plan.statement).toBe(
			"item def CreditCheck;\nthen message 'ask the bank' of CreditCheck from shop to 'the bank';"
		);
		expect(s.text).toMatch(/\n\t\t\}\n\t\tthen message 'ask the bank'.*\n\t\t\/\/ Paid in cash\./);
		expect(s.lines('CreditCheck;')).toEqual(['item def CreditCheck;']);
	});

	it('keeps a comment at the end of the line with its message', () => {
		const s = new Sequence();
		s.edit((m, find) => planAddMessage(s.subject, m, find('pay'), spec('x', 'who', 'who'), s.ctx));
		expect(s.text).toContain('to shop; // at the till\n\t\tthen message x from who to who;\n');
	});

	it('before all others, the first one then follows it', () => {
		const s = new Sequence();
		s.edit((m) => planAddMessage(s.subject, m, null, spec('enter', 'who', 'shop'), s.ctx));
		expect(s.text).toMatch(
			/\n\t\tmessage enter from who to shop;\n\t\t\/\/ The person starts\.\n\t\tthen message ask of/
		);
	});

	it('is the first of an interaction without any, also one without a body', () => {
		const s = new Sequence(SALE, 'Shopping::Empty');
		s.edit((m) => planAddMessage(s.subject, m, null, spec('hi', 'a', 'b', 'Order'), s.ctx));
		expect(s.lines('hi')).toEqual(['message hi of Order from a to b;']);
		s.edit((m) => planAddMessage(s.subject, m, m[0]!, spec('ho', 'b', 'a'), s.ctx));
		expect(s.drawn).toEqual(['hi: a > b Order', 'ho: b > a']);
	});

	it('says what is missing or taken', () => {
		const s = new Sequence();
		const add = (x: ReturnType<typeof spec>) =>
			planAddMessage(s.subject, s.messages, null, x, s.ctx);
		expect(add(spec(' ', 'who', 'shop'))).toBe('Give the message a name.');
		expect(add(spec('x', 'who', ''))).toBe('Choose who sends it and who receives it.');
		expect(add(spec('bill', 'who', 'shop'))).toBe('Sale already has something called bill.');
		expect(newPayload('Order', s.ctx)).toBeNull();
		expect(newPayload('late fee', s.ctx)).toBe('LateFee');
	});
});

describe('changing a message', () => {
	it('changes only what is different: an end that stays keeps its event', () => {
		const s = new Sequence();
		const change = (name: string, x: Partial<ReturnType<typeof spec>>) =>
			s.edit((m, find) => {
				const was = find(name);
				const now = { name, payload: was.payload ?? '', from: was.from, to: was.to, ...x };
				return planEditMessage(s.subject, m, was, now, s.ctx);
			});
		change('ask', { payload: 'Bill', from: 'the bank' });
		expect(s.lines('message ask')).toEqual(["message ask of Bill from 'the bank' to shop.got;"]);
		change('pay', { payload: 'Money', to: 'the bank' });
		expect(s.lines('message pay')).toEqual([
			"then message pay of Money from who to 'the bank'; // at the till"
		]);
		expect(change('bill', { payload: '' }).statement).toBe(
			'then message bill from shop to who { … }'
		);
		expect(s.text).toContain('doc /* The bill; { not a brace }. */');
	});

	it('of a named payload changes the type only', () => {
		const s = new Sequence(SALE.replace('of Order', 'of note : Order'));
		s.edit((m, find) =>
			planEditMessage(s.subject, m, find('ask'), spec('ask', 'who', 'shop', 'Bill'), s.ctx)
		);
		expect(s.lines('message ask')).toEqual(['message ask of note : Bill from who to shop.got;']);
	});

	it('moves it past its neighbour with its comments; the chain stays', () => {
		const s = new Sequence();
		s.edit((m, find) => planMoveMessage(s.subject, m, find('pay'), -1, s.ctx));
		expect(s.order).toEqual(['ask', 'pay', 'bill', 'thank']);
		expect(s.text).toMatch(/\/\/ Paid in cash\.\n\t\tthen message pay/);
		s.edit((m, find) => planMoveMessage(s.subject, m, find('ask'), 1, s.ctx));
		expect(s.order).toEqual(['pay', 'ask', 'bill', 'thank']);
		expect(s.text).toMatch(
			/\/\/ Paid in cash\.\n\t\tmessage pay .*\n\t\t\/\/ The person starts\.\n\t\tthen message ask/
		);
		expect(planMoveMessage(s.subject, s.messages, s.messages[0]!, -1, s.ctx)).toBe(
			'It is already the first message.'
		);
	});
});

describe('deleting', () => {
	it('a message leaves the others in order', () => {
		const s = new Sequence();
		s.edit((m, find) => planRemoveMessage(s.subject, m, find('ask'), s.ctx));
		expect(s.order).toEqual(['bill', 'pay', 'thank']);
		// It was the first: the next one follows nothing now.
		expect(s.lines('message bill')).toEqual(['message bill of Bill from shop to who {']);
		s.edit((m, find) => planRemoveMessage(s.subject, m, find('pay'), s.ctx));
		expect(s.lines('message thank')).toEqual(['then message thank from shop to who;']);
	});

	it('takes the successions that name it along', () => {
		const s = new Sequence(
			SALE.replace('then message thank', 'message thank').replace(
				'message thank from shop to who;',
				'message thank from shop to who;\n\t\tfirst pay then thank;'
			)
		);
		s.edit((m, find) => planRemoveMessage(s.subject, m, find('thank'), s.ctx));
		expect(s.text).not.toContain('first pay');
	});

	it('a lifeline goes with its messages', () => {
		const s = new Sequence();
		const at = (label: string) => ({ path: label, element: s.el(label) });
		const plan = s.edit((m) => planRemoveLifeline(s.subject, m, at('the bank'), s.ctx));
		expect(plan.label).toBe('Deleted the bank');
		const more = s.edit((m) => planRemoveLifeline(s.subject, m, at('who'), s.ctx));
		expect(more.label).toBe('Deleted who and its 4 messages');
		expect(s.messages).toEqual([]);
	});
});

it('refuses what is written elsewhere, instead of guessing', () => {
	const s = new Sequence(
		SALE.replace(
			'then message thank from shop to who;',
			'occurrence later { message thank from shop to who; }'
		)
	);
	const thank = s.messages.find((m) => m.name === 'thank')!;
	expect(planRemoveMessage(s.subject, s.messages, thank, s.ctx)).toBe(
		'thank is not written in Sale itself. Change it in the text.'
	);
});

it('edits the demo’s delivery', () => {
	const demo = demoFiles();
	const path = 'behavior/DeliverySequence.sysml';
	const at = demo.find((f) => f.path.endsWith('DeliverySequence.sysml'))!;
	expect(at.path.endsWith(path.split('/').pop()!)).toBe(true);
	const analyses = host.analyzeProject(demo);
	const elements = collectElements(analyses);
	const ctx: ModelContext = {
		elements,
		owners: ownersOf(buildTree(elements)),
		textOf: (p) => demo.find((f) => f.path === p)?.text,
		analyses
	};
	const subject = elements.find((e) => e.label === 'ParcelDelivery')!;
	const draw = (files: typeof demo) =>
		host.diagram('sequence', files, 'DeliverySequence::ParcelDelivery').edges.map((e) => ({
			element: e.element!,
			name: e.message!.name,
			payload: e.message!.payload,
			from: e.source,
			to: e.target
		}));
	const messages = draw(demo);
	const plan = planAddMessage(
		subject,
		messages,
		messages[1]!,
		spec('charge', 'drone', 'groundStation', 'Telemetry'),
		ctx
	);
	if (typeof plan === 'string') throw new Error(plan);
	expect(plan.statement).toBe('then message charge of Telemetry from drone to groundStation;');
	const step = plan.steps[0]!;
	const next = demo.map((f) =>
		f.path === step.path && step.kind === 'patch' ? { ...f, text: step.after } : f
	);
	expect(draw(next).map(messageId)).toEqual(plan.order);
});
