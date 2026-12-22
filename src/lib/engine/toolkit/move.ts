/**
 * Moving an element to another package, definition or file. Its text, with
 * the comments right above it, goes to the end of the new owner's body, and
 * what names it is changed so that every name still means what it meant:
 * qualified names are rewritten, and a plain name gets a `private import` in
 * the package that uses it. The same for the names the moved text uses. The
 * result is then read again and compared with the model before; a move that
 * would leave a name meaning nothing, or something else, is refused.
 */
import { imports, withImports } from '#lib/create/sysml.ts';
import { isReservedWord, unescapeName } from '#lib/project/names.ts';
import type { SourceFile } from '../protocol';
import type { DefinitionTarget, MoveRequest } from '../types';
import type { TkElement, TkFinding, TkSession, TkSite } from './api';
import {
	applyTextChanges,
	formatName,
	insertIntoBody,
	lineIndent,
	readHeader,
	removal,
	tokenize,
	type TextChange,
	type Token
} from './header';
import { TextIndex } from './offsets';

export interface MoveEnvironment {
	files: SourceFile[];
	/** The session over `files`. */
	session: TkSession;
	/** A session over the files with other texts; `planMove` frees it. */
	open(files: SourceFile[]): TkSession;
	/** Where the name at an offset is declared. */
	definition(files: SourceFile[], path: string, offset: number): DefinitionTarget | null;
	/** What each redefining feature redefines, by qualified name (may end `session`). */
	redefinitions(files: SourceFile[]): Map<string, string>;
}

/** A move that can't be made, in words for the person. */
class Refusal extends Error {}

/** The files the move changes, as they are after it, and where the element then is. */
export type MovePlan = { files: SourceFile[]; file: string; path: string[] } | { refused: string };

export function planMove(env: MoveEnvironment, request: MoveRequest): MovePlan {
	try {
		return 'past' in request ? planSwap(env, request) : new Move(env, request).run();
	} catch (error) {
		if (error instanceof Refusal) return { refused: error.message };
		throw error;
	}
}

interface Placed {
	id: string;
	/** Names from the root down, unquoted; an unnamed element's place stands for its name. */
	path: string[];
	/** As written, or null. */
	name: string | null;
	short: string | null;
	metaclass: string;
	file: string;
	from: number;
	to: number;
}

/** A place in a file that names the moved element. */
interface Site {
	file: string;
	from: number;
	to: number;
	owner: string | null;
}

/** The moved text, and how it is cut out of its file. */
interface Block {
	from: number;
	to: number;
	indent: string;
	cut: TextChange;
	/** Whether a blank line comes before it. */
	spaced: boolean;
}

interface Need {
	file: string;
	/** The package that needs the import. */
	pkg: string[];
	target: string;
}

/** A name in the moved text that starts a reference: what the whole of it (`Kit::Motor`) means. */
interface Head {
	/** Which of the text's references it is: the same one before and after the move. */
	index: number;
	/** Its first name, as written. */
	text: string;
	at: number;
	means: string;
}

interface Moved {
	files: SourceFile[];
	texts: Map<string, string>;
	session: TkSession;
	tree: Tree;
	target: Placed;
	/** Explicit imports of the moved element added, less those removed. */
	imported: number;
}

const isPackage = (e: Placed) => /^(?:Library)?Package$/.test(e.metaclass);
const isDefinition = (e: Placed) => /Definition$/.test(e.metaclass);
const isRequirement = (e: Placed) => /^(?:Requirement|Concern)Usage$/.test(e.metaclass);
const label = (path: readonly string[]) => path.at(-1) ?? 'the project';
const spelled = (path: readonly string[]) => path.map(formatName).join('::');
const contains = (e: Placed, file: string, at: number) =>
	e.file === file && at >= e.from && at < e.to;

class Move {
	private readonly texts: Map<string, string>;
	private readonly tree: Tree;
	private readonly target: Placed;
	/** The new owner; null for the top level of a file. */
	private readonly owner: Placed | null;
	private readonly oldOwner: Placed | null;
	private readonly newPath: string[];
	private readonly newFile: string;

