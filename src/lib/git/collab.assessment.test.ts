/**
 * Assessment (§8 Git collaboration): two people on one branch, through the
 * app's own GitHub connection (`GitConnection`), against an in-memory
 * repository that behaves as GitHub does (a save is refused unless the branch
 * still points at the commit it was made on), and against the real GitHub
 * provider with a mocked API for the race between its check and its update.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '#lib/engine/client.ts';
import type { StoredProject } from '#lib/project/store.ts';
import { GitError } from './errors.ts';
import { GitHubProvider } from './github.ts';
import { questionsOf } from './sync.ts';
import type { CommitRequest, GitProvider, GitRecord, RepoRef, TreeEntry } from './types.ts';

const stored = new Map<string, StoredProject>();
vi.mock('#lib/project/store.ts', () => ({
	loadProject: async (id: string) => structuredClone(stored.get(id)),
	saveProject: async (project: StoredProject) =>
		void stored.set(project.id, structuredClone(project)),
	timestamp: () => '2026-10-23T00:00:00Z'
}));

const { ProjectSession } = await import('#lib/project/session.svelte.ts');
const { Workspace } = await import('#lib/project/workspace.svelte.ts');

const sha = (text: string) => `blob:${text}`;

/** A repository with one branch, as GitHub keeps it. */
class Repo {
	commits = new Map<string, Record<string, string>>();
	head = 'c1';
	private next = 2;
	constructor(files: Record<string, string>) {
		this.commits.set('c1', files);
	}
	provider(): GitProvider {
		// eslint-disable-next-line @typescript-eslint/no-this-alias -- the fake API reads the repository as it is now
		const repo = this;
		const fail = () => {
			throw new Error('not used');
		};
		return {
			id: 'github',
			label: 'GitHub',
			currentUser: fail,
			listRepos: fail,
			getRepo: fail,
			listBranches: fail,
			createBranch: fail,
			openPullRequest: fail,
			mergeBase: fail,
			listPullRequests: fail,
			listCommits: fail,
			listTags: fail,
			createTag: fail,
			deleteTag: fail,
			webUrl: () => '',
			async head() {
				return { commit: repo.head, tree: `tree-${repo.head}` };
			},
			async compare() {
				return { ahead: 1, behind: 0, status: 'ahead' as const };
			},
			async readTree(_: RepoRef, commit: string) {
				const files = repo.commits.get(commit)!;
				return {
					commit,
					tree: `tree-${commit}`,
					truncated: false,
					entries: Object.entries(files).map(([path, text]) => ({ path, sha: sha(text) }))
				};
			},
			async readFiles(_: RepoRef, entries: TreeEntry[]) {
				const all = [...repo.commits.values()].flatMap((f) => Object.values(f));
				return Object.fromEntries(
					entries.map((e) => [e.path, all.find((text) => sha(text) === e.sha)!])
				);
			},
			async commit(_: RepoRef, request: CommitRequest) {
				if (request.parent !== repo.head)
					throw new GitError('behind', 'Someone saved newer changes. Get the latest first.', 409);
				const files = { ...repo.commits.get(repo.head)! };
				const blobs: Record<string, string> = {};
				for (const change of request.changes) {
					if (change.text === null) delete files[change.path];
					else {
						files[change.path] = change.text;
						blobs[change.path] = sha(change.text);
					}
				}
				const commit = `c${repo.next++}`;
				repo.commits.set(commit, files);
				repo.head = commit;
				return { commit, tree: `tree-${commit}`, blobs };
			}
		};
	}
}

/** Someone with the branch open in their browser, at the repository's head. */
async function person(id: string, repo: Repo) {
	const files = repo.commits.get(repo.head)!;
	const git: GitRecord = {
		provider: 'github',
		owner: 'acme',
		repo: 'drone',
		branch: 'main',
		defaultBranch: 'main',
		base: repo.head,
		baseTree: `tree-${repo.head}`,
		files: Object.fromEntries(
			Object.entries(files).map(([path, text]) => [path, { sha: sha(text), text }])
		),
		syncedAt: ''
	};
	stored.set(id, {
		id,
		info: { name: 'Drone' },
		files: Object.entries(files).map(([path, text]) => ({ path, text })),
		origin: 'git',
		created: '',
		updated: '',
		git
	});
	const workspace = new Workspace();
	const session = new ProjectSession(workspace);
	workspace.preview((await session.load(id))!);
	session.git.provider = () => repo.provider();
	return { workspace, session, git: session.git };
}

