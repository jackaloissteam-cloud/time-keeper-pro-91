import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileSpreadsheet, FileText, Laptop, Printer, RotateCcw, Search, Sparkles, Upload, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TimeRangeInput } from "@/components/time-range-input";
import { GithubPrivacyGuide } from "@/components/github-privacy-guide";
import { addSearchToHistory, removeSearchFromHistory, textMatches } from "@/lib/timesheet-search";
import { parseBackup, restoreMissingMonths, type MonthMap } from "@/lib/timesheet-backup";
import { summarizeTimesheetMonths } from "@/lib/timesheet-summaries.functions";
import {
  type Entry,
  type Settings,
  buildMonthEntries,
  calcTotals,
  monthOverview,
  dayLabel,
  defaultSettings,
  entryHours,
  formatEuro,
  formatHours,
  formatMonth,
  isWeekend,
  previousMonth,
  toCsv,
  downloadXlsx,
  downloadPdf,
} from "@/lib/timesheet";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Stundenzettel-Rechner mit 43-Stunden-Regel" },
      {
        name: "description",
        content:
          "Persönlicher monatlicher Stundenzettel mit lokaler Speicherung, 43-Stunden-Abgleich und optionalen KI-Kurzfassungen auf Knopfdruck.",
      },
      { property: "og:title", content: "Stundenzettel-Rechner mit 43-Stunden-Regel" },
      {
        property: "og:description",
        content:
          "Zeiten eintragen, Überstunden ab 43 Stunden berechnen, lokal sichern und auf Knopfdruck kurze KI-Zusammenfassungen erstellen.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Timesheet,
});

const STORAGE_KEY = "vpt-stundenzettel-v2";
const SEARCH_HISTORY_KEY = "vpt-stundenzettel-search-history";

type Stored = { settings: Partial<Settings>; months: MonthMap };

function hasData(entries: Entry[] = []) {
  return entries.some((e) => e.start || e.end || e.note || e.breakMinutes);
}

