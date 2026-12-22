/**
 * What can be changed where it is read: each target names an element's field,
 * saved by the same edit as a table cell (`setField`).
 */
import type { ColumnEdit } from '#lib/engine/types.ts';
import type { ModelElement } from '#lib/project/elements.ts';
import type { ReportContext } from './context.ts';
import type { EditTarget } from './document.ts';

/** A doc comment as it is edited: its lines, without the stars and the layout around them. */
export function docLines(doc: string | null | undefined): string {
	return (doc ?? '')
		.replace(/\r\n?/g, '\n')
		.split('\n')
		.map((line) => line.replace(/^\s*\*(?!\/)\s?/, '').trim())
		.join('\n')
		.trim();
}

/** A field of an element to edit, or undefined in a library, which isn't the project's to change. */
export function editOf(
	ctx: ReportContext,
	element: ModelElement | undefined,
	edit: ColumnEdit,
	value: string,
	label: string,
	of = element?.label ?? ''
): EditTarget | undefined {
	if (!element || ctx.index.isLibrary(element.file)) return undefined;
	return {
		id: `${element.file}|${element.id ?? element.key}|${edit.field}`,
		source: {
			element: element.name,
			file: element.file,
			line: element.span.start_row,
			...(element.id ? { id: element.id } : {})
		},
		edit,
		value,
		label,
		of
	};
}

/** An element's documentation, to edit. */
export const docEdit = (ctx: ReportContext, element: ModelElement | undefined, label = 'Text') =>
	editOf(ctx, element, { field: 'doc', kind: 'longText' }, docLines(element?.doc), label);