/** Pulls here never add or remove files, so the workspace needs no engine. */
const engine = {} as Engine;

const A = 'package A {\n    part def Frame;\n\n    part def Arm;\n\n    part def Rotor;\n}\n';

beforeEach(() => stored.clear());

describe('two people saving to one branch', () => {
	it('refuses the second save, keeps its changes, then merges and saves both', async () => {
		const repo = new Repo({ 'A.sysml': A, 'B.sysml': 'package B {\n}\n' });
		const ann = await person('ann', repo);
		const bob = await person('bob', repo);

		ann.workspace.setText(
			'A.sysml',
			A.replace('part def Frame;', 'part def Frame { attribute mass; }')
		);
		await ann.git.save('Frame mass');

		bob.workspace.setText(
			'A.sysml',
			A.replace('part def Rotor;', 'part def Rotor { attribute rpm; }')
		);
		bob.workspace.setText('B.sysml', 'package B {\n    part def Battery;\n}\n');
		const refused = await bob.git.save('Rotor speed').catch((e: unknown) => e);
		expect(refused).toBeInstanceOf(GitError);
		expect((refused as GitError).kind).toBe('behind');
		// Nothing of Bob's was lost or sent; his base is where it was.
		expect(bob.git.record!.base).toBe('c1');
		expect(bob.git.changes.map((c) => c.path)).toEqual(['A.sysml', 'B.sysml']);
		expect(repo.commits.get(repo.head)!['A.sysml']).not.toContain('rpm');

		// Get latest: both changed A.sysml, but different elements of it, so nothing is asked.
		expect(await bob.git.pull(engine)).toBe('updated');
		expect(bob.git.pending).toBeNull();
		expect(bob.git.combined).toEqual(['A.sysml']);
		expect(bob.workspace.files['A.sysml']).toBe(
			A.replace('part def Frame;', 'part def Frame { attribute mass; }').replace(
				'part def Rotor;',
				'part def Rotor { attribute rpm; }'
			)
		);
		await bob.git.save('Rotor speed');
		const head = repo.commits.get(repo.head)!;
		expect(head['A.sysml']).toContain('attribute mass');
		expect(head['A.sysml']).toContain('attribute rpm');
		expect(head['B.sysml']).toContain('Battery');
	});

	it('asks when both changed the same element, about that one only', async () => {
		const repo = new Repo({ 'A.sysml': A });
		const ann = await person('ann', repo);
		const bob = await person('bob', repo);
		ann.workspace.setText(
			'A.sysml',
			A.replace('part def Arm;', 'part def Arm { attribute length; }')
		);
		await ann.git.save('Arm length');
		const bobs = A.replace('part def Arm;', 'part def Boom;').replace(
			'part def Rotor;',
			'part def Rotor { attribute rpm; }'
		);
		bob.workspace.setText('A.sysml', bobs);
		expect(await bob.git.pull(engine)).toBe('conflicts');
		const [conflict] = bob.git.pending!.conflicts;
		expect(conflict!.elements!.conflicts).toMatchObject([
			{ what: 'part def Arm', mine: 'part def Boom;', theirs: 'part def Arm { attribute length; }' }
		]);
		// Nothing changes until the person chooses.
		expect(bob.workspace.files['A.sysml']).toBe(bobs);
		const [question] = questionsOf(conflict!);
		await bob.git.resolve({ [question!]: 'theirs' }, engine);
		expect(bob.workspace.files['A.sysml']).toBe(
			bobs.replace('part def Boom;', 'part def Arm { attribute length; }')
		);
		expect(bob.git.combined).toEqual(['A.sysml']);
	});

	it('flags a file renamed here and changed there (seen as deleted here)', async () => {
		const repo = new Repo({ 'A.sysml': A });
		const ann = await person('ann', repo);
		const bob = await person('bob', repo);
		ann.workspace.setText(
			'A.sysml',
			A.replace('part def Arm;', 'part def Arm { attribute length; }')
		);
		await ann.git.save('Arm length');
		await bob.workspace.renameFile('A.sysml', 'structure/A.sysml');
		expect(await bob.git.pull(engine)).toBe('conflicts');
		expect(bob.git.pending!.conflicts).toMatchObject([{ path: 'A.sysml', mine: null }]);
	});

	// Fixed in this assessment: a pull waiting on conflicts applied the files as they were when it was planned, replacing edits made meanwhile (the sheet closed, the editor used) without a word.
	it('keeps edits made while a pull waits for its conflicts to be decided', async () => {
		const repo = new Repo({ 'A.sysml': A, 'B.sysml': 'package B {\n}\n' });
		const ann = await person('ann', repo);
		const bob = await person('bob', repo);
		ann.workspace.setText(
			'A.sysml',
			A.replace('part def Arm;', 'part def Arm { attribute length; }')
		);
		ann.workspace.setText('B.sysml', 'package B {\n    part def Battery;\n}\n');
		await ann.git.save('Arm length, battery');

		bob.workspace.setText('A.sysml', A.replace('part def Arm;', 'part def Boom;'));
		expect(await bob.git.pull(engine)).toBe('conflicts');
		// The sheet is closed without choosing; Bob carries on editing A.sysml.
		const later = A.replace('part def Arm;', 'part def Boom;').replace(
			'part def Rotor;',
			'part def Rotor { attribute rpm; }'
		);
		bob.workspace.setText('A.sysml', later);
		const refused = await bob.git.resolve({ 'A.sysml': 'mine' }, engine).catch((e: unknown) => e);
		// "Keep mine" keeps what is mine now, or the pull is refused as out of date.
		expect(bob.workspace.files['A.sysml']).toBe(later);
		if (refused) {
			expect((refused as GitError).message).toMatch(/Get latest again/);
			expect(bob.git.pending).toBeNull();
			expect(bob.git.record!.base).toBe('c1');
		}
	});

	// Fixed in this assessment: as above, for a file only they changed.
	it('keeps an edit made, while a pull waits, to a file only they had changed', async () => {
		const repo = new Repo({ 'A.sysml': A, 'B.sysml': 'package B {\n}\n' });
		const ann = await person('ann', repo);
		const bob = await person('bob', repo);
		ann.workspace.setText(
			'A.sysml',
			A.replace('part def Arm;', 'part def Arm { attribute length; }')
		);
		ann.workspace.setText('B.sysml', 'package B {\n    part def Battery;\n}\n');
		await ann.git.save('Arm length, battery');

		bob.workspace.setText('A.sysml', A.replace('part def Arm;', 'part def Boom;'));
		expect(await bob.git.pull(engine)).toBe('conflicts');
		bob.workspace.setText('B.sysml', 'package B {\n    part def Charger;\n}\n');
		await bob.git.resolve({ 'A.sysml': 'mine' }, engine).catch(() => undefined);
		expect(bob.workspace.files['B.sysml']).toContain('Charger');
		// Planned again, the pull brings theirs in around it.
		expect(await bob.git.pull(engine)).toBe('conflicts');
		expect(bob.git.pending!.conflicts.map((c) => c.path)).toEqual(['A.sysml']);
		expect(bob.git.pending!.combined['B.sysml']!.text).toBe(
			'package B {\n    part def Charger;\n    part def Battery;\n}\n'
		);
	});

	it('keeps an edit made, while a pull waits, to a file whose changes combine', async () => {
		const repo = new Repo({ 'A.sysml': A, 'B.sysml': A.replace('A', 'B') });
		const ann = await person('ann', repo);
		const bob = await person('bob', repo);
		const longer = (text: string) =>
			text.replace('part def Arm;', 'part def Arm { attribute length; }');
		ann.workspace.setText('A.sysml', longer(repo.commits.get('c1')!['A.sysml']!));
		ann.workspace.setText('B.sysml', longer(repo.commits.get('c1')!['B.sysml']!));
		await ann.git.save('Arm length');

		const mine = A.replace('A', 'B').replace(
			'part def Rotor;',
			'part def Rotor { attribute rpm; }'
		);
		bob.workspace.setText('A.sysml', A.replace('part def Arm;', 'part def Boom;'));
		bob.workspace.setText('B.sysml', mine);
		expect(await bob.git.pull(engine)).toBe('conflicts');
		const later = mine.replace('part def Frame;', 'part def Frame { attribute mass; }');
		bob.workspace.setText('B.sysml', later);
		await expect(bob.git.resolve({}, engine)).rejects.toThrow(/Get latest again/);
		expect(bob.workspace.files['B.sysml']).toBe(later);
	});
});

