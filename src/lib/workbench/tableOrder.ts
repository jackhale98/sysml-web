/**
 * The order of a table's rows on screen: sorted by a column, and in groups
 * that share a column's value. Values with a declared order (an enum's
 * literals, such as a requirement's status) follow it; empty cells come
 * last, whichever way the column is sorted.
 */
import type { Levels, RenderedTable } from '#lib/engine/types.ts';

export interface TableRow {
	cells: string[];
	/** Its place in the table as rendered (for its source). */
	index: number;
}

export interface RowGroup {
	/** The value its rows share; null for a table that isn't grouped. */
	value: string | null;
	rows: TableRow[];
}

/** Two cells in ascending order; empty ones are handled by the callers. */
function compare(x: string, y: string, levels: Levels | null | undefined): number {
	if (levels) {
		const at = (v: string) => {
			const i = levels.values.indexOf(v);
			return i < 0 ? levels.values.length : i;
		};
		return at(x) - at(y) || x.localeCompare(y);
	}
	const nx = Number(x);
	const ny = Number(y);
	const numeric = !Number.isNaN(nx) && !Number.isNaN(ny);
	return numeric ? nx - ny : x.localeCompare(y, undefined, { numeric: true });
}

export function sortRows(
	table: RenderedTable,
	rows: TableRow[],
	column: number,
	descending = false
): TableRow[] {
	const levels = table.columnLevels?.[column];
	const sign = descending ? -1 : 1;
	return rows.toSorted((a, b) => {
		const x = a.cells[column] ?? '';
		const y = b.cells[column] ?? '';
		if (x === '' || y === '') return x === y ? 0 : x === '' ? 1 : -1;
		return sign * compare(x, y, levels);
	});
}

/** The rows in groups by a column, the groups in the column's order; rows keep theirs. */
export function groupRows(table: RenderedTable, rows: TableRow[], column: number): RowGroup[] {
	const groups = new Map<string, TableRow[]>();
	for (const row of sortRows(table, rows, column)) {
		const value = row.cells[column] ?? '';
		const group = groups.get(value);
		if (group) group.push(row);
		else groups.set(value, [row]);
	}
	return [...groups].map(([value, members]) => ({ value, rows: members }));
}

/** More groups than this is another list, not a summary. */
const MOST_GROUPS = 40;

/** Columns worth grouping by: a few short values that several rows share. */
export function groupColumns(table: RenderedTable): string[] {
	if (table.rows.length < 2) return [];
	return table.columns.filter((_, c) => {
		const kind = table.columnKinds?.[c];
		if (kind === 'tree' || kind === 'quantity' || kind === 'percent') return false;
		const values = table.rows.map((r) => r[c] ?? '');
		const distinct = new Set(values);
		return (
			distinct.size > 1 &&
			distinct.size <= MOST_GROUPS &&
			distinct.size <= Math.max(2, values.length * 0.6) &&
			[...distinct].every((v) => v.length <= 60)
		);
	});
}
