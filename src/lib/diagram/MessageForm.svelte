<script lang="ts">
	/** A message of a sequence diagram: who sends it to whom, what it carries, and when. */
	import { ArrowRight } from '@lucide/svelte';
	import FormPanel from './FormPanel.svelte';
	import type { MessageSpec, SequencePlan } from './sequenceEdits.ts';

	let {
		title,
		initial,
		lifelines,
		payloads,
		previous,
		isNew,
		plan,
		submitLabel,
		mode = 'popover',
		x = 0,
		y = 0,
		prepare,
		onapply,
		onclose
	}: {
		title: string;
		initial: MessageSpec & { after: string };
		/** The lifelines drawn: their path, and name as shown. */
		lifelines: { path: string; name: string }[];
		/** Names of the definitions a message can carry. */
		payloads: string[];
		/** For a new message: the ones it can come after. */
		previous?: { id: string; label: string }[] | undefined;
		/** The name of what it would carry, when that is not in the model yet. */
		isNew: (payload: string) => string | null;
		/** `after`: the message it follows, '' for none. */
		plan: (spec: MessageSpec, after: string) => SequencePlan | string;
		submitLabel: string;
		mode?: 'popover' | 'sheet';
		x?: number;
		y?: number;
		/** Waits until the model is up to date with the text, before the plan is made. */
		prepare: () => Promise<void>;
		onapply: (plan: SequencePlan, spec: MessageSpec) => Promise<string | null>;
		onclose: () => void;
	} = $props();

	const uid = $props.id();
	// The form starts from `initial` and is the person's from then on.
	// svelte-ignore state_referenced_locally
	const spec = $state<MessageSpec & { after: string }>({ ...initial });
	let error = $state<string | null>(null);
	let busy = $state(false);
	const planned = $derived(plan(spec, spec.after));
	const declared = $derived(spec.payload.trim() ? isNew(spec.payload) : null);

	async function submit(event: SubmitEvent) {
		event.preventDefault();
		busy = true;
		await prepare();
		// Made again now: the model may have moved on since the preview.
		const made = plan(spec, spec.after);
		error = typeof made === 'string' ? made : await onapply(made, $state.snapshot(spec));
		busy = false;
	}
</script>

<FormPanel label={title} {mode} {x} {y} {onclose}>
	<form onsubmit={submit}>
		<div class="between">
			<label class="field">
				<span>From</span>
				<select bind:value={spec.from}>
					{#each lifelines as l (l.path)}<option value={l.path}>{l.name}</option>{/each}
				</select>
			</label>
			<ArrowRight size={14} aria-hidden="true" />
			<label class="field">
				<span>To</span>
				<select bind:value={spec.to}>
					{#each lifelines as l (l.path)}<option value={l.path}>{l.name}</option>{/each}
				</select>
			</label>
		</div>
		<label class="field">
			<span>Name</span>
			<input
				bind:value={spec.name}
				placeholder="e.g. requestRoute"
				autocomplete="off"
				spellcheck="false"
			/>
		</label>
		<label class="field">
			<span>Carries <small>(optional)</small></span>
			<input
				bind:value={spec.payload}
				list="{uid}-payloads"
				placeholder="e.g. FlightPlan"
				autocomplete="off"
				spellcheck="false"
			/>
			<datalist id="{uid}-payloads">
				{#each payloads as p (p)}<option value={p}></option>{/each}
			</datalist>
		</label>
		{#if declared}
			<p class="note">{declared} is new: it will be added as an item definition.</p>
		{/if}
		{#if previous?.length}
			<label class="field">
				<span>When</span>
				<select bind:value={spec.after}>
					<option value="">First</option>
					{#each previous as p (p.id)}<option value={p.id}>After {p.label}</option>{/each}
				</select>
			</label>
		{/if}

		<div class="preview">
			<span>Writes</span>
			<code aria-label="SysML that will be written">
				{typeof planned === 'string' ? '…' : planned.statement}
			</code>
		</div>
		{#if error}<p class="error" role="alert">{error}</p>{/if}
		<div class="actions">
			<button type="button" class="quiet" onclick={onclose}>Cancel</button>
			<button type="submit" class="primary" disabled={busy}>{submitLabel}</button>
		</div>
	</form>
</FormPanel>

<style>
	small {
		color: var(--text-3);
		font-weight: 400;
	}
	.between {
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: end;
		gap: 6px;
		color: var(--text-2);
	}
	.between > :global(svg) {
		margin-bottom: 0.7rem;
	}
</style>