describe('a check while something else goes on', () => {
	it('leaves a save that starts meanwhile busy, so nothing else starts, and what it found out alone', async () => {
		const repo = new Repo({ 'A.sysml': A });
		const ann = await person('ann', repo);
		/** Answers `head` or `commit` when told to. */
		const waiting: Record<string, () => void> = {};
		const until = (what: string) => new Promise<void>((resolve) => (waiting[what] = resolve));
		const provider = repo.provider();
		ann.git.provider = () => ({
			...provider,
			head: async (...args) => {
				const head = await provider.head(...args);
				await until('head');
				return head;
			},
			commit: async (...args) => {
				await until('commit');
				return provider.commit(...args);
			}
		});
		Object.defineProperty(ann.git, 'account', { value: { user: { login: 'ann' } } });

		const check = ann.git.check();
		await vi.waitFor(() => expect(waiting.head).toBeDefined());
		ann.workspace.setText('A.sysml', A.replace('part def Arm;', 'part def Boom;'));
		const save = ann.git.save('Boom');
		await vi.waitFor(() => expect(waiting.commit).toBeDefined());
		waiting.head!();
		await check;
		expect(ann.git.busy).toBe('saving');
		await expect(ann.git.save('Again')).rejects.toThrow('One moment: still working.');
		waiting.commit!();
		await save;
		expect(ann.git.busy).toBeNull();

		// A check that ends after the save compared with the version before it.
		delete waiting.head;
		const late = ann.git.check();
		await vi.waitFor(() => expect(waiting.head).toBeDefined());
		const old = waiting.head!;
		ann.workspace.setText('A.sysml', A);
		delete waiting.commit;
		const second = ann.git.save('Arm again');
		await vi.waitFor(() => expect(waiting.commit).toBeDefined());
		waiting.commit!();
		await second;
		old();
		await late;
		expect(ann.git.remote).toMatchObject({ head: 'c3', behind: 0 });
		expect(ann.git.busy).toBeNull();
	});
});

