import { describe, expect, it } from 'vitest';
import type { RenderedTable } from '#lib/engine/types.ts';
import { groupColumns, groupRows, sortRows, type TableRow } from './tableOrder';

const table: RenderedTable = {
	view: 'requirements',
	columns: ['id', 'text', 'status', 'mass'],
	columnLevels: [
		null,
		null,
		{ enum: '', values: ['open', 'tbd', 'tbr', 'tbc', 'done', 'closed'] },
		null
	],
	rows: [
		['SYS-10', 'A', 'closed', '10'],
		['SYS-2', 'B', 'open', '9'],
		['SYS-3', 'C', '', ''],
		['SYS-4', 'D', 'tbd', '100'],
		['SYS-5', 'E', 'open', '2']
	],
	warnings: [],
	sources: []
};
const rows: TableRow[] = table.rows.map((cells, index) => ({ cells, index }));
const ids = (list: TableRow[]) => list.map((r) => r.cells[0]);

describe('the order of a table’s rows', () => {
	it('follows the order an enum declares, with empty cells last both ways', () => {
		expect(ids(sortRows(table, rows, 2))).toEqual(['SYS-2', 'SYS-5', 'SYS-4', 'SYS-10', 'SYS-3']);
		expect(ids(sortRows(table, rows, 2, true))).toEqual([
			'SYS-10',
			'SYS-4',
			'SYS-2',
			'SYS-5',
			'SYS-3'
		]);
	});
	it('sorts numbers and numbered names by their numbers', () => {
		expect(ids(sortRows(table, rows, 0))).toEqual(['SYS-2', 'SYS-3', 'SYS-4', 'SYS-5', 'SYS-10']);
		expect(ids(sortRows(table, rows, 3))).toEqual(['SYS-5', 'SYS-2', 'SYS-10', 'SYS-4', 'SYS-3']);
	});
	it('groups by a column, keeping the rows sorted inside each group', () => {
		const groups = groupRows(table, sortRows(table, rows, 3), 2);
		expect(groups.map((g) => [g.value, ids(g.rows)])).toEqual([
			['open', ['SYS-5', 'SYS-2']],
			['tbd', ['SYS-4']],
			['closed', ['SYS-10']],
			['', ['SYS-3']]
		]);
	});
	it('offers columns whose values several rows share', () => {
		const more = {
			...table,
			rows: [...table.rows, ...table.rows.map((r, i) => [`X${i}`, `t${i}`, r[2]!, ''])]
		};
		expect(groupColumns(more)).toEqual(['status', 'mass']);
		expect(groupColumns({ ...table, rows: table.rows.slice(0, 1) })).toEqual([]);
	});
});
