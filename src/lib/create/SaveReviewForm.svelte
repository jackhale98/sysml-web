<script lang="ts">
	/**
	 * Save a filtered table as a view: a usage of the same view def, over
	 * what the table showed, with the filters as the `where` of its
	 * `@TableRendering`, so the review is part of the model and opens
	 * filtered for everyone; so is the column it is sorted by. "Contains"
	 * filters can't be said that way, and are named as not saved.
	 */
	import { untrack } from 'svelte';
	import type { Workspace } from '#lib/project/workspace.svelte.ts';
	import type { CreateRequest, WorkbenchUi } from '#lib/workbench/ui.svelte.ts';
	import { openView, write } from './apply';
	import CreateDialog, { type Step } from './CreateDialog.svelte';
	import { planSavedReview, viewNames, viewNameOf } from './plans';

	let {
		open = $bindable(false),
		workspace,
		ui,
		request
	}: {
		open?: boolean;
		workspace: Workspace;
		ui: WorkbenchUi;
		request: Extract<CreateRequest, { kind: 'savedReview' }>;
	} = $props();

	let step = $state(0);
	// The form starts from what the table asked for; a new request makes a new form.
	let title = $state(untrack(() => request.title));
	let doc = $state(untrack(() => `${request.about}: ${request.kept.join(', ')}.`));
	const keeps = $derived(!!request.where || !!request.sortBy || request.kept.length > 0);
	const taken = $derived(viewNames(workspace).has(viewNameOf(title)));
	const plan = $derived(
		title.trim() && keeps
			? planSavedReview(workspace, {
					title,
					definition: request.definition,
					exposes: request.exposes,
					where: request.where,
					sortBy: request.sortBy,
					doc
				})
			: null
	);
	const steps: Step[] = [{ id: 'name', label: 'Name', question: 'Name the view' }];

	function check(): string | null {
		if (!keeps) return 'A view can’t keep a “contains” filter. Filter by a value or a number.';
		if (!title.trim()) return 'Give the view a name.';
		if (taken) return `There is already a view called “${title.trim()}”. Choose another name.`;
		return null;
	}

	async function finish(): Promise<string | null> {
		const problem = check();
		if (problem || !plan) return problem;
		const error = await write(workspace, plan.label, plan.write);
		if (error) return error;
		void openView(workspace, ui, plan.open!);
		open = false;
		return null;
	}
</script>

<CreateDialog
	bind:open
	title="Save as a view"
	{steps}
	bind:step
	preview={plan?.preview ?? ''}
	{check}
	finishLabel="Save view"
	onfinish={finish}
>
	<label class="field">
		<span class="name">Name</span>
		<!-- svelte-ignore a11y_autofocus -->
		<input bind:value={title} autocomplete="off" autofocus />
	</label>
	<label class="field">
		<span class="name">Description</span>
		<textarea bind:value={doc} rows="2"></textarea>
	</label>
	{#if request.kept.length}
		<div class="field">
			<span class="name">Keeps</span>
			<ul class="kept">
				{#each request.kept as words (words)}<li>{words}</li>{/each}
			</ul>
		</div>
	{/if}
	{#if request.left.length}
		<p class="note">
			Not saved: {request.left.join(', ')}
		</p>
	{/if}
</CreateDialog>

<style>
	.kept {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.kept li {
		padding: 2px 10px;
		border-radius: var(--radius-pill);
		background: var(--accent-weak);
		font-size: var(--text-sm);
	}
</style>
