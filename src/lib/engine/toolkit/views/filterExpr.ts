/**
 * The conditions of a view's `filter` and of `expose X::**[…]`, read as SysML
 * writes them (KerML 7.4.14: model-level evaluable expressions over an
 * element and its metadata):
 *
 * - `@SysML::PartUsage` (an element of that metaclass or a kind of it),
 *   `@Safety` (annotated with that metadata, or a specialization of it);
 * - `(as Safety).isMandatory` or `Safety::isMandatory`, a value of the
 *   annotation or its default, and `(as SysML::Element).name`, a property
 *   of the element itself;
 * - `and` `&` `or` `|` `xor` `implies` `not`, comparisons, parentheses, and
 *   true, false, numbers, strings and enum literals.
 *
 * Anything else makes the condition unreadable (null), and the caller says so.
 */
import type { ViewContext } from './context';
import { metadataDefinition } from './domains';
import { displayValue, parseNumber, simpleName, unquoteName } from './text';

type Value = boolean | number | string | null;
type Test = (id: string) => Value;

const TOKEN =
	/\s*(?:("(?:[^"\\]|\\.)*")|((?:'(?:[^'\\]|\\.)*'|[\p{L}_][\p{L}\p{N}_]*)(?:::(?:'(?:[^'\\]|\\.)*'|[\p{L}_][\p{L}\p{N}_]*))*)|(\d+(?:\.\d+)?)|(===|!==|==|!=|<=|>=|[@()&|<>.=]))/uy;

const WORDS = new Set(['and', 'or', 'xor', 'implies', 'not', 'as', 'istype', 'hastype', 'all']);

interface Token {
	kind: 'string' | 'name' | 'number' | 'op';
	text: string;
}

class Unreadable extends Error {}

function tokens(source: string): Token[] {
	const out: Token[] = [];
	const text = source.trimEnd();
	TOKEN.lastIndex = 0;
	while (TOKEN.lastIndex < text.length) {
		const m = TOKEN.exec(text);
		if (!m) throw new Unreadable();
		if (m[1] !== undefined) out.push({ kind: 'string', text: displayValue(m[1]) });
		else if (m[2] !== undefined) out.push({ kind: WORDS.has(m[2]) ? 'op' : 'name', text: m[2] });
		else if (m[3] !== undefined) out.push({ kind: 'number', text: m[3] });
		else out.push({ kind: 'op', text: m[4]! });
	}
	return out;
}

/** The test a filter condition makes of an element (by id), or null when it can't be read. */
export function filterTest(ctx: ViewContext, source: string): ((id: string) => boolean) | null {
	try {
		const parser = new Parser(ctx, tokens(source));
		const test = parser.condition();
		return (id) => test(id) === true;
	} catch (error) {
		if (error instanceof Unreadable) return null;
		throw error;
	}
}

class Parser {
	private at = 0;

	constructor(
		private readonly ctx: ViewContext,
		private readonly list: Token[]
	) {}

	condition(): Test {
		const test = this.implies();
		if (this.at < this.list.length) throw new Unreadable();
		return test;
	}

	private take(...ops: string[]): string | null {
		const next = this.list[this.at];
		if (next?.kind !== 'op' || !ops.includes(next.text)) return null;
		this.at++;
		return next.text;
	}

	private expect(op: string) {
		if (!this.take(op)) throw new Unreadable();
	}

	private name(): string {
		const next = this.list[this.at++];
		if (next?.kind !== 'name') throw new Unreadable();
		return next.text;
	}

	private chain(ops: string[], operand: () => Test, join: (a: boolean, b: boolean) => boolean) {
		let left = operand();
		while (this.take(...ops)) {
			const [a, b] = [left, operand()];
			left = (id) => join(a(id) === true, b(id) === true);
		}
		return left;
	}

	private implies = (): Test => this.chain(['implies'], this.or, (a, b) => !a || b);
	private or = (): Test => this.chain(['or', '|'], this.xor, (a, b) => a || b);
	private xor = (): Test => this.chain(['xor'], this.and, (a, b) => a !== b);
	private and = (): Test => this.chain(['and', '&'], this.equality, (a, b) => a && b);

	private equality = (): Test => {
		const left = this.unary();
		const op = this.take('==', '!=', '===', '!==', '=', '<', '>', '<=', '>=');
		if (!op) return left;
		const right = this.unary();
		return (id) => compare(op, left(id), right(id));
	};

	private unary = (): Test => {
		if (this.take('not')) {
			const operand = this.unary();
			return (id) => operand(id) !== true;
		}
		return this.primary();
	};