	constructor(
		private readonly env: MoveEnvironment,
		request: Extract<MoveRequest, { file: string }>
	) {
		this.texts = new Map(env.files.map((f) => [f.path, f.text]));
		this.tree = new Tree(env.session, this.texts);
		const chain = this.tree.chainOf(request.id);
		const owner = request.owner ? this.tree.chainOf(request.owner).at(-1) : null;
		if (!chain.length || owner === undefined)
			throw new Refusal('The model changed meanwhile. Try again.');
		this.target = chain.at(-1)!;
		this.oldOwner = chain.at(-2) ?? null;
		this.owner = owner;
		this.newFile = owner?.file ?? request.file;
		this.newPath = [...(owner?.path ?? []), label(this.target.path)];
	}

	run(): MovePlan {
		this.checkPlace();
		const block = blockOf(this.texts.get(this.target.file)!, this.target);
		const plan = this.repoint();
		const heads = this.heads(this.env.files, this.tree, this.target).filter(
			(h) => h.means && !this.isInside(h.means)
		);
		const moved = this.compose(block, plan, heads);
		try {
			this.verify(moved);
		} finally {
			moved.session.free();
		}
		this.verifyRedefinitions(moved);
		return {
			files: moved.files.filter((f) => this.texts.get(f.path) !== f.text),
			file: this.newFile,
			path: this.newPath
		};
	}

	private checkPlace() {
		const { target, owner, oldOwner } = this;
		const name = label(target.path);
		if (!target.name) throw new Refusal('Give it a name first, then move it.');
		if (owner ? owner.id === oldOwner?.id : !oldOwner && target.file === this.newFile)
			throw new Refusal(`${name} is there already.`);
		if (owner && contains(target, owner.file, owner.from))
			throw new Refusal(`${name} can’t go inside itself.`);
		if (!owner && !isPackage(target))
			throw new Refusal('Only a package can stand in a file by itself. Choose a package.');
		const beside = owner ? this.tree.children(owner) : this.tree.roots();
		if (oldOwner && inOrder(this.texts.get(target.file)!, oldOwner, [target]))
			throw new Refusal(orderMatters(oldOwner));
		if (beside.some((m) => m.name === target.name && m.id !== target.id))
			throw new Refusal(
				`${owner ? label(owner.path) : 'The project'} already has a ${name}. Rename one of them first.`
			);
	}

	/** Whether a meaning (`Tree.meaning`) is the element or something in it. */
	private isInside(means: string): boolean {
		const own = this.target.path.join('\n');
		return means === own || means.startsWith(`${own}\n`);
	}

	// --- what names the element -----------------------------------------------------------

	/** The changes to the names that lead to the element, and the imports others then need. */
	private repoint() {
		const { target, owner, oldOwner } = this;
		const changes: { file: string; change: TextChange }[] = [];
		const needs: Need[] = [];
		const users = new Set<string>();
		let removed = 0;
		/** Found through the part it is in, so it can't be named alone from elsewhere. */
		const feature =
			!isDefinition(target) &&
			!isPackage(target) &&
			!isRequirement(target) &&
			!(owner && isPackage(owner) && (!oldOwner || isPackage(oldOwner)));
		const tokens = new Map<string, Token[]>();
		for (const site of sitesOf(this.env.session, target.id, this.texts)) {
			const text = this.texts.get(site.file)!;
			let list = tokens.get(site.file);
			if (!list) tokens.set(site.file, (list = codeTokens(text)));
			const at = list.findIndex((t) => t.start === site.from);
			if (at < 0) continue;
			let head = at;
			while (list[head - 1]?.text === '::') head -= 2;
			// `rover.battery`: found through what `rover` is, wherever this is written.
			if (list[head - 1]?.text === '.') continue;
			const segment = list[at]!;
			const to = [...(owner ? [spelled(owner.path)] : []), segment.text].join('::');
			const rewrite = () =>
				changes.push({
					file: site.file,
					change: { from: list[head]!.start, to: segment.end, insert: to }
				});
			const inOwner = !!owner && contains(owner, site.file, site.from);
			const statement = importStatement(list, head);
			if (statement && inOwner && list[at + 1]?.text === ';') {
				// The new owner imported it: now it has it.
				removed++;
				const change = removal(text, statement.start, list[at + 1]!.end);
				changes.push({ file: site.file, change });
			} else if (statement || head < at) rewrite();
			// By its own name, inside it or where it is now a member: still found.
			else if (!owner || inOwner || contains(target, site.file, site.from)) continue;
			else if (feature) users.add(site.owner ?? site.file);
			else {
				const pkg = this.tree.packageAt(site.file, site.from);
				if (pkg && !isPackage(target)) needs.push({ file: pkg.file, pkg: pkg.path, target: to });
				else rewrite();
			}
		}
		if (users.size)
			throw new Refusal(
				`${label(target.path)} is used by ${listed([...users])}. Change that first, then move it.`
			);
		// An import reaches the packages inside the one it is in.
		const outer = needs.filter(
			(n) =>
				!needs.some(
					(o) =>
						o.file === n.file &&
						o.target === n.target &&
						o.pkg.length < n.pkg.length &&
						o.pkg.every((p, i) => p === n.pkg[i])
				)
		);
		return { changes, needs: outer, removed };
	}

