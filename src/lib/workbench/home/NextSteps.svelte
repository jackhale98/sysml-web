<script lang="ts">
	import { Circle, CircleCheck, X } from '@lucide/svelte';
	import type { Engine } from '#lib/engine/client.ts';
	import type { ProjectSession } from '#lib/project/session.svelte.ts';
	import type { Workspace } from '#lib/project/workspace.svelte.ts';
	import { runGuideAction, type GuideAction } from '../guide.ts';
	import type { WorkbenchUi } from '../ui.svelte.ts';
	import {
		countModel,
		doneSteps,
		missingValue,
		readNextSteps,
		STEP_ORDER,
		writeNextSteps,
		type NextStepsState,
		type StepId
	} from './nextSteps.ts';

	/**
	 * A new project's first steps, each ticked by the model itself as it is
	 * done, with a button that opens the form or place for it. Put away with
	 * the close button (remembered for the project); not shown for the demo,
	 * or for projects opened from GitHub, a folder or a file.
	 */
	let {
		workspace,
		ui,
		engine,
		session
	}: { workspace: Workspace; ui: WorkbenchUi; engine: Engine; session: ProjectSession } = $props();

	const record = $derived(session.record);
	const projectId = $derived(record?.origin === 'new' ? record.id : null);

	let remembered = $state<NextStepsState>({});
	$effect(() => {
		const id = projectId;
		if (!id) return;
		remembered = readNextSteps(id);
		// A copy downloaded from the project menu ticks "Keep a copy".
		const reread = () => (remembered = readNextSteps(id));
		window.addEventListener('tessera:next-steps', reread);
		return () => window.removeEventListener('tessera:next-steps', reread);
	});

	/** What the model has now, once it is read and checked. */
	const counts = $derived(
		projectId && workspace.state.phase === 'ready' && workspace.checks
			? countModel(workspace)
			: null
	);
	// What the project started with: taken the first time the steps can be counted.
	$effect(() => {
		if (projectId && counts && !remembered.start && workspace.settled)
			remembered = writeNextSteps(projectId, { start: counts });
	});

	const done = $derived(
		counts && remembered.start
			? doneSteps(counts, remembered.start, {
					github: !!record?.git,
					downloaded: !!remembered.downloaded
				})
			: null
	);
	const doneCount = $derived(done ? STEP_ORDER.filter((s) => done[s]).length : 0);
	const shown = $derived(!!projectId && !!done && !remembered.dismissed);
	/** The first step not done yet: its button stands out. */
	const current = $derived(done ? STEP_ORDER.find((s) => !done[s]) : undefined);

	const requirementsFirst = $derived(record?.template === 'requirements');

	interface Step {
		id: StepId;
		title: string;
		actions: { label: string; action: GuideAction; primary?: boolean }[];
	}
	const steps = $derived.by((): Step[] => [
		requirementsFirst
			? {
					id: 'requirement',
					title: 'Bring in your requirements',
					actions: [
						{ label: 'Import from a spreadsheet', action: 'import-requirements', primary: true },
						{ label: 'Add one', action: 'add-requirement' }
					]
				}
			: {
					id: 'requirement',
					title: 'Write a requirement',
					actions: [
						{ label: 'Add', action: 'add-requirement', primary: true },
						{ label: 'Import', action: 'import-requirements' }
					]
				},
		{
			id: 'part',
			title: 'Add a part',
			actions: [{ label: 'Add', action: 'add-part', primary: true }]
		},
		{
			id: 'link',
			title: 'Link a part to a requirement',
			actions: [{ label: 'Show me', action: 'link', primary: true }]
		},
		{
			id: 'view',
			title: 'Make a view',
			actions: [{ label: 'New view', action: 'new-view', primary: true }]
		},
		{
			id: 'numbers',
			title: 'Add up a value or set a limit',
			actions: [
				{ label: 'Add up', action: 'rollup', primary: true },
				{ label: 'Set a limit', action: 'limit' }
			]
		},
		{
			id: 'keep',
			title: 'Keep a copy',
			actions: [
				{ label: 'Save to GitHub', action: 'save-github', primary: true },
				{ label: 'Download', action: 'download' }
			]
		}
	]);

	function dismiss() {
		if (projectId) remembered = writeNextSteps(projectId, { dismissed: true });
	}

	function run(action: GuideAction) {
		void runGuideAction(action, { ui, workspace, engine, session });
	}

	/** After a limit: the value it checks, when that has none yet (the check can't say). */
	const unset = $derived(done?.numbers ? missingValue(workspace.checks, workspace.elements) : null);

	/** The part's details, with the value's editor open. */
	function giveValue() {
		const part = unset?.part;
		if (!unset || !part) return;
		ui.select(part.key, 'explorer');
		ui.valueRequest = { element: part.key, name: unset.attribute };
		if (ui.phone) ui.showDetails('full');
		else ui.inspectorOpen = true;
	}
