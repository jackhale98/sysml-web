import { beforeAll, describe, expect, it, vi } from 'vitest';
import { hostEngine, openWorkspace, problemsOf } from '#lib/create/testing.ts';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import { toasts } from '#lib/ui/toasts.svelte.ts';
import type { WorkbenchUi } from '#lib/workbench/ui.svelte.ts';
import { SequenceEditing, type SequenceStage } from './sequenceEditing.svelte.ts';
import { messageId } from './sequenceEdits.ts';
import { layoutSequence, type SequenceLayout } from './sequenceLayout.ts';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const TALK = `package Talk {
    part def Rover;
    item def Plan;

    occurrence def Recall {
        ref part base : Rover;
        ref part rover : Rover;

        message call of Plan from base to rover;
        then message report from rover to base;
        then message stop from base to rover;
    }
}
`;
/** Its order is set apart from the messages: moving a line doesn't move it. */
const FIRST = TALK.replaceAll('then message', 'message').replace(
	'to rover;\n    }',
	'to rover;\n        first call then report;\n        first report then stop;\n    }'
);

async function stage(text = TALK, scope: string | null = 'Talk::Recall') {
	const workspace = await openWorkspace(host, [{ path: 'talk.sysml', text }]);
	const engine = hostEngine(host);
	const selected: string[] = [];
	const draw = (): SequenceLayout =>
		layoutSequence(host.diagram('sequence', workspace.sourceFiles(), scope));
	let layout = draw();
	const canvas = {
		workspace,
		engine,
		scope,
		ui: { select: (key: string) => void selected.push(key) } as unknown as WorkbenchUi,
		get layout() {
			return layout;
		},
		async settle() {
			await workspace.whenSettled();
			layout = draw();
		},
		elementOf: (at) =>
			workspace.elements.find(
				(e) =>
					e.file === at.element?.file &&
					at.element.start_byte >= e.span.start_byte &&
					at.element.start_byte < e.span.end_byte &&
					!workspace.elements.some(
						(x) =>
							x.file === e.file &&
							x.span.start_byte > e.span.start_byte &&
							x.span.start_byte <= at.element!.start_byte &&
							x.span.end_byte > at.element!.start_byte
					)
			),
		beside: () => ({ x: 0, y: 0 }),
		focus: () => {}
	} satisfies SequenceStage;
	const editing = new SequenceEditing(canvas);
	const names = () => layout.messages.map((m) => m.name);
	const arrow = (name: string) => layout.messages.find((m) => m.name === name)!;
	return { workspace, canvas, editing, names, arrow, selected };
}

describe('editing a sequence diagram', () => {
	it('adds what the form says, a new thing it carries with it, and selects it', async () => {
		const { workspace, canvas, editing, names, selected } = await stage();
		editing.addMessage({ from: 'rover', to: 'base', after: messageId(editing.messages[0]!) });
		const spec = { name: 'confirm', payload: 'plan accepted', from: 'rover', to: 'base' };
		const plan = editing.plan(spec, editing.form!.initial.after);
		if (typeof plan === 'string') throw new Error(plan);
		expect(await editing.submit(plan, spec)).toBeNull();
		expect(editing.form).toBeNull();
		await canvas.settle();
		expect(names()).toEqual(['call', 'confirm', 'report', 'stop']);
		expect(problemsOf(workspace)).toEqual([]);
		await vi.waitFor(() => expect(selected).toHaveLength(1));
	});

	it('changes a message and its name in one step', async () => {
		const { workspace, canvas, editing, names, arrow } = await stage();
		editing.editMessage(arrow('report'));
		const spec = { name: 'answer', payload: 'Plan', from: 'rover', to: 'base' };
		const plan = editing.plan(spec, '');
		if (typeof plan === 'string') throw new Error(plan);
		expect(await editing.submit(plan, spec)).toBeNull();
		await canvas.settle();
		expect(names()).toEqual(['call', 'answer', 'stop']);
		expect(workspace.text('talk.sysml')).toContain(
			'then message answer of Plan from rover to base;'
		);
		await workspace.undo();
		await canvas.settle();
		expect(workspace.text('talk.sysml')).toBe(TALK);
	});

	it('moves a message, unless other statements set the order', async () => {
		const say = vi.spyOn(toasts, 'show').mockImplementation(() => undefined as never);
		const one = await stage();
		await one.editing.move(one.arrow('stop'), -1);
		expect(one.names()).toEqual(['call', 'stop', 'report']);
		const moved = one.workspace.elements.find((e) => e.name === 'stop')!;
		expect(one.selected).toEqual([moved.key]);
		expect(say.mock.lastCall?.[0]).toBe('stop now comes before report');

		const two = await stage(FIRST);
		expect(two.names()).toEqual(['call', 'report', 'stop']);
		await two.editing.move(two.arrow('stop'), -1);
		expect(say.mock.lastCall?.[0]).toMatch(/^Other statements set this order/);
		expect(two.workspace.text('talk.sysml')).toBe(FIRST);
		say.mockRestore();
	});

	it('asks before deleting a lifeline, and takes its messages with it', async () => {
		const { workspace, canvas, editing } = await stage();
		editing.askDeleteLifeline(canvas.layout.lifelines.find((l) => l.name === 'rover')!);
		expect(editing.confirm?.title).toBe('Delete rover?');
		expect(await editing.confirm!.run()).toBeNull();
		await canvas.settle();
		expect(editing.lifelines.map((l) => l.name)).toEqual(['base']);
		expect(editing.messages).toEqual([]);
		expect(problemsOf(workspace)).toEqual([]);
	});
});
