/**
 * Editing a sequence diagram: what is open on it (a form, a menu, a
 * question) and what each gesture does. The SysML is worked out in
 * `sequenceEdits.ts`; what is open is drawn by `SequenceEditor.svelte`.
 */
import { ArrowDown, ArrowRight, ArrowUp, FileCode, Pencil, Trash2 } from '@lucide/svelte';
import type { Engine } from '#lib/engine/client.ts';
import type { ModelElement } from '#lib/project/elements.ts';
import { sysmlName } from '#lib/project/names.ts';
import { isLibraryFile, type Workspace } from '#lib/project/workspace.svelte.ts';
import { toasts } from '#lib/ui/toasts.svelte.ts';
import { applySteps, renameElement, undoable } from '#lib/workbench/actions.ts';
import { shownElement } from '#lib/workbench/addPlaces.ts';
import type { WorkbenchUi } from '#lib/workbench/ui.svelte.ts';
import { signalChoices } from './behaviorEdits.ts';
import type { Ask } from './ConfirmBox.svelte';
import { modelContext } from './modelContext.ts';
import type { MenuItem } from './NodeMenu.svelte';
import type { XY } from './positions.ts';
import type { ModelContext } from './relationships.ts';
import {
	messageId,
	planAddMessage,
	planEditMessage,
	planMoveMessage,
	planRemoveLifeline,
	planRemoveMessage,
	type DrawnMessage,
	type MessageSpec,
	type SequencePlan
} from './sequenceEdits.ts';
import type { LifelineBox, MessageArrow, SequenceLayout } from './sequenceLayout.ts';

/** What the canvas gives: what it draws, and where things are. */
export interface SequenceStage {
	readonly workspace: Workspace;
	readonly ui: WorkbenchUi;
	readonly engine: Engine;
	readonly scope: string | null;
	readonly layout: SequenceLayout | null;
	/** Wait until the model and the diagram are of the text as it is. */
	settle(): Promise<void>;
	elementOf(at: { element?: { file: string; start_byte: number } }): ModelElement | undefined;
	/** Where a form opens beside a message or lifeline. */
	beside(at: MessageArrow | LifelineBox | null): XY;
	/** Give the focus back to a message or lifeline (or the canvas). */
	focus(name: string | null): void;
}

export interface MessageFormState extends XY {
	title: string;
	submit: string;
	initial: MessageSpec & { after: string };
	/** The message changed, by its id; a new one when null. */
	message: string | null;
}

const drawn = (m: MessageArrow): DrawnMessage => ({
	element: m.edge.element!,
	name: m.edge.message?.name ?? null,
	payload: m.payload,
	from: m.edge.source,
	to: m.edge.target
});

const find = (messages: readonly DrawnMessage[], id: string) =>
	messages.find((m) => messageId(m) === id);

export class SequenceEditing {
	form = $state.raw<MessageFormState | null>(null);
	menu = $state.raw<(XY & { title: string; items: MenuItem[]; focus: string }) | null>(null);
	confirm = $state.raw<Ask | null>(null);
	/** The form that adds a lifeline is open. */
	adding = $state(false);
	/** A lifeline being renamed. */
	renaming = $state.raw<ModelElement | null>(null);

	readonly #stage: SequenceStage;

	constructor(stage: SequenceStage) {
		this.#stage = stage;
	}