	// --- what the element names -----------------------------------------------------------

	private heads(files: SourceFile[], tree: Tree, target: Placed): Head[] {
		const text = files.find((f) => f.path === target.file)!.text;
		const list = codeTokens(text, target.from, target.to);
		const starts = list.flatMap((t, i) =>
			isName(t) && !['::', '.'].includes(list[i - 1]?.text ?? '') ? [i] : []
		);
		const seen = new Set<string>();
		return starts.flatMap((start, index) => {
			let end = start;
			while (list[end + 1]?.text === '::' && list[end + 2] && isName(list[end + 2]!)) end += 2;
			const { text: name } = list[start]!;
			// In a very long element, each name is looked up once.
			if (starts.length > 800 && seen.size === seen.add(name).size) return [];
			const at = list[end]!.start;
			const found = this.env.definition(files, target.file, at);
			return [{ index, text: name, at: list[start]!.start, means: tree.meaning(found) }];
		});
	}

	/**
	 * How the element's old place finds a name: the package that has it, or
	 * the import that brings it. Null for one found otherwise (a feature the
	 * element inherits).
	 */
	private sourceOf({ text: name, means }: Head): { path: string; wildcard: boolean } | null {
		const { target } = this;
		const { session } = this.env;
		const isIt = (path: string) => {
			const found = session.resolve(path);
			if (!found) return false;
			const id = session.isLibraryElement(found) ? null : session.elementId(found);
			found.free();
			return id === null
				? means.startsWith('library ')
				: this.tree.chainOf(id).at(-1)?.path.join('\n') === means;
		};
		const plain = unescapeName(name);
		for (const pkg of this.tree.packagesAt(target.file, target.from).reverse()) {
			if (pkg.id === target.id) continue;
			if (this.tree.children(pkg).some((m) => m.name === plain || m.short === plain)) {
				const path = spelled(pkg.path);
				return isIt(`${path}::${name}`) ? { path, wildcard: false } : null;
			}
			let wildcard: string | null = null;
			for (const path of importsIn(this.texts.get(pkg.file)!, pkg, this.tree)) {
				const star = /^(.*?)::\*\*?$/.exec(path)?.[1];
				const cut = path.lastIndexOf('::');
				if (star) {
					if (!wildcard && isIt(`${star}::${name}`)) wildcard = star;
				} else if (cut > 0 && unescapeName(path.slice(cut + 2)) === plain)
					return isIt(path) ? { path: path.slice(0, cut), wildcard: false } : null;
			}
			if (wildcard) return { path: wildcard, wildcard: true };
		}
		return null;
	}

	// --- the texts after the move -----------------------------------------------------------

