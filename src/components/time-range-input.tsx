import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dayLabel, formatTimeRange, hasTimeSeparator, isFinalTimeRange, parseTimeRange, type Entry } from "@/lib/timesheet";

export function TimeRangeInput({ entry, onCommit }: {
  entry: Entry;
  onCommit: (start: string, end: string) => void;
}) {
  const [draft, setDraft] = useState(() => formatTimeRange(entry));
  const [invalid, setInvalid] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const editing = useRef(false);
  const valueRef = useRef(draft);

  useEffect(() => {
    // Saving a complete range must not rewrite the text under the user's cursor.
    if (!editing.current || (!entry.start && !entry.end)) {
      const next = formatTimeRange(entry);
      valueRef.current = next;
      setDraft(next);
    }
  }, [entry.start, entry.end]);

  const write = (value: string) => {
    valueRef.current = value;
    setDraft(value);
    setInvalid(false);
  };

  const commit = (value: string) => {
    if (!value.trim()) { onCommit("", ""); return; }
    const parsed = parseTimeRange(value);
    if (!parsed) { setInvalid(true); return; }
    onCommit(parsed.start, parsed.end);
    write(`${parsed.start}–${parsed.end}`);
  };

  const focusAt = (position: number) => {
    // Synchronous focus keeps the iPhone keyboard open within the user gesture.
    const node = input.current;
    if (!node) return;
    node.value = valueRef.current;
    node.focus({ preventScroll: true });
    node.setSelectionRange(position, position);
  };

  const clear = () => {
    write("");
    onCommit("", "");
    focusAt(0);
  };

  const separate = () => {
    const value = input.current?.value ?? valueRef.current;
    if (!hasTimeSeparator(value)) write(`${value}-`);
    focusAt(valueRef.current.length);
  };

  return (
    <div className="min-w-0 space-y-1.5">
      <Input
        ref={input}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="done"
        value={draft}
        placeholder="8.00-16.00"
        aria-label={`Arbeitszeit ${dayLabel(entry.date)}`}
        aria-invalid={invalid}
        onFocus={() => { editing.current = true; }}
        onChange={(event) => {
          const value = event.currentTarget.value;
          write(value);
          if (!value.trim()) onCommit("", "");
          else if (isFinalTimeRange(value)) {
            const parsed = parseTimeRange(value);
            if (parsed) onCommit(parsed.start, parsed.end);
          }
        }}
        onBlur={() => {
          editing.current = false;
          commit(valueRef.current);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); input.current?.blur(); }
        }}
        className="h-11 min-w-0"
      />
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="icon"
          onPointerDown={(event) => { event.preventDefault(); separate(); }}
          onClick={(event) => { if (event.detail === 0) separate(); }}
          title="Trennzeichen einfügen"
          aria-label={`Trennzeichen für Arbeitszeit ${dayLabel(entry.date)} einfügen`}
          className="size-11 shrink-0 text-xl"
        >–</Button>
        <Button type="button" variant="ghost" size="icon" disabled={!draft}
          onPointerDown={(event) => { event.preventDefault(); clear(); }}
          onClick={(event) => { if (event.detail === 0) clear(); }}
          title="Zeit löschen"
          aria-label={`Arbeitszeit ${dayLabel(entry.date)} löschen`}
          className="size-11 shrink-0 text-muted-foreground"
        ><X /></Button>
      </div>
    </div>
  );
}