	readonly ctx: ModelContext = $derived.by(() => modelContext(this.#stage.workspace));

	/** The interaction drawn, when it can be changed. */
	readonly subject: ModelElement | null = $derived.by(() => {
		const { workspace, scope, layout } = this.#stage;
		const first = layout?.messages[0] ?? layout?.lifelines[0]?.node;
		const inside = first && this.#stage.elementOf('edge' in first ? first.edge : first);
		// Without a scope the engine draws the first interaction: what holds its messages.
		const shown = scope
			? shownElement(workspace, scope)
			: ((inside && this.ctx.owners.get(inside.key)) ?? null);
		return shown && !isLibraryFile(shown.file) && shown.kind !== 'package' ? shown : null;
	});

	get messages(): DrawnMessage[] {
		return (this.#stage.layout?.messages ?? []).filter((m) => m.edge.element).map(drawn);
	}

	get lifelines(): { path: string; name: string }[] {
		return (this.#stage.layout?.lifelines ?? []).map((l) => ({ path: l.node.id, name: l.name }));
	}

	get payloads(): string[] {
		return signalChoices(this.ctx).map((e) => e.label);
	}

	closeAll() {
		this.form = null;
		this.menu = null;
		this.adding = false;
		this.renaming = null;
	}

	addLifeline() {
		const open = !this.adding;
		this.closeAll();
		this.adding = open;
	}

	/** Ask for a new message; what is known already is filled in. */
	addMessage(known: { from?: string; to?: string; after?: string } = {}, at?: XY) {
		const { lifelines, messages } = this;
		if (!lifelines.length) return this.addLifeline();
		const from = known.from ?? lifelines[0]!.path;
		const next = lifelines.findIndex((l) => l.path === from) + 1;
		this.closeAll();
		const last = messages.at(-1);
		this.form = {
			title: 'New message',
			submit: 'Add message',
			message: null,
			initial: {
				name: '',
				payload: '',
				from,
				to: known.to ?? (lifelines[next] ?? lifelines[0]!).path,
				after: known.after ?? (last ? messageId(last) : '')
			},
			...(at ?? this.#stage.beside(null))
		};
	}

	editMessage(arrow: MessageArrow) {
		const m = drawn(arrow);
		this.closeAll();
		this.form = {
			title: `Message ${m.name ?? arrow.index + 1}`,
			submit: 'Save',
			message: messageId(m),
			initial: {
				name: m.name ?? '',
				payload: m.payload ?? '',
				from: m.from,
				to: m.to,
				after: ''
			},
			...this.#stage.beside(arrow)
		};
	}

	/** What the form writes, on the diagram as it is now. */
	plan = (spec: MessageSpec, after: string): SequencePlan | string => {
		const { subject, form, messages, ctx } = this;
		if (!subject || !form) return 'This interaction is no longer in the model.';
		if (form.message === null) {
			const previous = after ? find(messages, after) : null;
			if (previous === undefined) return 'The message it comes after is gone.';
			return planAddMessage(subject, messages, previous, spec, ctx);
		}
		const message = find(messages, form.message);
		if (!message) return 'This message is no longer in the model.';
		return planEditMessage(subject, messages, message, spec, ctx);
	};

	submit = async (plan: SequencePlan, spec: MessageSpec): Promise<string | null> => {
		const { form } = this;
		const { workspace } = this.#stage;
		const was = form?.message ? find(this.messages, form.message) : undefined;
		const element = was && this.#stage.elementOf({ element: was.element });
		const renamed = !!element && spec.name.trim() !== element.label;
		if (renamed && !spec.name.trim()) return 'Give the message a name.';
		const [step] = plan.steps;
		const same = step?.kind === 'patch' && step.before === step.after;
		if (!same || renamed) {
			const error = renamed
				? await undoable(
						workspace,
						`Changed ${spec.name.trim()}`,
						async (workspace) =>
							(same ? null : await applySteps(workspace, plan.label, plan.steps)) ??
							(await renameElement(workspace, element, spec.name))
					)
				: await this.#apply(plan, form?.message === null);
			if (error) return error;
		}
		this.form = null;
		void this.#select(spec.name);
		return null;
	};

	/**
	 * Make an edit as one step. Where the order matters, the diagram is drawn
	 * from the new text first: events or `first … then …` may say otherwise.
	 */
	#apply(plan: SequencePlan, ordered: boolean): Promise<string | null> {
		const { workspace, engine, scope } = this.#stage;
		return applySteps(workspace, plan.label, plan.steps, async (path, before, after) => {
			const refused = await workspace.syntaxRefusal(path, before, after);
			if (refused || !ordered) return refused;
			const files = workspace
				.sourceFiles()
				.map((f) => (f.path === path ? { ...f, text: after } : f));
			const graph = await engine.diagram('sequence', files, scope);
			const order = graph.edges.map((e) =>
				messageId({
					name: e.message?.name ?? null,
					payload: e.message?.payload ?? null,
					from: e.source,
					to: e.target
				})
			);
			return order.join('\n') === plan.order.join('\n')
				? null
				: 'Other statements set this order (events, or “first … then …”). Change it in the text.';
		});
	}

	/** Select a new, changed or moved message once the model has it. */
	async #select(name: string) {
		const { workspace, ui } = this.#stage;
		const written = sysmlName(name);
		await this.#stage.settle();
		const { subject, ctx } = this;
		const found = workspace.elements.find(
			(e) => e.name === written && ctx.owners.get(e.key)?.key === subject?.key
		);
		if (found) ui.select(found.key, 'diagram');
		this.#stage.focus(found?.label ?? null);
	}

	/** Plan on the diagram as it is once the text has been read, and make it; a toast says why not. */
	async #now(
		id: string,
		plan: (
			m: DrawnMessage,
			subject: ModelElement,
			messages: DrawnMessage[]
		) => SequencePlan | string,
		ordered: boolean
	): Promise<string | null> {
		await this.#stage.settle();
		const { subject, messages } = this;
		const message = find(messages, id);
		if (!subject || !message) return 'This message is no longer in the model.';
		const made = plan(message, subject, messages);
		return typeof made === 'string' ? made : this.#apply(made, ordered);
	}

	async move(arrow: MessageArrow, by: -1 | 1) {
		const id = messageId(drawn(arrow));
		const error = await this.#now(
			id,
			(m, subject, messages) => planMoveMessage(subject, messages, m, by, this.ctx),
			true
		);
		if (error) toasts.show(error);
		// It is elsewhere in the text now: the selection follows it.
		else await this.#select(arrow.name ?? '');
	}

	askDeleteMessage(arrow: MessageArrow) {
		const { subject, messages } = this;
		if (!subject) return;
		const message = find(messages, messageId(drawn(arrow)));
		if (!message) return;
		const plan = planRemoveMessage(subject, messages, message, this.ctx);
		if (typeof plan === 'string') return toasts.show(plan);
		this.closeAll();
		this.confirm = {
			title: 'Delete this message?',
			detail: `${plan.label}.`,
			statement: plan.statement,
			action: 'Delete',
			run: () =>
				this.#now(
					messageId(message),
					(m, subject, messages) => planRemoveMessage(subject, messages, m, this.ctx),
					false
				),
			...(arrow.name ? { focus: arrow.name } : {})
		};
	}

