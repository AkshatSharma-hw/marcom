import { toast } from "sonner";

/**
 * Builds a CSV from rows (keys become column headers) and triggers a download.
 * XC-005: says so once, with the row count ("connector-codes.csv downloaded (12 rows)"),
 * and returns the count.
 */
export function exportCsv(filename: string, rows: Record<string, unknown>[], note?: string): number {
  if (rows.length === 0) return 0;

  const headers = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));

  const escapeCell = (value: unknown): string => {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };

  const lines = [
    headers.map(escapeCell).join(","),
    ...rows.map((row) => headers.map((header) => escapeCell(row[header])).join(",")),
  ];

  const blob = new Blob([lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
  const count = `${rows.length.toLocaleString("en-US")} ${rows.length === 1 ? "row" : "rows"}`;
  toast.success(`${filename} downloaded (${note ? `${count}, ${note}` : count})`);
  return rows.length;
}