describe('the GitHub provider when the branch moves during a save', () => {
	it('reports the refused branch update as "get the latest first", and the project keeps its base and changes', async () => {
		const repo = new Repo({ 'A.sysml': A });
		const bob = await person('bob', repo);
		// GitHub: the branch is at c1 when checked, but someone moves it before the update.
		const calls: string[] = [];
		const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
			const url = String(input).replace('https://api.github.com', '');
			const method = init?.method ?? 'GET';
			calls.push(`${method} ${url}`);
			const json = (status: number, body: unknown) =>
				new Response(JSON.stringify(body), {
					status,
					headers: { 'content-type': 'application/json' }
				});
			if (method === 'GET' && url.endsWith('/branches/main'))
				return json(200, {
					name: 'main',
					commit: { sha: 'c1', commit: { tree: { sha: 'tree-c1' } } }
				});
			if (url.endsWith('/git/blobs')) return json(201, { sha: 'b2' });
			if (url.endsWith('/git/trees')) return json(201, { sha: 't2' });
			if (url.endsWith('/git/commits')) return json(201, { sha: 'c2' });
			if (method === 'PATCH') return json(422, { message: 'Update is not a fast forward' });
			return json(404, { message: 'Not Found' });
		}) as typeof globalThis.fetch;
		const github = new GitHubProvider('tok', { fetch });
		bob.session.git.provider = () => github;
		bob.workspace.setText('A.sysml', A.replace('part def Arm;', 'part def Boom;'));

		const error = await bob.git.save('Boom').catch((e: unknown) => e);
		expect(error).toBeInstanceOf(GitError);
		expect((error as GitError).kind).toBe('behind');
		expect((error as GitError).message).toMatch(/Get the latest first/);
		expect(calls.at(-1)).toBe('PATCH /repos/acme/drone/git/refs/heads/main');
		expect(bob.git.record!.base).toBe('c1');
		expect(bob.git.changes.map((c) => c.path)).toEqual(['A.sysml']);
		expect(stored.get('bob')!.git!.base).toBe('c1');
	});
});