	askDeleteLifeline(l: LifelineBox) {
		const planned = (): SequencePlan | string => {
			const element = this.#stage.elementOf(
				this.#stage.layout?.lifelines.find((x) => x.node.id === l.node.id)?.node ?? l.node
			);
			if (!this.subject || !element) return 'This lifeline is no longer in the model.';
			return planRemoveLifeline(
				this.subject,
				this.messages,
				{ path: l.node.id, element },
				this.ctx
			);
		};
		const plan = planned();
		if (typeof plan === 'string') return toasts.show(plan);
		this.closeAll();
		this.confirm = {
			title: `Delete ${l.name}?`,
			detail: `${plan.label}.`,
			statement: plan.statement,
			action: 'Delete',
			run: async () => {
				await this.#stage.settle();
				const now = planned();
				return typeof now === 'string' ? now : this.#apply(now, false);
			},
			focus: l.name
		};
	}

	renameLifeline(l: LifelineBox) {
		const element = this.#stage.elementOf(l.node);
		if (!element || isLibraryFile(element.file)) return;
		this.closeAll();
		this.renaming = element;
	}

	#showInText(at: { element?: { file: string; start_byte: number } }): MenuItem[] {
		const element = this.#stage.elementOf(at);
		const { ui } = this.#stage;
		return element
			? [
					{
						label: 'Show in text',
						icon: FileCode,
						run: () => {
							ui.open({ kind: 'file', path: element.file });
							ui.select(element.key, 'diagram');
						}
					}
				]
			: [];
	}

	messageMenu(arrow: MessageArrow, at: XY) {
		const last = (this.#stage.layout?.messages.length ?? 0) - 1;
		const move = (by: -1 | 1) => () => void this.move(arrow, by);
		const items: MenuItem[] = this.subject
			? [
					{ label: 'Edit', icon: Pencil, shortcut: 'F2', run: () => this.editMessage(arrow) },
					{
						label: 'Add a message after it',
						icon: ArrowRight,
						run: () => this.addMessage({ after: messageId(drawn(arrow)) })
					},
					...(arrow.index > 0
						? [{ label: 'Move earlier', icon: ArrowUp, shortcut: 'Alt+↑', run: move(-1) }]
						: []),
					...(arrow.index < last
						? [{ label: 'Move later', icon: ArrowDown, shortcut: 'Alt+↓', run: move(1) }]
						: []),
					...this.#showInText(arrow.edge),
					{
						label: 'Delete…',
						icon: Trash2,
						shortcut: 'Del',
						danger: true,
						run: () => this.askDeleteMessage(arrow)
					}
				]
			: this.#showInText(arrow.edge);
		const title = arrow.name ?? `Message ${arrow.index + 1}`;
		this.#openMenu(title, items, at);
	}

	lifelineMenu(l: LifelineBox, at: XY) {
		const items: MenuItem[] = this.subject
			? [
					{
						label: 'Message from here',
						icon: ArrowRight,
						shortcut: 'C',
						run: () => this.addMessage({ from: l.node.id })
					},
					{ label: 'Rename', icon: Pencil, shortcut: 'F2', run: () => this.renameLifeline(l) },
					...this.#showInText(l.node),
					{
						label: 'Delete…',
						icon: Trash2,
						shortcut: 'Del',
						danger: true,
						run: () => this.askDeleteLifeline(l)
					}
				]
			: this.#showInText(l.node);
		this.#openMenu(l.name, items, at);
	}

	#openMenu(title: string, items: MenuItem[], at: XY) {
		this.closeAll();
		if (items.length) this.menu = { title, items, focus: title, ...at };
	}
}
