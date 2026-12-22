<script lang="ts">
	/** Change what a step of an action flow does (`StepFields.svelte`), with the SysML it writes. */
	import type { Plan } from './relationships.ts';
	import FormPanel from './FormPanel.svelte';
	import StepFields, { type StepHelp } from './StepFields.svelte';
	import type { StepKind, StepSpec } from './flowSteps.ts';

	let {
		name,
		kind,
		initial,
		help,
		plan,
		mode = 'popover',
		x = 0,
		y = 0,
		prepare,
		onapply,
		onclose
	}: {
		name: string;
		kind: StepKind;
		initial: StepSpec;
		help: StepHelp;
		plan: (spec: StepSpec) => Plan | string;
		mode?: 'popover' | 'sheet' | 'inline';
		x?: number;
		y?: number;
		/** Waits until the model is up to date with the text, before the plan is made. */
		prepare?: () => Promise<void>;
		onapply: (plan: Plan) => Promise<string | null>;
		onclose: () => void;
	} = $props();

	// The form starts from `initial` and is the person's from then on.
	// svelte-ignore state_referenced_locally
	let spec = $state({ ...initial });
	let error = $state<string | null>(null);
	let busy = $state(false);
	const result = $derived(plan(spec));

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		await prepare?.();
		// Made again now: the model may have moved on since the preview.
		const made = plan(spec);
		error = typeof made === 'string' ? made : await onapply(made);
		busy = false;
	}
</script>

<FormPanel label="What {name} does" {mode} {x} {y} {onclose}>
	<form onsubmit={submit}>
		<p class="ends"><strong>{name}</strong></p>
		<StepFields {kind} bind:spec {help} />
		<div class="preview">
			<span>Writes</span>
			<code aria-label="SysML that will be written"
				>{typeof result === 'string' ? '…' : result.statement}</code
			>
		</div>
		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<div class="actions">
			<button type="button" class="quiet" onclick={onclose}>Cancel</button>
			<button type="submit" class="primary" disabled={busy}>Save</button>
		</div>
	</form>
</FormPanel>