</script>

{#if shown && done}
	<section class="card next-steps" aria-labelledby="next-steps-heading">
		<header class="head">
			<div class="heading">
				<h3 id="next-steps-heading">Next steps</h3>
				<p class="sub">
					{doneCount === STEP_ORDER.length
						? 'All done'
						: `${doneCount} of ${STEP_ORDER.length} done`}
				</p>
			</div>
			<button
				type="button"
				class="close"
				aria-label="Hide next steps"
				title="Hide next steps"
				onclick={dismiss}
			>
				<X size={18} />
			</button>
		</header>
		<div
			class="meter"
			role="progressbar"
			aria-label="Next steps done"
			aria-valuemin={0}
			aria-valuemax={STEP_ORDER.length}
			aria-valuenow={doneCount}
		>
			<span style:width="{(doneCount / STEP_ORDER.length) * 100}%"></span>
		</div>
		<ol class="steps">
			{#each steps as step (step.id)}
				{const ticked = $derived(done[step.id])}
				<li class:ticked class:current={current === step.id} data-step={step.id}>
					<span class="mark" aria-hidden="true">
						{#if ticked}<CircleCheck size={20} />{:else}<Circle size={20} />{/if}
					</span>
					<span class="text">
						<strong>
							{step.title}<span class="visually-hidden">{ticked ? ', done' : ''}</span>
						</strong>
						{#if step.id === 'numbers' && ticked && unset}
							<span class="follow-up">
								Give {unset.part ? `${unset.part.label}’s` : 'the part’s'}
								{unset.attribute} a value{unset.unit
									? ` (a number and its unit, such as 5 [${unset.unit}])`
									: ''}, so the checks can say whether
								{unset.requirement || 'the requirement'} is met.
							</span>
						{/if}
					</span>
					{#if step.id === 'numbers' && ticked && unset?.part}
						<span class="actions">
							<button type="button" class="action primary" onclick={giveValue}>
								Give {unset.attribute} a value
							</button>
						</span>
					{/if}
					{#if !ticked}
						<span class="actions">
							{#each step.actions as a (a.action)}
								<button
									type="button"
									class="action"
									class:primary={a.primary && current === step.id}
									onclick={() => run(a.action)}
								>
									{a.label}
								</button>
							{/each}
						</span>
					{/if}
				</li>
			{/each}
		</ol>
	</section>
{/if}

<style>
	.card {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		min-width: 0;
		padding: var(--space-4);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		background: var(--surface);
	}
	@container (min-width: 40rem) {
		.card {
			padding: var(--space-5);
		}
	}
	.head {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}
	.heading {
		flex: 1;
		min-width: 0;
	}
	h3 {
		font-size: var(--text-lg);
		font-weight: 650;
		letter-spacing: -0.015em;
	}
	.sub {
		color: var(--text-2);
		font-size: var(--text-sm);
	}
	.close {
		display: grid;
		flex: none;
		place-items: center;
		width: 2.75rem;
		height: 2.75rem;
		margin: calc(-1 * var(--space-2)) calc(-1 * var(--space-2)) 0 0;
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-2);
		cursor: pointer;
	}
	.close:hover {
		background: var(--surface-hover);
		color: var(--text);
	}
	.meter {
		height: 0.375rem;
		overflow: hidden;
		border-radius: var(--radius-pill);
		background: var(--surface-2);
	}
	.meter span {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: var(--ok);
		transition: width 300ms var(--ease, ease);
	}
	/* Forced colours drop backgrounds: draw the bar in the text colour. */
	@media (forced-colors: active) {
		.meter {
			border: 1px solid CanvasText;
		}
		.meter span {
			forced-color-adjust: none;
			background: CanvasText;
		}
	}
	.steps {
		display: grid;
		gap: 0;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		/* Holds its screen-reader text, which would otherwise make the page taller. */
		position: relative;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
		padding: var(--space-2) 0;
		border-top: 1px solid var(--border);
	}
	li:first-child {
		border-top: 0;
	}
	.mark {
		display: grid;
		flex: none;
		place-items: center;
		color: var(--text-3);
	}
	.ticked .mark {
		color: var(--ok);
	}
	.current .mark {
		color: var(--accent);
	}
	.text {
		display: grid;
		flex: 1 1 11rem;
		gap: 1px;
		min-width: 0;
	}
	.text strong {
		font-size: var(--text-sm);
		font-weight: 600;
	}
	.ticked .text strong {
		color: var(--text-2);
		font-weight: 500;
	}
	.follow-up {
		color: var(--text);
		font-size: var(--text-xs);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-left: auto;
	}
	.action {
		min-height: 2.75rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font: inherit;
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
	}
	.action:hover {
		background: var(--surface-hover);
	}
	.action.primary {
		border-color: transparent;
		background: var(--accent);
		color: var(--accent-text);
	}
	.action.primary:hover {
		filter: brightness(1.05);
	}
</style>
