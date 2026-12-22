<script lang="ts" module>
	/** What the fields can suggest where the step is: names of the model. */
	export interface StepHelp {
		/** Definitions that can be sent or waited for. */
		signals: string[];
		/** The values its conditions can test. */
		values: string[];
		ports: string[];
		parts: string[];
	}
</script>

<script lang="ts">
	/**
	 * What a step of an action flow does, as fields: what it sends, waits for
	 * or sets, and what an `if` or a loop tests. In the Add form, and in the
	 * step's own. Styled by the form around it.
	 */
	import type { StepKind, StepSpec } from './flowSteps.ts';

	let {
		kind,
		spec = $bindable(),
		help
	}: { kind: StepKind; spec: StepSpec; help: StepHelp } = $props();

	const uid = $props.id();
	const WAITS: { wait: StepSpec['wait']; label: string }[] = [
		{ wait: 'signal', label: 'Something arrives' },
		{ wait: 'change', label: 'Something becomes true' },
		{ wait: 'after', label: 'Time passes' }
	];
	/** Where it can go or come from, as SysML writes it; what is written now stays a choice. */
	const routes = $derived.by(() => {
		const found = help.ports.map((p) => `via ${p}`);
		if (kind === 'send') found.push(...help.parts.map((p) => `to ${p}`));
		return spec.route && !found.includes(spec.route) ? [spec.route, ...found] : found;
	});
</script>

{#snippet code(
	label: string,
	field: 'condition' | 'while' | 'until' | 'target' | 'value' | 'variable' | 'collection',
	placeholder: string,
	list?: string
)}
	<label class="field">
		<span>{label}</span>
		<input
			class="code"
			bind:value={spec[field]}
			{placeholder}
			{list}
			autocomplete="off"
			spellcheck="false"
		/>
	</label>
{/snippet}

{#if kind === 'accept'}
	<fieldset>
		<legend>Until…</legend>
		<div class="choices">
			{#each WAITS as w (w.wait)}
				<label class="choice">
					<input type="radio" name="{uid}-wait" value={w.wait} bind:group={spec.wait} />
					{w.label}
				</label>
			{/each}
		</div>
	</fieldset>
{/if}

{#if kind === 'send' || (kind === 'accept' && spec.wait === 'signal')}
	<label class="field">
		<span>What</span>
		<input
			bind:value={spec.signal}
			list="{uid}-signals"
			placeholder="e.g. PictureTaken"
			autocomplete="off"
			spellcheck="false"
		/>
		<datalist id="{uid}-signals">
			{#each help.signals as s (s)}<option value={s}></option>{/each}
		</datalist>
	</label>
	{#if routes.length}
		<label class="field">
			<span>{kind === 'send' ? 'Where to' : 'From where'}</span>
			<select bind:value={spec.route}>
				<option value="">Not said</option>
				{#each routes as r (r)}<option value={r}>{r}</option>{/each}
			</select>
		</label>
	{/if}
{:else if kind === 'accept' && spec.wait === 'after'}
	<label class="field">
		<span>Seconds</span>
		<input bind:value={spec.seconds} inputmode="decimal" autocomplete="off" />
	</label>
{:else if kind === 'accept' || kind === 'if'}
	{@render code('Condition', 'condition', 'e.g. temperature > 30')}
{:else if kind === 'assign'}
	<div class="row">
		{@render code('Set', 'target', 'e.g. count', `${uid}-values`)}
		{@render code('To', 'value', 'e.g. count + 1')}
	</div>
	<datalist id="{uid}-values">
		{#each help.values as v (v)}<option value={v}></option>{/each}
	</datalist>
{:else if kind === 'loop'}
	<fieldset>
		<legend>Repeat…</legend>
		<div class="choices">
			<label class="choice">
				<input type="radio" name="{uid}-repeat" value="condition" bind:group={spec.repeat} />
				On a condition
			</label>
			<label class="choice">
				<input type="radio" name="{uid}-repeat" value="for" bind:group={spec.repeat} />
				Once for each
			</label>
		</div>
	</fieldset>
	<div class="row">
		{#if spec.repeat === 'for'}
			{@render code('Each', 'variable', 'e.g. i')}
			{@render code('In', 'collection', 'e.g. 1..4')}
		{:else}
			{@render code('While', 'while', 'e.g. level < 0.9')}
			{@render code('Until', 'until', 'e.g. isReady')}
		{/if}
	</div>
{/if}
{#if help.values.length && (kind === 'if' || kind === 'assign' || (kind === 'accept' && spec.wait === 'change') || (kind === 'loop' && spec.repeat === 'condition'))}
	<p class="hint">Values you can use: {help.values.join(', ')}</p>
{/if}

<style>
	.row {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-2);
	}
</style>
