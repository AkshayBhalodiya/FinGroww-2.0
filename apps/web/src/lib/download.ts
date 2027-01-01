/** Saves rows (first row is the header) as a CSV file, or as a tab-separated sheet Excel opens. */
export function downloadTable(name: string, kind: 'csv' | 'xls', rows: Array<Array<string | number>>) {
  const sep = kind === 'csv' ? ',' : '\t';
  const cell = (v: string | number) => (kind === 'csv' ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const type = kind === 'csv' ? 'text/csv;charset=utf-8;' : 'application/vnd.ms-excel;charset=utf-8;';
  const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(cell).join(sep)).join('\n')], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.${kind}`;
  a.click();
  URL.revokeObjectURL(url);
}
