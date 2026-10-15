import type { ReactNode } from 'react';

export interface Column<Row> {
  header: string;
  render: (row: Row) => ReactNode;
  /** Optional class for width or alignment. */
  className?: string;
}

interface DataTableProps<Row> {
  columns: Column<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string | number;
  empty?: ReactNode;
}

export function DataTable<Row>({ columns, rows, rowKey, empty }: DataTableProps<Row>) {
  if (!rows.length) return <>{empty}</>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>{columns.map(c => <th key={c.header} scope="col" className={c.className}>{c.header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(row => (
            <tr key={rowKey(row)}>{columns.map(c => <td key={c.header} className={c.className}>{c.render(row)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
