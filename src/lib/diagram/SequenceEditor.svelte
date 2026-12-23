<script lang="ts">
	/** What is open on a sequence diagram: a form, a menu or a question (`sequenceEditing.svelte.ts`). */
	import { createElement } from '#lib/create/element.ts';
	import ReuseForm from '#lib/create/ReuseForm.svelte';
	import type { ModelElement } from '#lib/project/elements.ts';
	import type { Workspace } from '#lib/project/workspace.svelte.ts';
	import { renameElement } from '#lib/workbench/actions.ts';
	import AddForm from '#lib/workbench/AddForm.svelte';
	import AddTabs from '#lib/workbench/AddTabs.svelte';
	import type { WorkbenchUi } from '#lib/workbench/ui.svelte.ts';
	import ConfirmBox from './ConfirmBox.svelte';
	import FormPanel from './FormPanel.svelte';
	import MessageForm from './MessageForm.svelte';
	import NodeMenu from './NodeMenu.svelte';
	import RenameForm from './RenameForm.svelte';
	import type { SequenceEditing, SequenceStage } from './sequenceEditing.svelte.ts';
	import { messageId, newPayload } from './sequenceEdits.ts';

	let {
		editing,
		stage,
		narrow,
		right
	}: {
		editing: SequenceEditing;
		stage: SequenceStage;
		/** A phone: forms are bottom sheets. */
		narrow: boolean;
		/** Where the forms of the toolbar open: below it, on the right. */
		right: { x: number; y: number };
	} = $props();

	const workspace: Workspace = $derived(stage.workspace);
	const ui: WorkbenchUi = $derived(stage.ui);
	const mode = $derived(narrow ? 'sheet' : 'popover');
	const previous = $derived(
		editing.messages.map((m, i) => ({ id: messageId(m), label: m.name ?? `message ${i + 1}` }))
	);

	async function added(created: Promise<ModelElement | null>) {
		editing.adding = false;
		const element = await created;
		if (element) ui.select(element.key, 'diagram');
	}
</script>

{#if editing.form}
	{const form = $derived(editing.form)}
	{#key form}
		<MessageForm
			title={form.title}
			initial={form.initial}
			lifelines={editing.lifelines}
			payloads={editing.payloads}
			previous={form.message === null ? previous : undefined}
			isNew={(payload) => newPayload(payload, editing.ctx)}
			plan={editing.plan}
			submitLabel={form.submit}
			{mode}
			x={form.x}
			y={form.y}
			prepare={stage.settle}
			onapply={editing.submit}
			onclose={() => {
				const back = form.initial.name || null;
				editing.form = null;
				stage.focus(back);
			}}
		/>
	{/key}
{/if}

{#if editing.adding && editing.subject}
	{const owner = $derived(editing.subject)}
	<FormPanel
		label="Add a lifeline"
		{mode}
		{...right}
		onclose={() => {
			editing.adding = false;
			stage.focus(null);
		}}
	>
		<div class="adding">
			<p class="title">Who or what takes part?</p>
			<AddTabs>
				{#snippet fresh()}
					<AddForm
						{workspace}
						{owner}
						kinds={['part']}
						onadd={async (element) => {
							const made = await createElement(workspace, owner, element);
							if (made.error === null) void added(made.created);
							return made.error;
						}}
						oncancel={() => (editing.adding = false)}
					/>
				{/snippet}
				{#snippet existing()}
					<ReuseForm
						{workspace}
						{owner}
						kind="part"
						onadded={(created) => void added(created)}
						oncancel={() => (editing.adding = false)}
					/>
				{/snippet}
			</AddTabs>
		</div>
	</FormPanel>
{/if}

{#if editing.renaming}
	{const element = $derived(editing.renaming)}
	<FormPanel
		label="Rename {element.label}"
		{mode}
		{...right}
		onclose={() => {
			const { label } = element;
			editing.renaming = null;
			stage.focus(label);
		}}
	>
		<div class="renaming">
			<RenameForm
				name={element.label}
				rename={(to) => renameElement(workspace, workspace.current(element) ?? element, to)}
				ondone={() => (editing.renaming = null)}
			/>
		</div>
	</FormPanel>
{/if}

{#if editing.menu}
	{const menu = $derived(editing.menu)}
	<NodeMenu
		title={menu.title}
		items={menu.items}
		x={menu.x}
		y={menu.y}
		sheet={narrow}
		onclose={(restore) => {
			// Read first: with the menu closed there is nothing to read.
			const { focus } = menu;
			editing.menu = null;
			if (restore) stage.focus(focus);
		}}
	/>
{/if}

{#if editing.confirm}
	{const ask = $derived(editing.confirm)}
	<ConfirmBox
		{ask}
		oncancel={() => {
			const back = ask.focus ?? null;
			editing.confirm = null;
			stage.focus(back);
		}}
		ondone={() => {
			editing.confirm = null;
			stage.focus(null);
		}}
	/>
{/if}

<style>
	.title {
		margin: 0 0 var(--space-3);
		font-weight: 620;
	}
	/* The panel is the card, not the form in it. */
	.adding :global(form.add-form),
	.renaming :global(form) {
		width: 100%;
		margin: 0;
		padding: 0;
		border: 0;
		box-shadow: none;
	}
</style>
