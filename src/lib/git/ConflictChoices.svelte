<script lang="ts">
	/**
	 * What changed on both sides, one choice each: for an element of the model
	 * its two versions side by side, with what each changed marked; for a file
	 * that can't be combined, which one to keep. Used by "Get latest" (theirs:
	 * GitHub's) and "Save to folder" (theirs: the folder's).
	 */
	import DiffView from './DiffView.svelte';
	import type { ElementConflict, Side } from './elementMerge.ts';
	import { questionOf, questionsOf, settled, type Choices, type Conflict } from './sync.ts';
	import { versionLines } from './versions.ts';

	let {
		conflicts,
		choices = $bindable(),
		where,
		level = 3
	}: {
		conflicts: Conflict[];
		choices: Choices;
		/** The other side, in words. */
		where: {
			/** "Take GitHub's" */
			take: string;
			/** "Take all of GitHub's" */
			takeAll: string;
			/** "deleted on GitHub" */
			deleted: string;
			/** "GitHub's", heading the other side of the differences */
			theirs: string;
			/** "only on GitHub" */
			only: string;
		};
		/** Of the heading over each file. */
		level?: 3 | 4;
	} = $props();

	const uid = $props.id();
	const questions = $derived(conflicts.flatMap(questionsOf));
	const parts = (path: string) => {
		const i = path.lastIndexOf('/');
		return { dir: i < 0 ? '' : path.slice(0, i + 1), name: path.slice(i + 1) };
	};
	const all = (side: Side) => (choices = Object.fromEntries(questions.map((q) => [q, side])));
	const others = (n: number) => `${n} other ${n === 1 ? 'change combines' : 'changes combine'}`;
</script>

