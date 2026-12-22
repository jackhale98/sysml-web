/**
 * The connection to the browser's database: one that couldn't be opened, or
 * that the browser or another tab closed, is opened again when next needed.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StoredProject } from './store.ts';

/** The little of a database the store uses, holding projects by id. */
class FakeDatabase {
	onclose: (() => void) | null = null;
	onversionchange: (() => void) | null = null;
	closed = false;
	constructor(private stored: Map<string, StoredProject>) {}

	close() {
		this.closed = true;
	}

	transaction() {
		if (this.closed) throw new DOMException('The connection is closing.', 'InvalidStateError');
		const request = <T>(result: T) => {
			const r = { result, onsuccess: null as (() => void) | null };
			queueMicrotask(() => r.onsuccess?.());
			return r;
		};
		const transaction = {
			error: null,
			oncomplete: null as (() => void) | null,
			abort() {},
			objectStore: () => ({
				get: (id: string) => request(this.stored.get(id)),
				getAll: () => request([...this.stored.values()]),
				put: (project: StoredProject) => {
					const done = request(this.stored.set(project.id, project));
					queueMicrotask(() => transaction.oncomplete?.());
					return done;
				}
			})
		};
		return transaction;
	}
}

const project: StoredProject = {
	id: 'p',
	info: { name: 'P' },
	files: [],
	origin: 'new',
	created: '',
	updated: ''
};

describe('the connection to browser storage', () => {
	let opened: FakeDatabase[];
	/** How many of the next openings fail. */
	let failing: number;

	beforeEach(() => {
		vi.resetModules();
		vi.stubGlobal('navigator', {});
		opened = [];
		failing = 0;
		const stored = new Map<string, StoredProject>();
		vi.stubGlobal('indexedDB', {
			open() {
				const fails = failing-- > 0;
				const request = {
					result: null as FakeDatabase | null,
					error: fails ? new DOMException('Not now.', 'UnknownError') : null,
					onsuccess: null as (() => void) | null,
					onerror: null as (() => void) | null
				};
				queueMicrotask(() => {
					if (fails) return request.onerror?.();
					opened.push((request.result = new FakeDatabase(stored)));
					request.onsuccess?.();
				});
				return request;
			}
		});
	});
	afterEach(() => vi.unstubAllGlobals());

	it('is made again after it could not be', async () => {
		failing = 1;
		const { listProjects } = await import('./store.ts');
		await expect(listProjects()).rejects.toThrow('Not now.');
		expect(await listProjects()).toEqual([]);
		expect(await listProjects()).toEqual([]);
		expect(opened).toHaveLength(1);
	});

	it('is made again after the browser drops it, so later edits are still saved', async () => {
		const { loadProject, saveProject } = await import('./store.ts');
		const first = await saveProject(project, null);
		// Told so.
		opened[0]!.closed = true;
		opened[0]!.onclose!();
		const second = await saveProject({ ...project, info: { name: 'P2' } }, first);
		expect(opened).toHaveLength(2);
		// Not told: found out by using it.
		opened[1]!.closed = true;
		await saveProject({ ...project, info: { name: 'P3' } }, second);
		expect(opened).toHaveLength(3);
		expect((await loadProject('p'))!.info.name).toBe('P3');
	});

	it('makes way for another tab that changes the database', async () => {
		const { listProjects } = await import('./store.ts');
		await listProjects();
		opened[0]!.onversionchange!();
		expect(opened[0]!.closed).toBe(true);
		await listProjects();
		expect(opened).toHaveLength(2);
	});

	it('still refuses to save over what another tab saved', async () => {
		const { saveProject, SAVED_ELSEWHERE } = await import('./store.ts');
		await saveProject(project, null);
		await expect(saveProject(project, 'an earlier time')).rejects.toThrow(SAVED_ELSEWHERE);
		expect(opened).toHaveLength(1);
	});
});
