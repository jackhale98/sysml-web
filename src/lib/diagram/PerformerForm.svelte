<script lang="ts">
	/** Which part does a step of a flow, with the `allocate` it writes. */
	import type { ModelElement } from '#lib/project/elements.ts';
	import type { Plan } from './relationships.ts';
	import FormPanel from './FormPanel.svelte';

	let {
		name,
		initial,
		choices,
		plan,
		mode = 'popover',
		x = 0,
		y = 0,
		prepare,
		onapply,
		onclose
	}: {
		name: string;
		/** The key of the part that does it now. */
		initial: string | null;
		choices: { element: ModelElement; label: string }[];
		plan: (to: ModelElement | null) => Plan | string;
		mode?: 'popover' | 'sheet' | 'inline';
		x?: number;
		y?: number;
		/** Waits until the model is up to date with the text, before the plan is made. */
		prepare?: () => Promise<void>;
		onapply: (plan: Plan) => Promise<string | null>;
		onclose: () => void;
	} = $props();

	// svelte-ignore state_referenced_locally
	let key = $state(initial ?? '');
	let error = $state<string | null>(null);
	let busy = $state(false);
	const chosen = $derived(choices.find((c) => c.element.key === key)?.element ?? null);
	const changed = $derived(key !== (initial ?? ''));
	const result = $derived(changed ? plan(chosen) : null);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		if (!changed) return onclose();
		// By what it is, as the edit before this one may have moved it.
		const id = chosen?.id;
		busy = true;
		await prepare?.();
		const to = chosen ?? choices.find((c) => c.element.id === id)?.element ?? null;
		const made = plan(to);
		error = typeof made === 'string' ? made : await onapply(made);
		busy = false;
	}
</script>

<FormPanel label="Who does {name}" {mode} {x} {y} {onclose}>
	<form onsubmit={submit}>
		<label class="field">
			<span>Who does {name}</span>
			<select bind:value={key}>
				<option value="">Nobody yet</option>
				{#each choices as c (c.element.key)}<option value={c.element.key}>{c.label}</option>{/each}
			</select>
		</label>
		{#if changed}
			<div class="preview">
				<span>{chosen ? 'Writes' : 'Takes out'}</span>
				<code aria-label="SysML that will be {chosen ? 'written' : 'taken out'}">
					{typeof result === 'string' ? '…' : result?.statement}
				</code>
			</div>
		{/if}
		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<div class="actions">
			<button type="button" class="quiet" onclick={onclose}>Cancel</button>
			<button type="submit" class="primary" disabled={busy}>Save</button>
		</div>
	</form>
</FormPanel>
