<script lang="ts">
	/** The form open on a state or action diagram, if any (see `behavior.svelte.ts`). */
	import type { Behavior, Canvas } from './behavior.svelte.ts';
	import { planStateAction, signalChoices, stateActions, valuesAround } from './behaviorEdits.ts';
	import BranchForm from './BranchForm.svelte';
	import { planEditStep, stepHelp } from './flowSteps.ts';
	import StateActionsForm from './StateActionsForm.svelte';
	import { performerChoices } from './performerEdits.ts';
	import PerformerForm from './PerformerForm.svelte';
	import StepForm from './StepForm.svelte';
	import TransitionForm from './TransitionForm.svelte';

	let {
		behavior,
		canvas,
		mode
	}: { behavior: Behavior; canvas: Canvas; mode: 'sheet' | 'popover' } = $props();

	const form = $derived(behavior.form);
	const shared = $derived({
		mode,
		x: form?.x ?? 0,
		y: form?.y ?? 0,
		prepare: canvas.settle,
		onapply: behavior.submit,
		onclose: behavior.close
	});
</script>

{#if form?.kind === 'transition'}
	<TransitionForm
		from={form.from}
		to={form.to}
		initial={form.initial}
		signals={signalChoices(canvas.ctx)}
		values={form.values}
		plan={form.plan}
		submitLabel={form.submit}
		{...shared}
	/>
{:else if form?.kind === 'branch'}
	<BranchForm
		from={form.from}
		to={form.to}
		initial={form.initial}
		values={form.values}
		plan={form.plan}
		submitLabel={form.submit}
		{...shared}
	/>
{:else if form?.kind === 'state'}
	{const state = $derived(behavior.fresh(form.state))}
	<StateActionsForm
		stateName={state.label}
		current={stateActions(state, canvas.ctx)}
		values={valuesAround(state, canvas.ctx)}
		plan={(kind, action) => planStateAction(state, kind, action, canvas.ctx)}
		{...shared}
	/>
{:else if form?.kind === 'performer'}
	<PerformerForm
		name={form.step.label}
		initial={form.by}
		choices={performerChoices(
			canvas.nodes.map((n) => n.data.node),
			canvas.ctx
		)}
		plan={(to) => behavior.planPerformer(form.id, form.step, to)}
		{...shared}
	/>
{:else if form?.kind === 'step'}
	{const step = $derived(behavior.fresh(form.step))}
	<StepForm
		name={step.label}
		kind={form.does}
		initial={form.initial}
		help={stepHelp(canvas.ctx.owners.get(step.key) ?? step, canvas.ctx)}
		plan={(spec) => planEditStep(behavior.fresh(step), spec, canvas.ctx)}
		{...shared}
	/>
{/if}
