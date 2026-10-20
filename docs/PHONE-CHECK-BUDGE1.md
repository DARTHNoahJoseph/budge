# Budge 2 — Import from Budge 1 phone check

| # | Do | Expect |
|---|---|---|
| 1 | In Budge 1: Settings → Export my board; save the file where the phone's Files app can reach it | A `.json` file |
| 2 | Budge 2: Settings → Import from Budge 1 → pick that file | An alert with the counts (folders, spaces, schedules, days of daily log) and Import |
| 3 | Import | "Imported N folders from Budge 1." with Undo |
| 4 | Look around | Your ideas are folders (notes as lines, their log under "Log"); Budge 1 spaces are matched or made; a monthly schedule is set for its next date (the alert listed it); "Budge 1 daily log" on Home, oldest day first |
| 5 | Undo on the toast | Everything the import added is gone |
| 6 | Import the same file again (it all comes back), then import it once more | The second time: "Everything in this file is already here." and nothing changes |
| 7 | In Budge 1 add one idea, export again, import that newer file | Only the new idea arrives, in the same Space as before |