	/**
	 * The texts after the move. A name of the moved text that isn't found at
	 * the new place is imported there; one that means another element there is
	 * qualified.
	 */
	private compose(
		block: Block,
		plan: { changes: { file: string; change: TextChange }[]; needs: Need[]; removed: number },
		heads: Head[]
	): Moved {
		const { target, owner } = this;
		const home = isPackage(target)
			? { file: this.newFile, pkg: this.newPath }
			: this.tree.packagesAt(owner!.file, owner!.from).at(-1);
		const into = home && 'path' in home ? { file: home.file, pkg: home.path } : home;
		const needs = [...plan.needs];
		const qualified = new Map<Head, string>();
		for (let round = 0; ; round++) {
			const moved = this.write(block, plan.changes, needs, qualified);
			moved.imported -= plan.removed;
			const now = new Map(
				(heads.length ? this.heads(moved.files, moved.tree, moved.target) : []).map((h) => [
					h.index,
					h.means
				])
			);
			const lost = heads.filter((h) => now.get(h.index) !== h.means);
			if (!lost.length) return moved;
			moved.session.free();
			let changed = false;
			for (const head of round < 3 ? lost : []) {
				const source = this.sourceOf(head);
				if (!source || qualified.has(head)) continue;
				const wanted = `${source.path}::${source.wildcard ? '*' : head.text}`;
				const known = needs.some((n) => into && n.pkg === into.pkg && n.target === wanted);
				if (into && !now.get(head.index) && !known) needs.push({ ...into, target: wanted });
				else if (!known || round > 0) qualified.set(head, `${source.path}::${head.text}`);
				else continue;
				changed = true;
			}
			if (changed) continue;
			const names = listed([...new Set(lost.map((h) => unescapeName(h.text)))]);
			throw new Refusal(
				`${label(target.path)} uses ${names}, which can’t be reached from ${
					owner ? label(owner.path) : 'there'
				}.`
			);
		}
	}

	private write(
		block: Block,
		changes: { file: string; change: TextChange }[],
		needs: Need[],
		qualified: Map<Head, string>
	): Moved {
		const { target, owner } = this;
		const text = this.texts.get(target.file)!;
		const inside = changes
			.filter((c) => contains(target, c.file, c.change.from))
			.map((c) => c.change);
		for (const [head, insert] of qualified)
			if (!inside.some((c) => c.from <= head.at && head.at < c.to))
				inside.push({ from: head.at, to: head.at + head.text.length, insert });
		const moved = dedent(
			applyTextChanges(
				text.slice(block.from, block.to),
				inside
					.map((c) => ({ ...c, from: c.from - block.from, to: c.to - block.from }))
					.sort((a, b) => a.from - b.from)
			),
			block.indent
		);

		const byFile = new Map<string, TextChange[]>([[target.file, [block.cut]]]);
		const add = (file: string, change: TextChange) =>
			byFile.set(file, [...(byFile.get(file) ?? []), change]);
		add(this.newFile, this.insertion(moved, block));
		for (const c of changes) if (!contains(target, c.file, c.change.from)) add(c.file, c.change);
		const texts = new Map(this.texts);
		for (const [file, list] of byFile)
			texts.set(
				file,
				applyTextChanges(
					this.texts.get(file) ?? '',
					list.sort((a, b) => a.from - b.from || a.to - b.to)
				)
			);
		let imported = 0;
		for (const need of needs) {
			const before = texts.get(need.file)!;
			const after = addImport(before, need.pkg, need.target);
			if (after === before) continue;
			texts.set(need.file, after);
			if (need.target === spelled(this.newPath)) imported++;
		}

		const files = [...texts].map(([path, text]) => ({ path, text }));
		let session: TkSession;
		try {
			session = this.env.open(files);
		} catch {
			throw new Refusal(`${label(target.path)} can’t be moved: the text around it needs it there.`);
		}
		const tree = new Tree(session, texts);
		const placed = tree.find(this.newFile, this.newPath);
		if (!placed) {
			session.free();
			throw new Refusal(
				`${label(target.path)} can’t be a member of ${owner ? label(owner.path) : 'a file'}.`
			);
		}
		return { files, texts, session, tree, target: placed, imported };
	}

	private insertion(moved: string, block: Block): TextChange {
		const { owner } = this;
		const text = this.texts.get(this.newFile) ?? '';
		if (!owner) {
			const end = text.trimEnd().length;
			return { from: end, to: text.length, insert: `${end ? '\n\n' : ''}${moved}\n` };
		}
		const header = readHeader(text, owner.from);
		if (!header) throw new Refusal(`Nothing can be added to ${label(owner.path)}.`);
		const { body } = header;
		let end = body?.close ?? 0;
		while (body && end > body.open + 1 && /\s/.test(text[end - 1]!)) end--;
		const last = body && end > body.open + 1 ? { start: end, end } : null;
		const members = this.tree.children(owner).map((m) => ({ start: m.from, end: m.to }));
		const change = insertIntoBody(text, header, members, last, moved);
		if (block.spaced && last && change.insert.startsWith('\n'))
			change.insert = `\n${change.insert}`;
		return change;
	}