function Timesheet() {
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [months, setMonths] = useState<MonthMap>({});
  const [entries, setEntries] = useState<Entry[]>([]);
  const [carryOver, setCarryOver] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [search, setSearch] = useState("");
  const [searchHistory, setSearchHistory] = useState<string[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const backupRef = useRef<HTMLInputElement>(null);
  const [backupMessage, setBackupMessage] = useState("");
  const [importing, setImporting] = useState(false);
  const historyTimer = useRef<number | null>(null);

  // Windows/Desktop: Strg+K oder „/“ springt in die Suche, Escape leert sie
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable;
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") {
        ev.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (ev.key === "/" && !typing) {
        ev.preventDefault();
        searchRef.current?.focus();
      } else if (ev.key === "Escape" && target === searchRef.current) {
        setSearch("");
        searchRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Nur lokal laden – keine Daten verlassen dieses Gerät
  useEffect(() => {
    try {
      const history: unknown = JSON.parse(localStorage.getItem(SEARCH_HISTORY_KEY) ?? "[]");
      if (Array.isArray(history)) setSearchHistory(history.filter((term): term is string => typeof term === "string"));
    } catch { /* Beschädigter Suchverlauf beeinflusst keine Monatsdaten. */ }
    let stored: Stored | null = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) stored = JSON.parse(raw) as Stored;
    } catch {
      stored = null;
    }
    const next: Settings = { ...defaultSettings, ...(stored?.settings ?? {}) };
    next.month = defaultSettings.month;
    const map = stored?.months ?? {};
    next.employee = map[next.month]?.employee ?? next.employee ?? "";
    setSettings(next);
    setMonths(map);
    setEntries(buildMonthEntries(next.month, map[next.month]?.entries ?? []));
    setCarryOver(map[next.month]?.carryOverHours ?? 0);
    setLoaded(true);
  }, []);

  const rememberSearch = (query: string) => {
    setSearchHistory((previous) => addSearchToHistory(previous, query));
  };

  useEffect(() => {
    if (!loaded || !search.trim()) return;
    historyTimer.current = window.setTimeout(() => rememberSearch(search), 800);
    return () => { if (historyTimer.current !== null) window.clearTimeout(historyTimer.current); };
  }, [search, loaded]);

  const deleteHistory = (term?: string) => {
    if (historyTimer.current !== null) window.clearTimeout(historyTimer.current);
    if (term === undefined || term === search.trim()) setSearch("");
    setSearchHistory((previous) => term === undefined ? [] : removeSearchFromHistory(previous, term));
  };

  useEffect(() => {
    if (!loaded) return;
    try { localStorage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(searchHistory)); }
    catch { /* Lokaler Speicher ist möglicherweise gesperrt. */ }
  }, [searchHistory, loaded]);

  // Lokal speichern
  useEffect(() => {
    if (!loaded) return;
    const all: MonthMap = {
      ...months,
      [settings.month]: { month: settings.month, employee: settings.employee, entries, carryOverHours: carryOver },
    };
    const payload: Stored = {
      settings: {
        employee: settings.employee,
        baseRate: settings.baseRate,
        overtimeRate: settings.overtimeRate,
        capHours: settings.capHours,
      },
      months: all,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      /* Speicher voll oder gesperrt */
    }
  }, [settings, entries, months, carryOver, loaded]);

  const changeSettings = (patch: Partial<Settings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  };

  const savedMonths = useMemo(() => {
    const keys = new Set(
      Object.values(months)
        .filter((m) => hasData(m.entries) || m.employee)
        .map((m) => m.month),
    );
    if (hasData(entries) || settings.employee) keys.add(settings.month);
    return Array.from(keys).sort().reverse();
  }, [months, entries, settings.month, settings.employee]);

  // Suche über alle gespeicherten Monate: Monatsname, Jahr, Mitarbeiter oder Bemerkung
  // (umlaut-tolerant, damit sie auf jeder Tastatur funktioniert)
  const searchResults = useMemo(() => {
    const q = search.trim();
    if (!q) return [];
    const all: MonthMap = {
      ...months,
      [settings.month]: { month: settings.month, employee: settings.employee, entries, carryOverHours: carryOver },
    };
    return Object.values(all)
      .filter((m) => hasData(m.entries) || m.employee)
      .filter((m) => {
        const haystack = [
          formatMonth(m.month),
          m.month,
          m.employee,
          ...m.entries.map((e) => e.note),
        ].join(" ");
        return textMatches(haystack, q);
      })
      .map((m) => ({
        month: m.month,
        employee: m.employee,
        hours: calcTotals(m.entries, settings).totalHours,
        matchingNotes: m.entries
          .filter((e) => textMatches(e.note, q))
          .map((e) => `${dayLabel(e.date)}: ${e.note}`),
      }))
      .sort((a, b) => b.month.localeCompare(a.month));
  }, [search, months, entries, settings, carryOver]);

  const setMonth = (month: string) => {
    if (!month || month === settings.month) return;
    setMonths((prev) => ({
      ...prev,
      [settings.month]: { month: settings.month, employee: settings.employee, entries, carryOverHours: carryOver },
    }));
    setSettings((prev) => ({ ...prev, month, employee: months[month]?.employee ?? "" }));
    setEntries(buildMonthEntries(month, months[month]?.entries ?? []));
    setCarryOver(months[month]?.carryOverHours ?? 0);
  };

  const prevMonthKey = previousMonth(settings.month);
  const overview = useMemo(() => monthOverview({
    ...months,
    [settings.month]: { entries, carryOverHours: carryOver },
  }, settings), [months, entries, settings, carryOver]);
  useEffect(() => {
    setSummaries({});
    setSummaryError("");
  }, [overview]);
  const currentOverview = overview.find((row) => row.month === settings.month);
  // Ohne manuelle Vorgabe läuft der Saldo automatisch aus dem Vormonat weiter.
  const effectiveCarryOver = currentOverview?.carryOverHours ?? carryOver;
  const totals = useMemo(() => calcTotals(entries, settings, effectiveCarryOver), [entries, settings, effectiveCarryOver]);
  const prevMonthData = overview.find((row) => row.month === prevMonthKey && row.populated) ?? null;
  const yearWorked = overview.reduce((sum, row) => sum + row.workedHours, 0);
  const yearOvertime = overview.reduce((sum, row) => sum + row.overtimeHours, 0);
  const yearPay = overview.reduce((sum, row) => sum + row.totalPay, 0);
  const [transferNotice, setTransferNotice] = useState("");
  const overCap = totals.overtimeHours > 0;
  const [summaries, setSummaries] = useState<Record<string, string>>({});
  const [summaryError, setSummaryError] = useState("");
  const summarize = useServerFn(summarizeTimesheetMonths);
  const summaryMutation = useMutation({
    mutationFn: summarize,
    onSuccess: (result) => {
      if (result.error) {
        setSummaryError(result.error);
        return;
      }
      setSummaries(result.summaries);
      setSummaryError("");
    },
    onError: () => setSummaryError("Die KI-Zusammenfassung konnte nicht erstellt werden. Bitte versuche es später erneut."),
  });

  const update = (id: string, patch: Partial<Entry>) => {
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)));
  };

  const resetMonth = () => {
    if (!confirm("Alle Einträge dieses Monats löschen?")) return;
    setEntries(buildMonthEntries(settings.month));
  };

  const createSummaries = () => {
    const all: MonthMap = {
      ...months,
      [settings.month]: { month: settings.month, employee: settings.employee, entries, carryOverHours: carryOver },
    };
    const payload = overview.filter((row) => row.populated).map((row) => {
      const source = all[row.month];
      return {
        month: row.month,
        entries: (source?.entries ?? [])
          .filter((entry) => entry.start || entry.end || entry.note || entry.breakMinutes)
          .map((entry) => ({
            date: entry.date,
            start: entry.start,
            end: entry.end,
            breakMinutes: entry.breakMinutes,
            note: entry.note.slice(0, 2000),
            hours: entryHours(entry),
          })),
        workedHours: row.workedHours,
        carryOverHours: row.carryOverHours,
        balanceHours: row.balanceHours,
        baseHours: row.baseHours,
        overtimeHours: row.overtimeHours,
        totalPay: row.totalPay,
      };
    });
    if (!payload.length) {
      setSummaryError("Noch keine ausgefüllten Monate zum Zusammenfassen vorhanden.");
      return;
    }
    setSummaryError("");
    summaryMutation.mutate({ data: { months: payload } });
  };

  const exportCsv = () => {
    const blob = new Blob(["﻿" + toCsv(entries, settings, totals)], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Stundenzettel_${settings.month}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportBackup = () => {
    const all: MonthMap = { ...months, [settings.month]: { month: settings.month, employee: settings.employee, entries, carryOverHours: carryOver } };
    const saved = Object.fromEntries(Object.entries(all).filter(([, row]) => hasData(row.entries) || row.employee));
    if (!Object.keys(saved).length) { setBackupMessage("Keine ausgefüllten Stundenzettel zum Sichern vorhanden."); return; }
    const blob = new Blob([JSON.stringify({ format: "stundenzettel-backup", version: 1, months: saved }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Stundenzettel_Sicherung_${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setBackupMessage(`${Object.keys(saved).length} Monate als Sicherungsdatei heruntergeladen.`);
  };

  const importBackup = async (file: File) => {
    setImporting(true);
    setBackupMessage("");
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error("Die Sicherungsdatei ist zu groß (maximal 10 MB).");
      const incoming = parseBackup(await file.text());
      const all: MonthMap = { ...months, [settings.month]: { month: settings.month, employee: settings.employee, entries, carryOverHours: carryOver } };
      const restored = restoreMissingMonths(all, incoming);
      // Write successfully before changing UI state: full/blocked storage must not claim a successful restore.
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ settings, months: restored.months }));
      setMonths(restored.months);
      const current = restored.months[settings.month];
      if (current) {
        setEntries(buildMonthEntries(settings.month, current.entries));
        setSettings((previous) => ({ ...previous, employee: current.employee }));
        setCarryOver(current.carryOverHours ?? 0);
      }
      setBackupMessage(`${restored.imported} Monate wiederhergestellt. ${restored.skipped} bereits vorhandene Monate unverändert behalten.`);
    } catch (error) {
      setBackupMessage(error instanceof Error && error.name === "QuotaExceededError" ? "Der Browserspeicher ist voll. Es wurde nichts importiert." : error instanceof SyntaxError ? "Keine gültige JSON-Sicherungsdatei. Es wurde nichts importiert." : error instanceof Error ? error.message : "Die Sicherung konnte nicht importiert werden.");
    } finally { setImporting(false); }
  };


  return (
    <main className="print-sheet mx-auto max-w-6xl px-4 py-8 md:py-12">

      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
            Stundenzettel
          </p>
          <h1 className="mt-2 text-3xl font-bold text-foreground md:text-4xl">
            {formatMonth(settings.month)}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Bis {formatHours(settings.capHours)} Std. zu {formatEuro(settings.baseRate)}/Std., jede
            weitere Stunde zu {formatEuro(settings.overtimeRate)}/Std.
          </p>
          <p className="no-print mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Laptop className="size-3.5" />
            Lokal gespeichert · KI-Kurzfassung nur auf Knopfdruck.
          </p>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          <GithubPrivacyGuide />
          <Button variant="outline" size="sm" onClick={exportCsv}>
            <Download /> CSV
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => downloadXlsx(entries, settings, totals)}
          >
            <FileSpreadsheet /> Excel
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!loaded}
            aria-label={`PDF für ${formatMonth(settings.month)} herunterladen`}
            onClick={() => downloadPdf(entries, settings, totals, effectiveCarryOver)}
          >
            <FileText /> PDF herunterladen
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer /> Drucken
          </Button>

          <Button variant="ghost" size="sm" onClick={resetMonth}>
            <RotateCcw /> Monat leeren
          </Button>
        </div>
      </header>

      <section className="print-compact mt-6 grid gap-4 rounded-lg border border-border bg-card p-4 shadow-[var(--shadow-raise)] sm:grid-cols-2 lg:grid-cols-6">
        <Field label="Mitarbeiter (optional)">
          <Input
            value={settings.employee}
            onChange={(e) => changeSettings({ employee: e.target.value })}
          />
        </Field>
        <Field label="Monat">
          <Input
            type="month"
            value={settings.month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </Field>
        <Field label="Gespeicherte Monate">
          <select
            value={savedMonths.includes(settings.month) ? settings.month : ""}
            onChange={(e) => setMonth(e.target.value)}
            className="no-print h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-xs focus-visible:border-ring focus-visible:outline-none"
          >
            <option value="" disabled>
              {savedMonths.length ? "Monat wählen" : "Noch keine Daten"}
            </option>
            {savedMonths.map((m) => (
              <option key={m} value={m}>
                {formatMonth(m)}
              </option>
            ))}
          </select>
        </Field>

        <Field label="Basis-Satz (€/Std.)">
          <Input
            type="number"
            step="0.01"
            value={settings.baseRate}
            onChange={(e) => changeSettings({ baseRate: Number(e.target.value) })}
          />
        </Field>
        <Field label="Überstunden-Satz (€/Std.)">
          <Input
            type="number"
            step="0.01"
            value={settings.overtimeRate}
            onChange={(e) => changeSettings({ overtimeRate: Number(e.target.value) })}
          />
        </Field>
        <Field label="Kappungsgrenze (Std.)">
          <Input
            type="number"
            step="0.25"
            value={settings.capHours}
            onChange={(e) => changeSettings({ capHours: Number(e.target.value) })}
          />
        </Field>
      </section>


      <section aria-label="Stundenzettelsuche" className="no-print mt-4 border-b border-border py-4">
        <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Stundenzettel suchen
        </Label>
        <form className="mt-1.5 flex gap-2" onSubmit={(event) => { event.preventDefault(); rememberSearch(search); }}>
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            ref={searchRef}
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onInput={(e) => setSearch(e.currentTarget.value)}
            onBlur={() => rememberSearch(search)}
            placeholder="Monat, Jahr, Mitarbeiter oder Bemerkung, z. B. „September“ oder „HU FED“"
            aria-label="Gespeicherte Stundenzettel durchsuchen"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            enterKeyHint="search"
            className="pl-9 pr-9 text-base md:text-sm [&::-webkit-search-cancel-button]:hidden"
          />
          {search && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => {
                setSearch("");
                searchRef.current?.focus();
              }}
              aria-label="Suche löschen"
              className="absolute right-1.5 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" />
            </Button>
          )}
        </div>
        <Button type="submit" variant="outline" aria-label="Suche ausführen"><Search className="size-4" /></Button>
        </form>
        <p className="mt-2 text-sm text-muted-foreground">
          Suchort: gespeicherte Stundenzettel in diesem Browser auf diesem Gerät. Keine Suche auf anderen Geräten oder in Dateien.
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {savedMonths.length ? `${savedMonths.length} gespeicherte Monate: ${savedMonths.map(formatMonth).join(" · ")}` : "In diesem Browser sind noch keine ausgefüllten Stundenzettel gespeichert."}
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium">Suchverlauf</span>
          {searchHistory.length > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => deleteHistory()} aria-label="Gesamten Suchverlauf leeren"><X className="size-4" /> Verlauf leeren</Button>}
        </div>
        {searchHistory.length === 0 ? <p className="mt-1 text-sm text-muted-foreground">Noch keine Suchanfragen.</p> : (
          <ul className="mt-1 flex flex-wrap gap-2" aria-label="Bisherige Suchanfragen">
            {searchHistory.map((term) => <li key={term} className="flex max-w-full items-center gap-1"><Button type="button" variant="outline" size="sm" className="h-auto min-h-9 whitespace-normal break-words" onClick={() => { setSearch(term); rememberSearch(term); }}>{term}</Button><Button type="button" variant="ghost" size="icon" className="shrink-0" onClick={() => deleteHistory(term)} aria-label={`Suchanfrage „${term}“ löschen`} title={`Suchanfrage „${term}“ löschen`}><X className="size-4" /></Button></li>)}
          </ul>
        )}
        {search.trim() && (
          <div className="mt-3" role="status" aria-live="polite" aria-atomic="true">
          <p className="mb-2 text-sm font-medium">Suche nach „{search.trim()}“: {searchResults.length} Treffer in {savedMonths.length} gespeicherten Monaten.</p>
          <div className="divide-y divide-border rounded-md border border-border">
            {searchResults.length === 0 ? (
              <p className="px-3 py-2 text-sm text-muted-foreground">
                Kein gespeicherter Stundenzettel für „{search.trim()}“ in diesem Browser gefunden. Einträge aus einem anderen Browser, Gerät oder dem Live-Link sind hier nicht verfügbar.
              </p>
            ) : (
              searchResults.map((r) => (
                <Button
                  key={r.month}
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    rememberSearch(search);
                    setMonth(r.month);
                    setSearch("");
                  }}
                  className="flex h-auto w-full flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 whitespace-normal px-3 py-2.5 text-left text-sm"
                >
                  <span className="font-medium">
                    {formatMonth(r.month)}
                    {r.employee ? ` – ${r.employee}` : ""}
                  </span>
                  <span className="tabular text-muted-foreground">
                    {formatHours(r.hours)} Std.
                  </span>
                  <span className="w-full text-xs font-normal text-muted-foreground">Speicherort: dieser Browser auf diesem Gerät</span>
                  {r.matchingNotes.length > 0 && (
                    <span className="w-full truncate text-xs text-muted-foreground">
                      {r.matchingNotes.slice(0, 2).join(" · ")}
                    </span>
                  )}
                </Button>
              ))
            )}
          </div>
          </div>
        )}
        <div className="mt-4 border-t border-border pt-3">
          <p className="text-sm font-medium">Sicherung &amp; Wiederherstellung</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={!loaded || importing} onClick={exportBackup}><Download /> Sicherung speichern</Button>
            <Button type="button" variant="outline" size="sm" disabled={!loaded || importing} onClick={() => backupRef.current?.click()}><Upload /> {importing ? "Wiederherstellen …" : "Sicherung importieren"}</Button>
            <input ref={backupRef} type="file" accept=".json,application/json" className="hidden" aria-label="Stundenzettel-Sicherungsdatei" onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; if (file) void importBackup(file); }} />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">JSON-Sicherungsdatei · Vorhandene ausgefüllte Monate bleiben unverändert. PDF- und Excel-Dateien sind keine Sicherungsdateien.</p>
          {backupMessage && <p role="status" className="mt-2 text-sm">{backupMessage}</p>}
        </div>
      </section>

      {/* Kompakte Kartenansicht fürs Handy: ein Zeitfeld statt zwei */}
      <section className="mt-4 space-y-2 md:hidden">
        <p className="px-1 text-xs text-muted-foreground">
          Zeit eintippen wie 7-15 oder 7:30-15. Keine Bindestrich-Taste? Einfach das „–“ rechts
          antippen.
        </p>
        {entries.map((entry) => {
          const hours = entryHours(entry);
          const weekend = isWeekend(entry.date);
          const filled = Boolean(entry.start || entry.end || entry.note || entry.breakMinutes);
          return (
            <div
              key={entry.id}
              className={`rounded-lg border border-border p-3 shadow-[var(--shadow-raise)] ${
                weekend ? "bg-muted/70" : "bg-card"
              }`}
            >
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                <span className="tabular text-sm font-semibold">{dayLabel(entry.date)}</span>
                <div className="flex items-center gap-2">
                  <span className="tabular text-sm font-medium">
                    {hours === null ? "–" : `${formatHours(hours)} Std.`}
                  </span>
                  <button
                    type="button"
                    disabled={!filled}
                    onClick={() =>
                      update(entry.id, { start: "", end: "", breakMinutes: 0, note: "" })
                    }
                    title={`Eintrag ${dayLabel(entry.date)} löschen`}
                    aria-label={`Eintrag ${dayLabel(entry.date)} löschen`}
                    className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
                  >
                    <X className="size-4" />
                  </button>
                </div>
              </div>
              <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                <TimeRangeInput
                  entry={entry}
                  onCommit={(start, end) => update(entry.id, { start, end })}
                />
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  Pause
                  <Input
                    type="number"
                    inputMode="numeric"
                    value={entry.breakMinutes ? String(entry.breakMinutes) : ""}
                    placeholder="0"
                    onChange={(e) =>
                      update(entry.id, { breakMinutes: Number(e.target.value) || 0 })
                    }
                    className="h-11 w-16 px-2 text-center"
                  />
                </label>
              </div>
              <Input
                value={entry.note}
                onChange={(e) => update(entry.id, { note: e.target.value })}
                placeholder="Tour / Bemerkung"
                className="mt-2 h-9"
              />
            </div>
          );
        })}
      </section>

      <section className="mt-6 hidden overflow-x-auto rounded-lg border border-border bg-card shadow-[var(--shadow-sheet)] md:block">
        <table className="w-full min-w-[860px] border-collapse text-sm">
          <thead>
            <tr className="bg-primary text-primary-foreground">
              {["Tag", "Beginn", "Ende", "Pause (Min)", "Arbeitszeit", "Tour / Bemerkung"].map(
                (h) => (
                  <th
                    key={h}
                    className="px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wider"
                  >
                    {h}
                  </th>
                ),
              )}
              <th className="no-print w-10 px-2 py-2.5" aria-label="Zeile leeren" />
            </tr>
          </thead>
          <tbody>
            {entries.map((entry) => {
              const hours = entryHours(entry);
              const weekend = isWeekend(entry.date);
              const filled = Boolean(entry.start || entry.end || entry.note || entry.breakMinutes);
              return (
                <tr
                  key={entry.id}
                  className={`border-t border-border ${weekend ? "bg-muted/70" : "even:bg-muted/40"}`}
                >
                  <td className="tabular whitespace-nowrap px-3 py-1.5 font-medium">
                    {dayLabel(entry.date)}
                  </td>
                  <td className="px-2 py-1.5">
                    <CellInput
                      type="time"
                      value={entry.start}
                      onChange={(v) => update(entry.id, { start: v })}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <CellInput
                      type="time"
                      value={entry.end}
                      onChange={(v) => update(entry.id, { end: v })}
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <CellInput
                      type="number"
                      value={entry.breakMinutes ? String(entry.breakMinutes) : ""}
                      placeholder="0"
                      onChange={(v) => update(entry.id, { breakMinutes: Number(v) || 0 })}
                    />
                  </td>
                  <td className="tabular px-3 py-1.5 text-right font-medium">
                    {hours === null ? "–" : formatHours(hours)}
                  </td>
                  <td className="px-2 py-1.5">
                    <CellInput
                      value={entry.note}
                      onChange={(v) => update(entry.id, { note: v })}
                      placeholder="z. B. HU FED RADEV HU"
                    />
                  </td>
                  <td className="no-print px-1 py-1.5 text-center">
                    <button
                      type="button"
                      disabled={!filled}
                      onClick={() =>
                        update(entry.id, { start: "", end: "", breakMinutes: 0, note: "" })
                      }
                      title={`Eintrag ${dayLabel(entry.date)} löschen`}
                      aria-label={`Eintrag ${dayLabel(entry.date)} löschen`}
                      className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive disabled:opacity-25 disabled:hover:bg-transparent disabled:hover:text-muted-foreground"
                    >
                      <X className="size-4" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-primary/30 bg-secondary">
              <td colSpan={4} className="px-3 py-3 text-right text-sm font-semibold">
                Gesamtstunden
                {(effectiveCarryOver !== 0 || totals.balanceHours !== 0) && (
                  <span className="block text-xs font-normal text-muted-foreground">
                    Übertrag hinein: {formatHours(effectiveCarryOver)} Std. · Saldo am Monatsende: {formatHours(totals.balanceHours)} Std.
                  </span>
                )}
              </td>
              <td className="tabular px-3 py-3 text-right text-base font-bold">
                {formatHours(totals.totalHours)}
              </td>
              <td colSpan={2} className="px-3 py-3 text-sm">
                {overCap ? (
                  <span className="font-medium text-warning-foreground">
                    {formatHours(totals.overtimeHours)} Std. zu 12 €
                  </span>
                ) : (
                  <span className="text-muted-foreground">
                    Noch {formatHours(totals.remainingToCap)} Std. bis zur Grenze
                  </span>
                )}
              </td>
            </tr>
          </tfoot>
        </table>
      </section>


      <section className="mt-8 grid gap-4 md:grid-cols-3">
        <SummaryCard
          label={`Basis-Stunden (bis ${formatHours(settings.capHours)})`}
          hours={totals.baseHours}
          amount={totals.basePay}
        />
        <SummaryCard
          label="Überstunden"
          hours={totals.overtimeHours}
          amount={totals.overtimePay}
          accent={overCap}
        />
        <div className="rounded-lg border-2 border-primary bg-primary p-5 text-primary-foreground shadow-[var(--shadow-sheet)]">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] opacity-80">
            Gesamtsumme
          </p>
          <p className="tabular mt-3 text-3xl font-bold">{formatEuro(totals.totalPay)}</p>
          <p className="mt-2 text-sm opacity-80">
            {formatHours(totals.totalHours)} Std. gesamt
          </p>
        </div>
      </section>

      <section aria-label="Vormonat und laufender Saldo" className="print-compact mt-4 rounded-lg border border-border bg-card p-4 shadow-[var(--shadow-raise)]">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              Vormonat: {formatMonth(prevMonthKey)}
            </p>
            {prevMonthData ? (
              <p className="mt-1 text-sm text-foreground">
                <span className="tabular font-semibold">{formatHours(prevMonthData.totalHours)} Std.</span> gearbeitet
                · <span className="tabular">{formatHours(prevMonthData.overtimeHours)} Std. Überstunden</span>
                · <span className="tabular">Saldo {formatHours(prevMonthData.balanceHours)} Std.</span>
                · <span className="tabular">{formatEuro(prevMonthData.totalPay)}</span>
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                Kein ausgefüllter Stundenzettel für den Vormonat in diesem Browser gespeichert.
              </p>
            )}
          </div>
          <div className="no-print flex flex-wrap items-end gap-2">
            <Field label="Übertrag hinein (Std., ±)">
              <CarryOverInput value={effectiveCarryOver} onChange={setCarryOver} />
            </Field>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Vorzeichen des Übertrags wechseln"
              title="Übertrag zwischen Plus und Minus wechseln"
              onClick={() => setCarryOver(-effectiveCarryOver)}
              className="size-9 text-lg"
            >±</Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!prevMonthData}
              onClick={() => setCarryOver(prevMonthData?.balanceHours ?? 0)}
            >
              Saldo aus Vormonat übernehmen
            </Button>
          </div>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div><dt className="text-muted-foreground">Gearbeitet</dt><dd className="tabular mt-1 font-semibold">{formatHours(totals.totalHours)} Std.</dd></div>
          <div><dt className="text-muted-foreground">Übertrag hinein</dt><dd className="tabular mt-1 font-semibold">{formatHours(effectiveCarryOver)} Std.</dd></div>
          <div><dt className="text-muted-foreground">Überstunden zu 12 €</dt><dd className="tabular mt-1 font-semibold">{formatHours(totals.overtimeHours)} Std.</dd></div>
          <div><dt className="text-muted-foreground">Saldo am Monatsende</dt><dd className="tabular mt-1 font-semibold">{formatHours(totals.balanceHours)} Std.</dd></div>
        </dl>
        <p className="mt-3 text-sm text-muted-foreground">
          Saldo = Übertrag hinein + gearbeitete Stunden − {formatHours(settings.capHours)} Std. Minusstunden werden zuerst ausgeglichen. Nur tatsächlich gearbeitete Stunden werden ausgezahlt; der Übertrag wird nicht erneut vergütet. Leere Monate erzeugen kein Minus.
        </p>
      </section>

      <section aria-label="Jahresübersicht mit Überstunden" className="no-print mt-8 border-t border-border pt-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">Vormonate und laufender Saldo · {settings.month.slice(0, 4)}</h2>
            <p className="mt-1 text-sm text-muted-foreground">Die KI fasst ausgefüllte Monate kurz zusammen; die berechneten Stundenwerte bleiben maßgeblich.</p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={summaryMutation.isPending || !overview.some((row) => row.populated)}
            onClick={createSummaries}
          >
            <Sparkles /> {summaryMutation.isPending ? "Zusammenfassen …" : Object.keys(summaries).length ? "Neu zusammenfassen" : "KI-Kurzfassung"}
          </Button>
        </div>
        {summaryError && <p role="alert" className="mt-3 text-sm text-destructive">{summaryError}</p>}
        <div className="mt-4 divide-y divide-border md:hidden">
          {overview.map((row) => (
            <div key={row.month} className="py-4">
              <h3 className="font-semibold">{formatMonth(row.month)}</h3>
              {row.populated ? <>
                <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                  {([
                    ["Geleistet", `${formatHours(row.workedHours)} Std.`],
                    ["Übertrag hinein", `${formatHours(row.carryOverHours)} Std.`],
                    ["Saldo am Monatsende", `${formatHours(row.balanceHours)} Std.`],
                    ["Basis", `${formatHours(row.baseHours)} Std.`],
                    ["Überstunden", `${formatHours(row.overtimeHours)} Std.`],
                    ["Auszahlung", formatEuro(row.totalPay)],
                  ]).map(([label, value]) => (
                    <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="tabular mt-1 font-medium">{value}</dd></div>
                  ))}
                </dl>
                {row.month < settings.month && <Button variant="outline" className="mt-3 min-h-11"
                  aria-label={`Saldo aus ${formatMonth(row.month)} übernehmen`}
                  onClick={() => {
                    setCarryOver(row.balanceHours);
                    setTransferNotice(`Saldo von ${formatHours(row.balanceHours)} Std. aus ${formatMonth(row.month)} übernommen. Der bisherige Übertrag wurde ersetzt.`);
                  }}
                >Saldo übernehmen</Button>}
                {summaries[row.month] && (
                  <p className="mt-3 rounded-md bg-secondary/60 p-3 text-sm">
                    <span className="font-medium">KI-Kurzfassung:</span> {summaries[row.month]}
                  </p>
                )}
              </> : <p className="mt-1 text-sm text-muted-foreground">–</p>}
            </div>
          ))}
          <div className="py-4 text-sm font-semibold">
            <h3>Jahr {settings.month.slice(0, 4)}</h3>
            <dl className="mt-3 space-y-2">
              <div className="flex justify-between gap-2"><dt>Geleistet</dt><dd className="tabular">{formatHours(yearWorked)} Std.</dd></div>
              <div className="flex justify-between gap-2"><dt>Überstunden</dt><dd className="tabular">{formatHours(yearOvertime)} Std.</dd></div>
              <div className="flex justify-between gap-2"><dt>Auszahlung</dt><dd className="tabular">{formatEuro(yearPay)}</dd></div>
            </dl>
          </div>
        </div>
        <div className="mt-4 hidden overflow-x-auto md:block">
          <table className="w-full min-w-[760px] border-collapse text-sm tabular">
            <thead className="bg-secondary text-secondary-foreground">
              <tr>{["Monat", "Ist (Std.)", "Übertrag hinein (±)", "Saldo Ende (±)", "Basis (Std.)", "Überstunden", "Auszahlung", ""].map((label) => (
                <th key={label} className="px-3 py-3 text-left font-semibold">{label}</th>
              ))}</tr>
            </thead>
            <tbody>{overview.map((row) => (
              <Fragment key={row.month}>
                <tr className={`border-b border-border ${row.month === settings.month ? "bg-secondary" : ""}`}>
                  <td className="px-3 py-2 font-medium">{formatMonth(row.month)}</td>
                  {[row.workedHours, row.carryOverHours, row.balanceHours, row.baseHours, row.overtimeHours].map((value, index) => (
                    <td key={index} className="px-3 py-2 text-right">{row.populated ? formatHours(value) : "–"}</td>
                  ))}
                  <td className="px-3 py-2 text-right">{row.populated ? formatEuro(row.totalPay) : "–"}</td>
                  <td className="px-3 py-2">
                    {row.populated && row.month < settings.month && (
                      <Button variant="outline" size="sm"
                        aria-label={`Saldo aus ${formatMonth(row.month)} übernehmen`}
                        onClick={() => {
                          setCarryOver(row.balanceHours);
                          setTransferNotice(`Saldo von ${formatHours(row.balanceHours)} Std. aus ${formatMonth(row.month)} übernommen. Der bisherige Übertrag wurde ersetzt.`);
                        }}
                      >Übernehmen</Button>
                    )}
                  </td>
                </tr>
                {summaries[row.month] && (
                  <tr className="border-b border-border bg-secondary/40">
                    <td colSpan={8} className="px-3 py-3 text-sm font-normal">
                      <span className="font-medium">KI-Kurzfassung:</span> {summaries[row.month]}
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}</tbody>
            <tfoot className="bg-secondary font-semibold">
              <tr><td className="px-3 py-3">Jahr</td><td className="px-3 py-3 text-right">{formatHours(yearWorked)}</td>
                <td colSpan={3} /><td className="px-3 py-3 text-right">{formatHours(yearOvertime)}</td>
                <td className="px-3 py-3 text-right">{formatEuro(yearPay)}</td><td /></tr>
            </tfoot>
          </table>
        </div>
        {transferNotice && <p role="status" className="mt-3 text-sm text-foreground">{transferNotice}</p>}
      </section>

      <p className="mt-6 text-xs text-muted-foreground">
        Eingaben werden automatisch nur in diesem Browser gespeichert. Für eine KI-Kurzfassung werden die ausgefüllten Monatsdaten erst auf Knopfdruck an den Lovable AI Gateway übermittelt.
        Schichten über Mitternacht (z. B. 22:00 – 05:00) werden korrekt berechnet.
      </p>
    </main>
  );
}

function CarryOverInput({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState(value ? String(value) : "");
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(value ? String(value) : "");
  }, [value]);

  const normalize = (text: string) => {
    const parsed = Number(text.replace(",", "."));
    const next = text.trim() && Number.isFinite(parsed) ? parsed : 0;
    onChange(next);
    setDraft(next ? String(next) : "");
  };

  return (
    <Input
      type="text"
      inputMode="decimal"
      value={draft}
      placeholder="0 = automatisch"
      aria-label="Plus- oder Minusübertrag aus Vormonaten in Stunden"
      onFocus={() => { focused.current = true; }}
      onChange={(event) => {
        const text = event.target.value;
        if (text !== "" && text !== "-" && !/^-?(?:\d+(?:[.,]\d*)?|[.,]\d*)$/.test(text)) return;
        setDraft(text);
        if (text === "") { onChange(0); return; }
        // „-“ und „-5,“ bleiben als Tipp-Zwischenstand erhalten.
        if (text === "-" || /[.,-]$/.test(text)) return;
        const parsed = Number(text.replace(",", "."));
        if (Number.isFinite(parsed)) onChange(parsed);
      }}
      onBlur={(event) => { focused.current = false; normalize(event.target.value); }}
      className="w-36"
    />
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </Label>
      {children}
    </div>
  );
}

function CellInput({
  value,
  onChange,
  type = "text",
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  type?: string;
  placeholder?: string;
}) {
  return (
    <Input
      type={type}
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onInput={(e) => onChange((e.target as HTMLInputElement).value)}
      onBlur={(e) => onChange(e.target.value)}
      className="h-8 border-transparent bg-transparent px-2 shadow-none focus-visible:border-input focus-visible:bg-background"
    />
  );
}

function SummaryCard({
  label,
  hours,
  amount,
  accent,
}: {
  label: string;
  hours: number;
  amount: number;
  accent?: boolean;
}) {
  return (
    <div
      className={`rounded-lg border bg-card p-5 shadow-[var(--shadow-raise)] ${
        accent ? "border-accent" : "border-border"
      }`}
    >
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
        {label}
      </p>
      <p className="tabular mt-3 text-2xl font-bold text-foreground">{formatEuro(amount)}</p>
      <p className="tabular mt-1 text-sm text-muted-foreground">{formatHours(hours)} Std.</p>
    </div>
  );
}
