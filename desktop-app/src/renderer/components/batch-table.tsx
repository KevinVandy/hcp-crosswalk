import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

export type Column<T> = {
  label: string;
  value: (row: T) => string | number | undefined;
  numeric?: boolean;
  hidden?: boolean;
  render?: (row: T) => ReactNode;
  copyValue?: (row: T) => string | undefined;
};
type Rule = { text?: string; min?: string; max?: string };
export async function copyBatch(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success("Copied to clipboard");
  } catch {
    toast.error("Clipboard unavailable. Select the text to copy it manually.");
  }
}

export function BatchTable<T>({
  columns,
  rows,
  rowKey,
  tools,
  selected,
  initialSize = 25,
  orderLabel = "Restore original order",
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  tools?: (row: T) => ReactNode;
  selected?: string;
  initialSize?: number;
  orderLabel?: string;
}) {
  const [rules, setRules] = useState<Record<number, Rule>>({});
  const [sort, setSort] = useState<{ index: number; desc: boolean }>();
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(initialSize);
  const [hidden, setHidden] = useState(
    () => new Set(columns.flatMap((c, i) => (c.hidden ? [i] : []))),
  );
  const indices = columns.map((_, i) => i).filter((i) => !hidden.has(i));
  const filtered = useMemo(() => {
    const filters = Object.entries(rules).filter(
      ([, r]) => r.text || r.min || r.max,
    );
    const data = rows.filter((row) =>
      filters.every(([i, rule]) => {
        const value = columns[+i].value(row);
        if (value == null) return false;
        return (
          (!rule.text ||
            String(value)
              .toLowerCase()
              .includes(rule.text.toLowerCase().trim())) &&
          (!rule.min || +value >= +rule.min) &&
          (!rule.max || +value <= +rule.max)
        );
      }),
    );
    if (sort) {
      const field = columns[sort.index];
      data.sort((a, b) => {
        const x = field.value(a),
          y = field.value(b);
        if (x == null || y == null) return x == null ? (y == null ? 0 : 1) : -1;
        const order = field.numeric
          ? Number(x) - Number(y)
          : String(x).localeCompare(String(y), undefined, { numeric: true });
        return sort.desc ? -order : order;
      });
    }
    return data;
  }, [rows, columns, rules, sort]);
  const pages = Math.max(1, Math.ceil(filtered.length / size)),
    current = Math.min(page, pages - 1),
    start = current * size;
  function filter(i: number, part: Rule) {
    setRules({ ...rules, [i]: { ...rules[i], ...part } });
    setPage(0);
  }
  function copy() {
    const clean = (v: string | number | undefined) =>
      String(v ?? "")
        .replace(/[\r\n\t]+/g, " ")
        .replace(/^[=+@-]/, "'$&");
    void copyBatch(
      [
        indices.map((i) => clean(columns[i].label)).join("\t"),
        ...filtered.map((row) =>
          indices
            .map((i) =>
              clean(columns[i].copyValue?.(row) ?? columns[i].value(row)),
            )
            .join("\t"),
        ),
      ].join("\r\n"),
    );
  }
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <strong className="mr-auto tabular-nums">
          {filtered.length ? start + 1 : 0}–
          {Math.min(start + size, filtered.length)} of{" "}
          {filtered.length.toLocaleString()}{" "}
          {filtered.length !== rows.length
            ? "filtered from " + rows.length.toLocaleString()
            : ""}
        </strong>
        <Button
          variant="outline"
          size="sm"
          onClick={copy}
          disabled={!filtered.length}
        >
          Copy filtered table
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setRules({});
            setPage(0);
          }}
        >
          Reset filters
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setSort(undefined);
            setPage(0);
          }}
        >
          {orderLabel}
        </Button>
      </div>
      <details className="text-xs">
        <summary className="cursor-pointer font-medium text-primary">
          Columns · {indices.length} of {columns.length}
        </summary>
        <div className="mt-2 grid grid-cols-2 gap-2 rounded-lg border p-3 md:grid-cols-3 xl:grid-cols-4">
          {columns.map((col, i) => (
            <label key={i} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={!hidden.has(i)}
                disabled={indices.length === 1 && !hidden.has(i)}
                onChange={() => {
                  const next = new Set(hidden);
                  if (next.has(i)) next.delete(i);
                  else {
                    next.add(i);
                    setRules({ ...rules, [i]: {} });
                    if (sort?.index === i) setSort(undefined);
                  }
                  setHidden(next);
                  setPage(0);
                }}
              />
              {col.label}
            </label>
          ))}
        </div>
      </details>
      <div className="max-h-[60vh] overflow-auto rounded-lg border bg-card">
        <table className="w-full border-separate border-spacing-0 text-left text-xs tabular-nums">
          <thead className="sticky top-0 z-10 bg-muted">
            <tr>
              <th className="border-b px-3">#</th>
              {tools && <th className="border-b px-2">Details</th>}
              {indices.map((i) => {
                const col = columns[i],
                  rule = rules[i] ?? {};
                return (
                  <th
                    className="min-w-32 border-b px-2 py-2 align-bottom"
                    key={i}
                    aria-sort={
                      sort?.index === i
                        ? sort.desc
                          ? "descending"
                          : "ascending"
                        : "none"
                    }
                  >
                    <div
                      className="min-w-28 resize-x overflow-auto"
                      style={{
                        width: col.numeric
                          ? 128
                          : col.label.toLowerCase().includes("name")
                            ? 190
                            : 142,
                      }}
                    >
                      <button
                        className="mb-2 w-full cursor-pointer text-left font-semibold hover:underline"
                        onClick={() => {
                          setSort({
                            index: i,
                            desc: sort?.index === i && !sort.desc,
                          });
                          setPage(0);
                        }}
                      >
                        {col.label}{" "}
                        {sort?.index === i ? (sort.desc ? "↓" : "↑") : "↕"}
                      </button>
                      {col.numeric ? (
                        <div className="flex gap-1">
                          {(["min", "max"] as const).map((k) => (
                            <Input
                              key={k}
                              type="number"
                              step="any"
                              aria-label={col.label + " " + k}
                              placeholder={k}
                              className="h-7 min-w-0 bg-card px-1 text-xs font-normal"
                              value={rule[k] ?? ""}
                              onChange={(e) =>
                                filter(i, { [k]: e.target.value })
                              }
                            />
                          ))}
                        </div>
                      ) : (
                        <Input
                          aria-label={"Filter " + col.label}
                          value={rule.text ?? ""}
                          placeholder="Filter"
                          className="h-7 bg-card px-2 text-xs font-normal"
                          onChange={(e) => filter(i, { text: e.target.value })}
                        />
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {filtered.slice(start, start + size).map((row, n) => (
              <tr
                key={rowKey(row)}
                className={
                  selected === rowKey(row)
                    ? "bg-sky-100 dark:bg-sky-950"
                    : "hover:bg-muted/50"
                }
              >
                <td className="border-b px-3 text-muted-foreground">
                  {start + n + 1}
                </td>
                {tools && <td className="border-b p-2">{tools(row)}</td>}
                {indices.map((i) => (
                  <td
                    key={i}
                    className="max-w-72 border-b px-2 py-2 select-text [overflow-wrap:anywhere]"
                  >
                    {columns[i].render?.(row) ?? columns[i].value(row) ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {!filtered.length && (
          <p className="p-6 text-center text-sm text-muted-foreground">
            No rows to display.
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-3 text-xs">
        <label>
          Rows{" "}
          <select
            className="rounded border bg-card p-1"
            value={size}
            onChange={(e) => {
              setSize(+e.target.value);
              setPage(0);
            }}
          >
            {[5, 25, 50, 100].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <Button
          variant="outline"
          size="sm"
          disabled={!current}
          onClick={() => setPage(current - 1)}
        >
          Previous
        </Button>
        Page {current + 1} of {pages}
        <Button
          variant="outline"
          size="sm"
          disabled={current + 1 >= pages}
          onClick={() => setPage(current + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
