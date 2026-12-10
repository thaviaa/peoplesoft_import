# Prod promotion runbook — ADO 269768

QA passed in Test on 2026-12-10. This promotes the fix and cleanup to **mecknc**.

Two update sets, both Complete in dev and committed in Test:

| # | Update set | Scope | What it does |
|---|---|---|---|
| 1 | MECK - AT - 269768 - Duplicate sys_user records created by PeopleSoft user impor(t) | PeopleSoft Integration | Transform fix (sys_id coalesce, update-only onBefore, names from PeopleSoft) |
| 2 | MECK - AT - 269768 - Duplicate Report | Global | DuplicateUserUtil + Report Source "Entra duplicate users" + visualization |

The cleanup is **not** in an update set. It runs once in prod as a one-time scheduled job.

## Day of go-live (business hours)

### A. Before committing

1. Change request approved per normal change process; link ADO 269768.
2. Baseline: run `diagnostics/confirm_root_cause.js` in prod (Global). Record Employee IDs on 2+ users / blank User ID / no-EMPLID users.
3. Backup: export the PS copies as XML.
   `https://mecknc.service-now.com/sys_user_list.do?sysparm_query=user_nameISEMPTY^u_employee_idISNOTEMPTY`
   → list header menu → Export → XML. Save with the change.
4. Optional rollback copy: export the "Peoplesoft Employee import" transform map with its field maps and scripts (XML).

### B. Commit the update sets

5. Retrieved Update Sets → Retrieve Completed Update Sets from dev.
6. **Update set 1:** Preview → resolve any problems → Commit.
   - In the preview, confirm it does **not** contain the data source record ("Peoplesoft import"). If it does, skip that update
     so prod's connection settings aren't overwritten by dev's.
7. **Update set 2:** Preview → Commit.
8. Config check: run the transform config check used in Test (7/7 PASS), or `diagnostics/dump_transform_maps.js` and compare with dev.
   - Old onBefore order 100 (`4e2c5070…`) inactive; stray onBefore `e3ef5094…` gone.
9. Report check: `gs.info(new DuplicateUserUtil().getEntraDuplicateIds().split(',').length);` returns a number (not 0, no error).
   Open the list URL and the visualization; counts should match.

### C. Nightly import

10. Open Scheduled Data Import **MECK Employee Location Update**: Active = true, Daily 01:00, Run as System Administrator,
    data source Peoplesoft import. Don't create a second schedule.

### D. Cleanup dry run (prod)

11. Run `cleanup/remove_ps_blank_userid_users.js` in Scripts - Background (Global) with `MODE = 'report'`,
    `MAX_USERS = 0` and the 3-pair `MANUAL_MAP` (same sys_ids as dev/Test; the script reports any invalid pair as
    `manualMapInvalid`).
12. Review the output. Compare with Test (102+3 matched, 0 conflict, ~3,045 no references, 21 for review).
    Prod numbers will differ slightly. **Stop if `conflict` > 0 or `manualMapInvalid` > 0** and review first.

### E. Schedule the cleanup (run overnight)

13. **Recommended:** run `servicenow/create_prod_cleanup_job.js` in Scripts - Background (Global, current update set = Default).
    It creates the job below with the cleanup script embedded (execute mode, 3 pairs), so nothing is edited by hand, and
    stops without changes if a pair is invalid in prod, the time is past, or the update set isn't Default.
    Manual alternative: System Definition → Scheduled Jobs → New → Automatically run a script of your choosing,
    created directly in prod, not in an update set.

| Field | Value |
|---|---|
| Name | 1 - 269768 - PS blank User ID cleanup (one-time) |
| Run | Once |
| Time | 21:00 today |
| Run as | System Administrator |
| Active | true |
| Script | cleanup script with `MODE = 'execute'`, `MAX_USERS = 0`, 3-pair `MANUAL_MAP` |

14. Before saving, confirm in the script: `MODE = 'execute'`, `MAX_USERS = 0`, exactly one `MANUAL_MAP` block with 3 pairs.

## Next morning

15. Script Log Statements: search `PS copies` for the cleanup summary. Deleted = matched + no-reference; kept = review count.
16. `confirm_root_cause.js`: blank User ID = the report's review count (21 in Test). Duplicate EMPLIDs drop to the
    Entra-side number.
17. `diagnostics/validate_import_run.js` on the 01:00 run: 0 inserted, 0 errors, no users created, no User ID/Email changes.
18. Transform History on the night's import sets: Errors = 0 on all three maps.
19. Deactivate or delete the one-time cleanup job.
20. Attach before/after counts to ADO 269768; close the change.

## Test environment tidy-up

- Delete or deactivate the test jobs "1 - 269768 …" through "6 - 269768 …" and the old "269768 – PS blank User ID cleanup (one-time)".
- Reactivate **MECK Employee Location Update** in Test if it was turned off for QA.

## Rollback

- Transform: back out update set 1, or re-import the transform map XML from step 4. Re-enabling the old two coalesce
  fields restores prior behaviour (including the defect).
- Cleanup: re-import the user XML from step 3, or restore from System Definition → Deleted Records. Re-pointed references
  are not reversed automatically.
- Report: back out update set 2 (no data impact).

## Follow-ups (separate ADO items)

- Entra-side duplicates (357 users): Identity team, see `docs/entra-duplicates-handoff.md`.
- PeopleSoft feed sends each employee 3 times: PeopleSoft DBA, check `PS_MKSERVICENOW_VW`.
- ~3,064 employees with no PeopleSoft email can't be matched: needs PS email or Entra employeeId.
