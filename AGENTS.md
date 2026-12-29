<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- Keep timesheet search matching and history ordering in the browser-safe `src/lib/timesheet-search.ts` module so their behavior can be tested independently of the page.
- Validate JSON backup files and merge only missing or empty months in `src/lib/timesheet-backup.ts` so restoration never silently overwrites populated local timesheets; backups include months, not search history, and do not change current rates.
- Keep GitHub visibility guidance in a read-only help dialog; repository settings and published-app access are separate and must not be changed by opening help.
- Use the native HTML dialog for GitHub help to avoid introducing a new Radix optimizer dependency into an already running preview.
- Keep mobile time-range editing in `src/components/time-range-input.tsx`, preserving focused drafts and using synchronous pointer actions so iPhone input is not rewritten or blurred by its tools.
- Keep annual overview calculations in the browser-safe timesheet library and separate worked hours from carry-in hours to avoid counting transfers as newly worked time.
- Keep signed carry-in editing in a focused local draft so incomplete minus and decimal input is not replaced by calculated values.
- Keep AI month summaries in a narrow server function that receives only populated months without employee names; calculated totals remain authoritative and the AI only phrases the summary.