	private primary(): Test {
		if (this.take('@', 'istype', 'hastype')) return this.classified(this.name());
		if (this.take('(')) {
			if (this.take('as')) {
				const type = this.name();
				this.expect(')');
				this.expect('.');
				return this.property(type, this.name());
			}
			const inner = this.implies();
			this.expect(')');
			return inner;
		}
		const next = this.list[this.at++];
		if (next?.kind === 'string') return () => next.text;
		if (next?.kind === 'number') return () => Number(next.text);
		if (next?.kind !== 'name') throw new Unreadable();
		if (next.text === 'true') return () => true;
		if (next.text === 'false') return () => false;
		return this.named(next.text);
	}

	/** `@X`: a metaclass, or metadata. */
	private classified(name: string): Test {
		const { ctx } = this;
		const simple = unquoteName(simpleName(name));
		if (simple === 'Element') return () => true;
		if (ctx.isMetaclass(simple))
			return (id) => ctx.metaclassConforms(ctx.metaclassOf(id) ?? '', simple);
		return (id) => this.annotation(id, name) !== undefined;
	}

	private annotation(id: string, name: string) {
		const { ctx } = this;
		const simple = unquoteName(simpleName(name));
		const wanted = metadataDefinition(ctx, name);
		return ctx.metadataOf(id).find((a) => {
			if (unquoteName(simpleName(a.metadata_type)) === simple) return true;
			const type = metadataDefinition(ctx, a.metadata_type);
			return !!wanted && !!type && ctx.supers(type).includes(wanted);
		});
	}

	/** `(as X).p`, `X::p`: of the element, for a metaclass; else of its annotation. */
	private property(type: string, name: string): Test {
		const { ctx } = this;
		const simple = unquoteName(simpleName(type));
		if (simple === 'Element' || ctx.isMetaclass(simple)) {
			const read = ELEMENT_PROPERTIES[name];
			if (!read) throw new Unreadable();
			const conforms = this.classified(type);
			return (id) => (conforms(id) ? read(ctx, id) : null);
		}
		const definition = metadataDefinition(ctx, type);
		const declared = definition
			? [definition, ...ctx.supers(definition)]
					.flatMap((d) => ctx.ownedBy(d))
					.find((f) => f.name === unquoteName(name))
			: undefined;
		if (!declared) throw new Unreadable();
		return (id) => {
			const annotation = this.annotation(id, type);
			if (!annotation) return null;
			const written = annotation.values.find(([k]) => k === declared.name)?.[1] ?? declared.value;
			return written === null ? null : valueOf(written);
		};
	}

	/** A name on its own: a metadata value (`Safety::isMandatory`), or an enum literal. */
	private named(name: string): Test {
		// The spelling older models used: `kind = part`.
		if (name === 'kind')
			return (id) =>
				(this.ctx.metaclassOf(id) ?? '').replace(/(Usage|Definition)$/, '').toLowerCase();
		const cut = name.lastIndexOf('::');
		if (cut > 0) {
			const owner = name.slice(0, cut);
			if (metadataDefinition(this.ctx, owner)) return this.property(owner, name.slice(cut + 2));
		}
		const literal = unquoteName(simpleName(name));
		return () => literal;
	}
}

const ELEMENT_PROPERTIES: Record<string, (ctx: ViewContext, id: string) => Value> = {
	name: (ctx, id) => ctx.nameOf(id),
	declaredName: (ctx, id) => ctx.nameOf(id),
	shortName: (ctx, id) => ctx.byId.get(id)?.shortName ?? null,
	declaredShortName: (ctx, id) => ctx.byId.get(id)?.shortName ?? null,
	qualifiedName: (ctx, id) => ctx.byId.get(id)?.qualifiedName ?? null,
	isAbstract: (ctx, id) => ctx.byId.get(id)?.abstract ?? false,
	isLibraryElement: (ctx, id) => {
		const record = ctx.byId.get(id);
		return !record || !ctx.isContent(record);
	}
};

function valueOf(written: string): Value {
	const text = written.trim();
	if (text === 'true' || text === 'false') return text === 'true';
	return parseNumber(text) ?? displayValue(text);
}

function compare(op: string, a: Value, b: Value): boolean {
	if (op === '==' || op === '===' || op === '=') return a === b;
	if (op === '!=' || op === '!==') return a !== b;
	if (typeof a !== 'number' || typeof b !== 'number') return false;
	return op === '<' ? a < b : op === '>' ? a > b : op === '<=' ? a <= b : a >= b;
}