{#snippet version(question: string, element: ElementConflict, side: 'mine' | 'theirs')}
	{const id = $derived(`${uid}-${question}-${side}`)}
	<label class="choice version">
		<span class="pick">
			<input
				type="radio"
				name="{uid}-{question}"
				value={side}
				bind:group={choices[question]}
				aria-labelledby="{id}-title"
				aria-describedby="{id}-text"
			/>
			<strong id="{id}-title">{side === 'mine' ? 'Keep mine' : where.take}</strong>
		</span>
		{#if element[side] === null}
			<span class="gone" id="{id}-text">{side === 'mine' ? 'deleted here' : where.deleted}</span>
		{:else}
			<code id="{id}-text">
				{#each versionLines(element.base, element[side]) as line, i (i)}
					{#if typeof line === 'number'}
						<span class="line fold">⋯ {line} unchanged {line === 1 ? 'line' : 'lines'}</span>
					{:else}
						<!-- prettier-ignore -->
						<span class="line">{#each line as part, j (j)}{#if part.op === 'add'}<ins>{part.text}</ins>{:else if part.op === 'del'}<del>{part.text}</del>{:else}{part.text}{/if}{/each}</span>
					{/if}
				{/each}
			</code>
		{/if}
	</label>
{/snippet}

<div class="conflict-list">
	{#if questions.length > 2}
		<div class="all">
			<button type="button" onclick={() => all('mine')}>Keep all of mine</button>
			<button type="button" onclick={() => all('theirs')}>{where.takeAll}</button>
		</div>
	{/if}
	{#each conflicts as conflict (conflict.path)}
		{const p = $derived(parts(conflict.path))}
		{const elements = $derived(conflict.elements)}
		{const rest = $derived(elements ? elements.combined.mine + elements.combined.theirs : 0)}
		{#if elements}
			<section class="file" aria-labelledby="{uid}-{conflict.path}">
				<svelte:element this={`h${level}`} class="path" id="{uid}-{conflict.path}">
					<span><span class="dir">{p.dir}</span>{p.name}</span>
					{#if rest}<small>{others(rest)}</small>{/if}
				</svelte:element>
				{#each elements.conflicts as element (element.id)}
					{const question = $derived(questionOf(conflict.path, element.id))}
					<fieldset>
						<legend>
							<strong>{element.what}</strong>
							{#if element.where.length}
								<span class="in">in {element.where.join(' › ')}</span>
							{/if}
						</legend>
						<div class="choices versions">
							{@render version(question, element, 'mine')}
							{@render version(question, element, 'theirs')}
						</div>
						{#if element.write.both !== undefined}
							<label class="choice">
								<input
									type="radio"
									name="{uid}-{question}"
									value="both"
									bind:group={choices[question]}
								/>
								<span><strong>Keep both</strong><small>mine first</small></span>
							</label>
						{/if}
					</fieldset>
				{/each}
				<details>
					<summary>Show what changes in my file</summary>
					<DiffView
						before={conflict.mine}
						after={settled(conflict, choices)}
						oldLabel="Yours now"
						newLabel="Combined"
					/>
				</details>
			</section>
		{:else}
			<fieldset class="file">
				<legend><span class="dir">{p.dir}</span><strong>{p.name}</strong></legend>
				<div class="choices">
					{#each ['mine', 'theirs'] as const as side (side)}
						<label class="choice">
							<input
								type="radio"
								name="{uid}-{conflict.path}"
								value={side}
								bind:group={choices[conflict.path]}
							/>
							<span>
								<strong>{side === 'mine' ? 'Keep mine' : where.take}</strong><small>
									{#if conflict[side] === null}
										{side === 'mine' ? 'deleted here' : where.deleted}
									{:else}
										{side === 'mine' ? 'your version' : 'the newer version there'}
									{/if}
								</small>
							</span>
						</label>
					{/each}
				</div>
				<details>
					<summary>Show the differences</summary>
					<DiffView
						before={conflict.theirs}
						after={conflict.mine}
						oldLabel={where.theirs}
						newLabel="Yours"
					/>
					<p class="legend">
						<span class="del-key">−</span>
						{where.only} ·
						<span class="add-key">+</span> only yours
					</p>
				</details>
			</fieldset>
		{/if}
	{/each}
</div>

<style>
	.conflict-list,
	.file {
		display: grid;
		gap: var(--space-3);
	}
	.file {
		padding: var(--space-3);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: var(--surface);
	}
	fieldset {
		display: grid;
		gap: var(--space-2);
		min-width: 0;
		margin: 0;
	}
	fieldset:not(.file) {
		padding: 0;
		border: 0;
	}
	.path {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 var(--space-3);
		margin: 0;
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	legend {
		float: left;
		width: 100%;
		margin-bottom: var(--space-1);
		padding: 0;
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
	.dir,
	.in,
	small {
		color: var(--text-3);
		font-weight: 400;
	}
	small {
		font-size: var(--text-xs);
	}
	.choices {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 8.5rem), 1fr));
		gap: var(--space-2);
	}
	.versions {
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 15rem), 1fr));
	}
	.choice {
		display: flex;
		align-items: flex-start;
		gap: var(--space-2);
		min-width: 0;
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		font-size: var(--text-sm);
		cursor: pointer;
	}
	.choice:hover {
		border-color: var(--text-3);
	}
	.choice:has(input:checked) {
		border-color: var(--accent);
		background: var(--accent-weak);
	}
	.choice input {
		flex: none;
		width: auto;
		height: auto;
		margin: 3px 0 0;
		accent-color: var(--accent);
	}
	.choice > span:not(.pick, .gone) {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 var(--space-2);
	}
	.version {
		flex-direction: column;
	}
	.pick {
		display: flex;
		gap: var(--space-2);
	}
	.gone {
		color: var(--text-2);
		font-style: italic;
	}
	code {
		display: block;
		width: 100%;
		font-family: var(--font-mono);
		font-size: 12px;
		line-height: 1.55;
	}
	.line {
		display: block;
		min-height: 1.55em;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
		tab-size: 4;
	}
	.fold {
		color: var(--text-3);
		font-family: var(--font-ui);
		font-size: var(--text-xs);
	}
	ins,
	del {
		margin: 0 1px;
		border-radius: 3px;
	}
	ins {
		background: color-mix(in oklab, var(--ok) 22%, transparent);
		text-decoration: none;
	}
	del {
		background: color-mix(in oklab, var(--danger) 14%, transparent);
		text-decoration-color: var(--danger);
	}
	.all {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.all button {
		min-height: 2.25rem;
		padding: 0 var(--space-3);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface);
		color: var(--text);
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
	}
	summary {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-height: 2rem;
		padding: 0;
		border-radius: var(--radius-lg);
		color: var(--accent);
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
		list-style: none;
	}
	summary::-webkit-details-marker {
		display: none;
	}
	summary + :global(.diff) {
		margin-top: var(--space-2);
	}
	.legend {
		margin-top: 4px;
		color: var(--text-3);
		font-size: var(--text-xs);
	}
	.add-key {
		color: var(--ok);
		font-weight: 700;
	}
	.del-key {
		color: var(--danger);
		font-weight: 700;
	}
</style>