	// --- checking it ------------------------------------------------------------------------

	/** The model reads as it did: nothing lost, nothing that means something else, no new problem. */
	private verify(moved: Moved) {
		const { target } = this;
		const { session } = this.env;
		const problem = newProblem(session, moved.session);
		const unresolved = /unresolved reference [`‘'"]?(.+?)[`’'"]?$/.exec(problem ?? '')?.[1];
		if (unresolved)
			throw new Refusal(
				`${label(target.path)} can’t be moved there: ${unescapeName(unresolved)} would no longer be found.`
			);
		if (problem)
			throw new Refusal(
				`${label(target.path)} can’t be moved there. It would be a problem: ${problem}`
			);
		// Each thing in it, by name, is used as often as before.
		const uses = (s: TkSession, tree: Tree, root: Placed) => {
			const out = new Map<string, number>([['', sitesOf(s, root.id, tree.texts).length]]);
			const walk = (e: Placed, prefix: string) => {
				for (const m of tree.children(e)) {
					if (!m.name || out.size > 200) continue;
					out.set(`${prefix}\n${m.name}`, sitesOf(s, m.id, tree.texts).length);
					walk(m, `${prefix}\n${m.name}`);
				}
			};
			walk(root, '');
			return out;
		};
		const now = uses(moved.session, moved.tree, moved.target);
		now.set('', now.get('')! - moved.imported);
		for (const [name, count] of uses(session, this.tree, target))
			if ((now.get(name) ?? 0) < count)
				throw new Refusal(
					`${label(target.path)} can’t be moved there: what uses ${
						name.split('\n').at(-1) || 'it'
					} would no longer find it.`
				);
		if (moved.session.unresolvedCount() > session.unresolvedCount())
			throw new Refusal(
				`${label(target.path)} can’t be moved there: a name in the model would no longer be found.`
			);
	}

	/** No `:>> mass` redefines another feature than before. */
	private verifyRedefinitions(moved: Moved) {
		const old = this.target.path.join('::');
		const fresh = this.newPath.join('::');
		const plain = (q: string) => q.replace(/'/g, '');
		const renamed = (q: string) =>
			q === old || q.startsWith(`${old}::`) ? fresh + q.slice(old.length) : q;
		const before = [...this.env.redefinitions(this.env.files)];
		const after = new Map(
			[...this.env.redefinitions(moved.files)].map(([q, what]) => [plain(q), plain(what)])
		);
		for (const [q, what] of before)
			if (after.get(renamed(plain(q))) !== renamed(plain(what)))
				throw new Refusal(
					`${label(this.target.path)} can’t be moved there: ${plain(q).split('::').at(-1)} would redefine something else.`
				);
	}
}

/** Two elements beside each other change places, each with the comments above it. */
function planSwap(env: MoveEnvironment, { id, past }: { id: string; past: string }): MovePlan {
	const texts = new Map(env.files.map((f) => [f.path, f.text]));
	const tree = new Tree(env.session, texts);
	const chain = tree.chainOf(id);
	const [one, other] = [chain.at(-1), tree.chainOf(past).at(-1)];
	if (!one || !other || one.file !== other.file)
		throw new Refusal('The model changed meanwhile. Try again.');
	const owner = chain.at(-2);
	const { file } = one;
	const text = texts.get(file)!;
	if (owner && inOrder(text, owner, [one, other])) throw new Refusal(orderMatters(owner));
	const [first, second] = [one, other].sort((a, b) => a.from - b.from).map((e) => blockOf(text, e));
	const textOf = (b: Block) => text.slice(b.from, b.to);
	const swapped = applyTextChanges(text, [
		{ from: first!.from, to: first!.to, insert: textOf(second!) },
		{ from: second!.from, to: second!.to, insert: textOf(first!) }
	]);
	const files = env.files.map((f) => (f.path === file ? { path: file, text: swapped } : f));
	const after = env.open(files);
	const problem =
		after.unresolvedCount() > env.session.unresolvedCount() || newProblem(env.session, after);
	after.free();
	if (problem) throw new Refusal(owner ? orderMatters(owner) : 'Their order matters here.');
	return { files: [{ path: file, text: swapped }], file, path: one.path };
}

const orderMatters = (owner: Placed) =>
	`The order in ${label(owner.path)} is part of what it means. Change it in the text.`;

/**
 * Whether what is in `owner` means something by its place there: a step
 * followed by `then …`, or an input or output, which a call gives in order.
 */
function inOrder(text: string, owner: Placed, members: Placed[]): boolean {
	const body = readHeader(text, owner.from)?.body;
	if (!body) return false;
	let depth = 0;
	let before = '';
	for (const t of codeTokens(text, body.open + 1, body.close)) {
		if (depth === 0 && /^(?:then|else|accept|if)$/.test(t.text) && /^[;{}]?$/.test(before))
			return true;
		if (t.text === '{') depth++;
		else if (t.text === '}') depth--;
		before = t.text;
	}
	if (/^(?:Package|LibraryPackage|Part|Item|Port|Interface|Occurrence)/.test(owner.metaclass))
		return false;
	return members.some((m) =>
		readHeader(text, m.from)?.parts.some((p) => p.slot === 'direction' || p.slot === 'end')
	);
}

/** The named elements of a session, read as they are asked for. */
class Tree {
	private readonly kids = new Map<string, Placed[]>();
	private readonly unitNames: Map<number, string>;
	private readonly indexes = new Map<string, TextIndex>();

	constructor(
		private readonly session: TkSession,
		readonly texts: Map<string, string>
	) {
		const units = JSON.parse(session.units()) as { unit: number; name: string }[];
		this.unitNames = new Map(units.map((u) => [u.unit, u.name]));
	}

	private index(file: string): TextIndex {
		let index = this.indexes.get(file);
		if (!index) this.indexes.set(file, (index = new TextIndex(this.texts.get(file) ?? '')));
		return index;
	}

	private read(elements: TkElement[], parent: Placed | null): Placed[] {
		const ids = elements.map((e) => {
			const id = this.session.elementId(e);
			e.free();
			return id;
		});
		if (!ids.length) return [];
		const fields = ['metaclass', 'name', 'shortName', 'memberExtent'];
		const rows = JSON.parse(
			this.session.rows(JSON.stringify(ids), JSON.stringify(fields))
		) as (Record<string, unknown> | null)[];
		return rows.flatMap((row, i) => {
			const site = row?.memberExtent as TkSite | null | undefined;
			const file = site && this.unitNames.get(site.unit);
			if (!row || !site || !file || !this.texts.has(file)) return [];
			const index = this.index(file);
			const from = index.byteToUtf16(site.start);
			const to = index.byteToUtf16(site.end);
			// Something inherited or implied is not written here.
			if (parent && !(contains(parent, file, from) && to <= parent.to)) return [];
			const name = typeof row.name === 'string' && row.name ? row.name : null;
			return [
				{
					id: ids[i]!,
					path: [...(parent?.path ?? []), name ?? `#${i}`],
					name,
					short: typeof row.shortName === 'string' ? row.shortName : null,
					metaclass: String(row.metaclass ?? ''),
					file,
					from,
					to
				}
			];
		});
	}

	roots(): Placed[] {
		let roots = this.kids.get('');
		if (!roots) this.kids.set('', (roots = this.read(this.session.roots(), null)));
		return roots;
	}

	children(e: Placed): Placed[] {
		let kids = this.kids.get(e.id);
		if (!kids) {
			const handle = this.session.elementById(e.id);
			kids = handle ? this.read(this.session.members(handle), e) : [];
			handle?.free();
			this.kids.set(e.id, kids);
		}
		return kids;
	}

	/** The elements around a place in a file, from the root in. */
	at(file: string, offset: number): Placed[] {
		const out: Placed[] = [];
		let next = this.roots().find((e) => contains(e, file, offset));
		while (next) {
			out.push(next);
			next = this.children(next).find((e) => contains(e, file, offset));
		}
		return out;
	}

	/** An element with what it is in, from the root in. */
	chainOf(id: string): Placed[] {
		const row = (
			JSON.parse(this.session.rows(JSON.stringify([id]), '["memberExtent"]')) as ({
				memberExtent?: TkSite;
			} | null)[]
		)[0];
		const file = row?.memberExtent && this.unitNames.get(row.memberExtent.unit);
		if (!row?.memberExtent || !file || !this.texts.has(file)) return [];
		const at = this.index(file).byteToUtf16(row.memberExtent.start);
		// Texts can overlap (`then action b` is a step and what comes before it).
		const search = (level: Placed[]): Placed[] => {
			for (const e of level) {
				if (e.id === id) return [e];
				const inner = contains(e, file, at) ? search(this.children(e)) : [];
				if (inner.length) return [e, ...inner];
			}
			return [];
		};
		return search(this.roots());
	}

	find(file: string, path: readonly string[]): Placed | null {
		let level = this.roots().filter((e) => e.file === file);
		let found: Placed | undefined;
		for (const name of path) {
			found = level.findLast((e) => e.name === name);
			if (!found) return null;
			level = this.children(found);
		}
		return found ?? null;
	}

	packagesAt(file: string, offset: number): Placed[] {
		return this.at(file, offset).filter(isPackage);
	}

	packageAt(file: string, offset: number): Placed | undefined {
		return this.packagesAt(file, offset).at(-1);
	}

	/** What a name means, the same in the model before and after the move ('': nothing). */
	meaning(found: DefinitionTarget | null): string {
		if (!found) return '';
		if ('library' in found) return `library ${found.library.path}:${found.library.line}`;
		return (this.at(found.path, found.from).at(-1)?.path ?? [found.path]).join('\n');
	}
}

// --- text ------------------------------------------------------------------------------------

const codeTokens = (text: string, from = 0, to = text.length) =>
	tokenize(text, from, to).filter((t) => t.kind !== 'comment');
const isName = (t: Token) => t.kind === 'name' || (t.kind === 'word' && !isReservedWord(t.text));

/** `A`, `A and B`, `A, B and 3 more`; qualified names by their last two names. */
function listed(names: string[]): string {
	const short = names.map((n) => n.replace(/'/g, '').split('::').slice(-2).join('::'));
	if (short.length <= 3) return short.join(', ').replace(/, ([^,]*)$/, ' and $1');
	return `${short.slice(0, 2).join(', ')} and ${short.length - 2} more`;
}

function sitesOf(s: TkSession, id: string, texts: Map<string, string>): Site[] {
	const { references } = JSON.parse(s.references(JSON.stringify({ elementId: id }))) as {
		references: {
			unit: string;
			line: number;
			col: number;
			endCol: number;
			owner: { qualifiedName: string } | null;
		}[];
	};
	const indexes = new Map<string, TextIndex>();
	return references.flatMap((r) => {
		const text = texts.get(r.unit);
		if (text === undefined) return [];
		let index = indexes.get(r.unit);
		if (!index) indexes.set(r.unit, (index = new TextIndex(text)));
		return [
			{
				file: r.unit,
				from: index.offsetOf(r.line, r.col, 'byte'),
				to: index.offsetOf(r.line, r.endCol, 'byte'),
				owner: r.owner?.qualifiedName ?? null
			}
		];
	});
}

/** The `import` the path starting at token `head` is in, from its visibility on. */
function importStatement(list: Token[], head: number): Token | null {
	let at = head - 1;
	if (list[at]?.text === 'all') at--;
	if (list[at]?.text !== 'import') return null;
	return /^(?:private|public|protected)$/.test(list[at - 1]?.text ?? '')
		? list[at - 1]!
		: list[at]!;
}

/** The member with the comments right above it and beside it, and how it is cut out. */
function blockOf(text: string, e: Placed): Block {
	const lineStart = (at: number) => text.lastIndexOf('\n', at - 1) + 1;
	const lineEnd = (at: number) => {
		const end = text.indexOf('\n', at);
		return end < 0 ? text.length : end;
	};
	const indent = lineIndent(text, e.from);
	let from = e.from;
	let to = e.to;
	const beside = /^[ \t]*(?:\/\/[^\n]*|\/\*[^\n]*\*\/)?[ \t\r]*$/.exec(text.slice(to, lineEnd(to)));
	const alone = !text.slice(lineStart(from), from).trim() && !!beside;
	if (!alone) return { from, to, indent, cut: removal(text, from, to), spaced: false };
	to += beside[0].trimEnd().length;
	for (;;) {
		const end = lineStart(from) - 1;
		if (end < 0) break;
		const line = text.slice(lineStart(end), end).trim();
		if (line.startsWith('//')) {
			from = lineStart(end) + text.slice(lineStart(end), end).search(/\S/);
			continue;
		}
		if (!line.endsWith('*/')) break;
		const open = text.lastIndexOf('/*', end);
		// A `doc` or `comment` above it is another member's.
		if (open < 0 || text.slice(lineStart(open), open).trim()) break;
		from = open;
	}
	const cut = { from: lineStart(from), to: Math.min(lineEnd(to) + 1, text.length), insert: '' };
	const blank = (at: number) => at >= 0 && !text.slice(lineStart(at), lineEnd(at)).trim();
	const spaced = cut.from > 0 && blank(cut.from - 1);
	// One blank line stays where there was one on each side, none before the closing brace.
	if (spaced && (blank(cut.to) || /^[ \t]*\}/.test(text.slice(cut.to, lineEnd(cut.to)))))
		cut.from = lineStart(cut.from - 1);
	return { from, to, indent, cut, spaced };
}

const dedent = (text: string, indent: string) =>
	text
		.split('\n')
		.map((line, i) => (i && line.startsWith(indent) ? line.slice(indent.length) : line))
		.join('\n');

/** The paths a package's own text imports (`SI::*`), leaving out the packages in it. */
function importsIn(text: string, pkg: Placed, tree: Tree): string[] {
	const inner = tree.children(pkg).filter(isPackage);
	const list = codeTokens(text, pkg.from, pkg.to).filter(
		(t) => !inner.some((p) => t.start >= p.from && t.start < p.to)
	);
	return list.flatMap((t, i) => {
		if (t.text !== 'import') return [];
		let path = '';
		for (let j = i + (list[i + 1]?.text === 'all' ? 2 : 1); list[j]; j++) {
			if (list[j]!.text === ';' || list[j]!.text === '{' || list[j]!.text === '[') break;
			path += list[j]!.text;
		}
		return [path];
	});
}

/** The text with `private import target;` in the package at `path`, unless it has it. */
function addImport(text: string, path: readonly string[], target: string): string {
	const list = codeTokens(text);
	const open: { name: string | null; from: number }[] = [];
	const own = () => open.flatMap((o) => (o.name === null ? [] : [o.name]));
	let named: { name: string; from: number } | null = null;
	for (let i = 0; i < list.length; i++) {
		const t = list[i]!;
		if (t.text === 'package') {
			let at = i + 1;
			if (list[at]?.text === '<') at += 3;
			if (list[at]) named = { name: unescapeName(list[at]!.text), from: t.start };
		} else if (t.text === ';') named = null;
		else if (t.text === '{') {
			open.push(named ?? { name: null, from: t.start });
			named = null;
		} else if (t.text === '}') {
			const here = own();
			const closed = open.pop();
			if (
				closed?.name === undefined ||
				closed.name === null ||
				here.length !== path.length ||
				open.length !== path.length - 1 ||
				!here.every((n, k) => n === path[k])
			)
				continue;
			if (imports(text.slice(closed.from, t.end), target)) return text;
			return withImports(text, { qualifiedName: '', from: closed.from, to: t.end }, [target]);
		}
	}
	return text;
}

/** An error or a warning the model after the move has and the one before hasn't. */
function newProblem(before: TkSession, after: TkSession): string | null {
	const messages = (s: TkSession) =>
		(JSON.parse(s.check()) as TkFinding[])
			.filter((f) => f.severity === 'error' || f.severity === 'warning')
			.map((f) => f.message);
	const known = new Map<string, number>();
	for (const m of messages(before)) known.set(m, (known.get(m) ?? 0) + 1);
	for (const m of messages(after)) {
		const left = known.get(m) ?? 0;
		if (!left) return m;
		known.set(m, left - 1);
	}
	return null;
}
