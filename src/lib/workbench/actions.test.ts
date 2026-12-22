/**
 * Edits made while the model is still being read again: right after typing,
 * the places of the elements are those of the text before it.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { write } from '#lib/create/apply.ts';
import { sameLine } from '#lib/create/riskControls.ts';
import { openWorkspace } from '#lib/create/testing.ts';
import { modelContext } from '#lib/diagram/modelContext.ts';
import { planLinkRemoval } from '#lib/diagram/relationships.ts';
import type { ToolkitHost } from '#lib/engine/toolkit/host.ts';
import { loadHost } from '#lib/engine/toolkit/testing.ts';
import type { FmeaLineInfo } from '#lib/engine/types.ts';
import type { Workspace } from '#lib/project/workspace.svelte.ts';
import { applySteps } from './actions.ts';
import { recordResult } from './results.ts';

const FILE = 'm.sysml';
const TEXT = `package Model {
    part drone;
    requirement mass { attribute priority = 1; }
    requirement range { attribute priority = 2; }
    satisfy mass by drone;
    satisfy range by drone;
    verification weighing;
}
`;
const TYPED = '// typed just now\n';

let host: ToolkitHost;
beforeAll(async () => {
	host = await loadHost();
}, 60_000);

const open = () => openWorkspace(host, [{ path: FILE, text: TEXT }]);
const element = (w: Workspace, name: string) => w.elements.find((e) => e.name === name)!;
const unlink = (w: Workspace, name: string) =>
	planLinkRemoval('satisfy', element(w, name), 'drone', modelContext(w));

describe('an edit right after typing', () => {
	it('planned on the text before it is refused, and changes nothing', async () => {
		const w = await open();
		w.setText(FILE, TYPED + TEXT);
		const plan = unlink(w, 'mass');
		if (typeof plan === 'string') throw new Error(plan);
		expect(plan.statement).toBe('satisfy mass by drone;');
		expect(await applySteps(w, plan.label, plan.steps)).toMatch(/changed meanwhile/);
		expect(w.text(FILE)).toBe(TYPED + TEXT);
	});

	it('is right once the model is read again, twice in a row', async () => {
		const w = await open();
		w.setText(FILE, TYPED + TEXT);
		for (const name of ['mass', 'range']) {
			expect(await w.whenSettled()).toBe(true);
			const plan = unlink(w, name);
			if (typeof plan === 'string') throw new Error(plan);
			expect(await applySteps(w, plan.label, plan.steps)).toBeNull();
		}
		expect(w.text(FILE)).toBe(
			TYPED +
				TEXT.replace('    satisfy mass by drone;\n', '').replace(
					'    satisfy range by drone;\n',
					''
				)
		);
	});

	it('writes a form’s imports and a test result where they belong', async () => {
		const w = await open();
		const pkg = element(w, 'Model');
		w.setText(FILE, TYPED + TEXT);
		expect(await write(w, 'Add', { imports: [{ pkg, targets: ['SI::*'] }] })).toBeNull();
		expect(w.text(FILE)).toMatch(
			/^\/\/ typed just now\npackage Model \{\n\s+private import SI::\*;/
		);

		const weighing = element(w, 'weighing');
		w.setText(FILE, TYPED + w.text(FILE)!);
		const input = { verdict: 'pass', date: '2026-10-20', runBy: '', commit: '', evidence: '' };
		expect(await recordResult(w, weighing, input as never)).toBeNull();
		expect(w.text(FILE)).toMatch(/verification weighing \{\s+@VerificationResult/);
		expect(await w.whenSettled()).toBe(true);
		expect(w.analyses[FILE]!.model.syntax_errors).toEqual([]);
	});
});

describe('steps that would break the text', () => {
	it('are refused without being asked to check', async () => {
		const w = await open();
		const after = TEXT.replace('part drone;', 'part drone');
		const error = await applySteps(w, 'Break it', [
			{ kind: 'patch', path: FILE, before: TEXT, after }
		]);
		expect(error).toMatch(/would make the SysML invalid/);
		expect(w.text(FILE)).toBe(TEXT);
	});
});

describe('waiting for the model to be read', () => {
	it('starts at once rather than after the pause in typing', async () => {
		const w = await open();
		w.setText(FILE, TYPED + TEXT);
		expect(w['inFlight']).toBeNull();
		const settled = w.whenSettled();
		expect(w['inFlight']).not.toBeNull();
		expect(await settled).toBe(true);
	});

	it('ends when it can’t be read', async () => {
		const w = await open();
		w['engine'] = { analyzeProject: () => Promise.reject(new Error('stopped')) } as never;
		w.setText(FILE, TYPED + TEXT);
		expect(await w.whenSettled()).toBe(false);
	});
});

describe('an FMEA line after the text moved', () => {
	const line = (n: number, failureMode: string) =>
		({ file: FILE, line: n, failureMode }) as FmeaLineInfo;
	it('is the same one in order, and none when lines came or went', () => {
		const were = [line(3, 'leaks'), line(4, 'jams'), line(5, 'leaks')];
		const now = [line(5, 'leaks'), line(6, 'jams'), line(7, 'leaks')];
		expect(sameLine(were[2]!, were, now)?.line).toBe(7);
		expect(sameLine(were[2]!, were, now.slice(1))).toBeUndefined();
		expect(sameLine(were[1]!, were, now.slice(1))?.line).toBe(6);
	});
});
