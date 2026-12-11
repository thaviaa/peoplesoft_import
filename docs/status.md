# Status / Handoff — ADO 269768

_Last updated: 2026-10-28_

## Done
- Root cause confirmed: AND-coalesce on `u_emplid` + `u_emailid` ([root-cause-analysis.md](root-cause-analysis.md)).
- Dev baseline: 224 dup employee IDs, 3,134 PS users with blank User ID, 848 active users with no employee ID.
- Design agreed: Entra owns User ID + Email and creates users; PeopleSoft is update-only and owns names (preferred first), employee ID, location, building, department, business unit.
- Update set **MECK - AT - 269768 - Duplicate sys_user records created by PeopleSoft user import** (meckncdev, scope `x_meug_peoplesof_0`) contains:
  - sys_id scripted coalesce field map `f34f5810c3185f1457c46625990131bb`
  - `u_emplid → u_employee_id` coalesce off (`b26fbdab…`)
  - `u_emailid → user_name` field map deleted (`cd920dbe…`)
  - Name source script (`07e24dfe…`)
  - onBefore 90 update-only (`4103ecd8…`)
  - Old onBefore 100 deactivated (`4e2c5070…`)
  - Stray onBefore 100 with pasted coalesce code deleted (`e3ef5094…`)
- Update set reviewed: 7 records, all match the build guide.

## Cleanup report (dev, 2026-10-29)
3,134 PS copies (blank User ID): 41 matched to Entra user by email; 3,065 unmatched with no references (delete); 28 unmatched with references (review).
Unmatched reasons: 3,044 no email in PeopleSoft, 49 EMPLID not in import set.
Every copy had an auto-created `cmn_notif_device`; now treated as owned by the user and deleted with it.
Review of the 28: 6 share the EMPLID with an Entra user (now auto-matched); Demetrius Holmes, Chadwick Webster, Yolanda Brown confirmed and added to `MANUAL_MAP`; 19 are different people / no Entra account and are kept.
Follow-up: 3,044 PeopleSoft rows have no email, so the import can't match those people to Entra users. Needs PeopleSoft to send email or Entra to stamp employee ID.

Final report before execute (dev, 2026-10-29 10:29): 92 matched (merge), 3,023 unmatched no refs (delete), 19 unmatched with refs (keep), 0 conflicts.

Test batch executed (dev, 2026-10-29 10:34, MAX_USERS=25): 25 users deleted, 29 owned records deleted, references re-pointed (task.opened_by, asmt_assessment_instance.user). Includes merges for Tiffany Gates, Victoria Hafele, Kelsey Brooks, Stephanie Johnson.

Full cleanup executed (dev, 2026-10-29, finished 11:49 ET): 3,090 users deleted (88 merged into Entra users + 3,002 unreferenced), 606 references re-pointed, 3 employee IDs copied (manual pairs), 3,163 owned records deleted. 19 kept by design (different person / no Entra account).
Next in dev: confirm 19 remain, re-run confirm_root_cause.js, run the import again and validate_import_run.js.

Post-cleanup confirm_root_cause.js (dev, 11:52 ET): Employee IDs on 2+ users 137 (was 224); blank User ID 19 (was 3,134); active users with no Employee ID 845 (was 848).
Remaining 137 duplicate employee IDs are between users that both have a User ID (Entra-side duplicates, e.g. Nicole.Johnson@ / Nicole.Johnson2@ both EMPLID 128160). Separate cleanup; the coalesce already prefers the active record.

validate_import_run.js on ISET0056262 (import run 09:24 ET, before cleanup): inserted 0, error 0, updated 98, ignored 2,083 (unchanged rows), 72 skipped by update-only guard, no new users, no User ID/Email changes. Spot check EMPLID 108673 = Scott Newell, one record, preferred name and location correct. Import still to be re-run after cleanup.

bucket_duplicates.js after cleanup (dev, 12:15 ET), duplicate names: sameEmpId 97, sameEmail 30, psEntraSplit 7, likelyDifferent 267.
- sameEmpId + sameEmail (127 names): same person with two records that both have a User ID (Entra-side duplicates: UPN change, rehire). Out of scope for 269768; owned by the Identity team. Handoff: [entra-duplicates-handoff.md](entra-duplicates-handoff.md), list from `diagnostics/entra_duplicate_report.js`.
- psEntraSplit: Diana Carter, Donald Smith, Emily Cook, Leslie Johnson are among the 19 kept (different people). Kathy Pond, Marvin Stroud, Tommy Simmons have a blank-User-ID record with no Employee ID, from another source; check sys_created_by.
- likelyDifferent (267): no shared identifiers; leave.

QA test plan for the Test environment (17 test cases): [qa-test-plan.md](qa-test-plan.md)

## Test environment (mecknctest)
2026-12-08: 269768 transform update set committed; config check 7/7 PASS. Data source Test Load OK.
Baseline (confirm_root_cause.js): Employee IDs on 2+ users 241; Employee ID but blank User ID 3,171; active users with no Employee ID 869.
Existing nightly job: Scheduled Data Import "MECK Employee Location Update" (daily 01:00, run as System Administrator, data source Peoplesoft import, all 3 maps). Reuse it in prod; no new schedule.
Test jobs created 2026-12-08 (create_test_jobs.js, run as System Administrator): 1 root cause 12/8 17:30, 2 cleanup REPORT 12/8 17:45 (active); 3 cleanup EXECUTE 12/9 21:00, 4 root cause 12/9 23:30, 5 validate import 12/10 03:00, 6 root cause 12/10 03:15 (inactive until job 2 report is reviewed).

Test cleanup report (job 2, 12/8 17:48 ET): 3,171 PS copies = 102 matched + 0 conflict + 3,045 unmatched no refs + 24 review.
Review of the 24 (12/9): merge 3 confirmed pairs (Demetrius Holmes, Chadwick Webster, Yolanda Brown; same sys_ids as dev) via MANUAL_MAP in job 3;
keep 21 (5 different-person: Nicole Johnson, Donald Smith, Diana Carter, Emily Cook, Leslie Johnson; 16 with no Entra account).
Expected after job 3: blank User ID = 21.
Job 3 executed in Test (12/9): users deleted 3,150 (105 merged + 3,045 empty), refs re-pointed 483, employee IDs copied 3, owned records deleted 3,233; 21 kept. Matches the report exactly.

Test validation (12/10): job 4 (after cleanup) blank User ID 21, dup EMPLIDs 141; 01:00 import + job 6: blank User ID still 21 (nothing recreated); newest set 0 inserted / 0 errors.
TC-16 PASS (12/10): Transform History for ISET0060616-0625, all three maps, Errors = 0; 5 users' location, business unit and department match PeopleSoft.
TC-13 PASS (12/10): Chadwick Webster merged, one user, copy deleted, references moved.
TC-15 PASS (full run 12/10 01:00, 10 sets): 29,157 rows / 9,719 EMPLIDs, 0 inserted, 0 errors, 26 updated, 3,064 employees skipped (no matching user), no users created, no User ID/Email changes.
Finding: data source uses Batch Import (1,000), so each nightly run creates ~10 import sets; validate_import_run.js now reports on all sets in the run.
Finding (separate item, pre-existing): the PS feed sends every employee 3 times (each set = 3 rows per EMPLID; ~9,700 employees, ~29,000 rows nightly). Check PS_MKSERVICENOW_VW with the PeopleSoft DBA.
TC-17 (12/10): Duplicate Report update set is NOT in Test yet. Only the transform update set is there (retrieved 11/13, committed 12/8). Next: find the update set holding DuplicateUserUtil / "Entra duplicate users" in dev, mark it Complete, retrieve, preview and commit it in Test, then compare the script count, list count and visualization count.
Lookup (12/10, diagnostics/find_duplicate_report.js): Script Include and Report Source are not in meckncdev, mecknctest or mecknc, and no delete records exist. They were verified in dev on 10/29 (353 records), so dev was most likely cloned over since. Rebuild in dev in update set "MECK - AT - 269768 - Duplicate Report" (Global), using docs/entra-duplicate-report-setup.md.
Rebuilt in dev (12/10) with servicenow/build_duplicate_report.js: update set 6277c28287059f10ed71ff38dabb3505, Script Include DuplicateUserUtil 3e77c28287059f10ed71ff38dabb350b, Report Source 8f77868287059f10ed71ff38dabb35de; both captured; getEntraDuplicateIds() = 357 users in dev. Next: visualization, mark Complete, move to Test, TC-17.
Committed to Test (12/10): Script Include OK (active), Report Source OK; script count 357 = list-filter count 357. List UI shows 357 (matches). Visualization included in the update set. TC-17 PASS; QA signed off (12/10). Prod steps: docs/prod-runbook.md.

## Prod (mecknc)
Cleanup job created 12/10 13:23 with servicenow/create_prod_cleanup_job.js: "1 - 269768 - PS blank User ID cleanup (one-time)" (fcb49ec6c3415b10828b8dd9d0013128), runs once 12/10 21:00, System Administrator, execute, MAX_USERS=0; all 3 MANUAL_MAP pairs valid in prod; captured in Default. First fixed import: 12/11 01:00 (MECK Employee Location Update). Next morning: runbook steps 15-20.
Cleanup RAN in prod (checked 12/11 09:19, diagnostics/check_cleanup_job.js): finished 12/10 22:12:25. 3,173 PS copies = 107 matched + 0 conflict + 3,044 no references + 22 kept for review. sys_user deleted 3,151 (= 107 + 3,044). Blank User ID now 22 (Test: 21). No errors; trigger consumed (run once). confirm_root_cause.js after cleanup (12/11): Employee IDs on 2+ users 144 (Entra-side; Test 141), blank User ID 22, active users with no EMPLID 882. First fixed import in prod (12/11 01:00, ISET0062867-0062876, validate_import_run.js): 29,142 rows / 9,714 EMPLIDs (x3 feed), 0 inserted, 0 errors, 25 updated, 29,117 ignored; 3,023 employees skipped (no matching user); no users created by the import (4 by AzureAdmin = Entra provisioning); no User ID/Email changes; Scott Newell (108673) one record, correct. Remaining: Transform History errors check, deactivate cleanup job, ADO update, close change.
Duplicate names report in prod (12/11, diagnostics/duplicate_names_report.js): 420 names on 2+ users (858 records).
  A 8 names: 5 PS copies kept (different person: Diana Carter, Donald Smith, Emily Cook, Leslie Johnson, Nicole Johnson);
    3 blank-User-ID records with no EMPLID created manually 11/26/2025 (Kathy Pond, Marvin Stroud, Tommy Simmons), not PS copies.
  B 135 names / 281 records share EMPLID or email (16 with 2+ active). 84 User IDs across the report are GUID-prefixed (Entra deleted/renamed accounts).
  C 77 names different people. D 200 names: mostly an old inactive account without EMPLID + newer "2"/"1" account; also P. admin accounts, vendors.
  FINDING: old transform also created users WITH a User ID (PS email -> user_name) when PS email didn't match Entra (name changes), created by admin ~01:00, email blank:
    Corinna.Arment (125162), Nicholas.Parker (126486), Sherrill.Butler (131219), Starasia.Daniels (137535) - all active; cbuchanan@cmlibrary.org (105995, inactive).
    Not targeted by the cleanup (has User ID). Ours to merge into the Entra user, not Identity's. Fix prevents new ones (no u_emailid->user_name map, update-only).
Merged 13 confirmed duplicate pairs in prod (12/11, cleanup/merge_user_pairs.js; XML backup taken; verified 13/13 OK):
  Deleted 3 PS-created: Corinna.Arment, Sherrill.Butler, Starasia.Daniels (kept Nikodem, Baucom, Lamison).
  Deactivated + locked 10 Entra duplicates (refs/groups moved to kept record): Amore'.McCullough, can_harp@hotmail.com, Emmaniel.Burford,
    Eric.Waldron2, Jass.Gaddy, Kandi.Peterson (kept Danielle.Peterson), Lacanya.Gangadi, Lissette.Ordonez2, Miriam.DeGodoyWarfield2, 137890@mecktech.onmicrosoft.com.
  Identity to disable those 10 in Entra. HOLD Nicholas Parker: only the PS-created record has signed in; Identity to fix Entra UPN (Nicholas.Parker0229@mecktech.onmicrosoft.com) first.
  Candi Harper: LibraryEmployees_ALL membership moved to Candi.Harper; remove if not wanted.
Active users with empty User ID in prod (12/11, diagnostics/blank_userid_active_report.js): 171.
  21 PS copies kept by cleanup (Employee ID, 1-69 refs; 4 share a name with a different person).
  149 created in one batch 2025-11-26 10:29:41-52 under Apichai's account: an import's assigned_to reference created users
    when no match was found; names mangled ("AlbertMc McClure", "StephaniePmith Smith"); ~60 SAM installs + 1 asset/CI each.
  1 manual (Scott Cato, by Rekha Dantala 7/7/2026, managed_by on assets/POs).
  Next: diagnostics/match_blank_userid_users.js finds the real user and prints PAIRS for merge_user_pairs.js.
  Match result (12/11): AUTO 141 (matched on User ID local part / cleaned name), AMBIGUOUS 5 (resolved by hand: Calvin.Johnson2,
    DanielleM.Jones, Jennifer.Williams1, Kimberly.Scott2, Michael.Barbour2), REVIEW 6 (PS copies, different EMPLID: different people, keep),
    NONE 19 (15 PS copies with no Entra account: keep; Jannicia Austin, Mariza Rivera, Tv Washington, osucha: manual lookup).
  cleanup/merge_import_created_users.js: 146 pairs, delete the fake record, keep the real user. merge() now only touches fields that reference the old record.
  EXECUTED 12/11 ~10:36 as System Administrator (one-time job, servicenow/create_merge_job.js; Execute Now + scheduled start ran concurrently,
    harmless: one run merged 103 / 5,690 refs, the other the remaining 43). Verified (diagnostics/verify_import_merge.js): 146/146, 0 fake records left,
    0 real users missing, 0 references to fakes. Active users with empty User ID: 171 -> 25 (21 PS copies kept + Jannicia Austin, Mariza Rivera,
    Tv Washington, osucha for manual lookup). Duane Shepherd received ITS Security - Operations Center via merge (confirm).
Same Employee ID merge in prod (12/11 ~11:05, batch 3, cleanup/merge_same_emplid.js as System Administrator via servicenow/create_merge_job_same_emplid.js):
  merged=81, skipped=0, refs re-pointed=2,861, groups/roles moved=0 (MOVE_ACCESS=false), deleted=3 (PS-created Niya.Allen, Lillian.Nakandi,
  Rosalba.FalconSarmieto), deactivated=78 (old inactive accounts, Employee ID cleared). Held for Identity (same EMPLID, different people?):
  101785 Englehart/McCleave, 133894 Lipian/Cortez, 138702 Reese/Jaries Thomas, 128645 Benedict/Joseph Miapeh, 133336 Pratt/Brian Mcilwain,
  137125 Manuel/Alex Campos. MULTI_ACTIVE left: Octavia Moore, Delilah Montalvo (Identity), Nicholas Parker (hold), manual n/a records.
  Root cause to fix: the asset import run 2025-11-26 10:29 has assigned_to choice action = create; set to ignore/reject.
  Manual non-Entra records now duplicated by Entra accounts: ebonee.bailey, robert.ridout (both active), chiana.grant, Peter Luzanov, Luno Blanco, sheila.hamilton.
  Post-merge re-check (12/11 ~11:09, diagnostics/same_emplid_report.js): 141 -> 62 Employee IDs on 2+ users.
    ONE_ACTIVE 6 (exactly the 6 held pairs; all names differ), MULTI_ACTIVE 4 (Nicholas Parker, Octavia Moore, Delilah Montalvo,
    manual n/a records ridout/bailey/hamilton), ALL_INACTIVE 52 (people who left; no action needed, both records already inactive).
  List "Group by Employee Id" reconciled (diagnostics/emplid_groupby_reconcile.js): 62 groups with 2+ users = the same 62, 0 involve an
    empty-User-ID record. (empty) Employee ID group = 2,501 users (service accounts/vendors/contractors, not duplicates).
  Retired records: keep inactive + locked out (no delete/archive) for audit history and to prevent Entra re-provisioning duplicates.
Batch 4 EXECUTED 12/11 ~11:32 as System Administrator (cleanup/tidy_inactive_emplid.js via servicenow/create_tidy_emplid_job.js):
  all-inactive same Employee ID groups=49, Employee ID cleared on 52 extra copies (keeper = latest login), placeholder IDs
  (na, n/a, Non-Em, C00000) cleared on 11 records. Skipped 9 held IDs (101785, 126486, 128645, 133336, 133894, 135853, 136446,
  137125, 138702). Undo list: cleanup/logs/batch4_restore.txt.
  Ran with the first keeper rule: in 4 groups (120943, 133762, 134320, 134327) the hex-prefixed copy kept the ID ->
  fix-up cleanup/swap_emplid_keeper.js / servicenow/create_swap_emplid_job.js moves it to the clean User ID record.
  Fix-up EXECUTED 12/11 11:35 as System Administrator (job 5): swaps done=4 (skrakker, Kayla.Bailey, Amy.Connick, Rita.Grimmig now hold
    the Employee ID; hex copies cleared). Job 4 also re-ran once: groups=0, cleared=0 (confirms no all-inactive duplicates left).
  Remaining same Employee ID duplicates: 9, all held for Identity (6 ONE_ACTIVE name-mismatch pairs; Nicholas Parker, Octavia Moore,
    Delilah Montalvo). Set jobs 2-5 Active=false.
Batch 6 EXECUTED 12/11 ~11:58 as System Administrator (cleanup/merge_batch6.js via servicenow/create_merge_job_batch6.js), based on
  diagnostics/held_emplid_ps_check.js (PeopleSoft legal + preferred name): merged=2 (Joseph.Miapeh -> Benedict.Miapeh, Jaries.Thomas ->
  Reese.Thomas; old accounts deactivated), refs re-pointed=6, groups/roles moved=0. Employee ID cleared on 4 inactive accounts not
  confirmed by PeopleSoft: Brian.Mcilwain (133336), Jamil.Cortez (133894), Kirktoine.McCleave (101785), Alex.Campos (137125).
  Undo list: cleanup/logs/batch6_restore.txt.
  Remaining same Employee ID duplicates: 3, all two active Entra accounts (Identity): 126486 Nicholas Parker (keep Nicholas.Parker@ after
  UPN fix), 135853 Octavia Moore (keep Octavia.Moore2@, PS email), 136446 Delilah Montalvo (keep Delilah.Montalvo@, PS email).
  Flag to Identity: active accounts whose Employee ID is not in the PeopleSoft feed: Michael.Englehart@charlottenc.gov (never logged in),
  Aubrey.Lipian (last login 08/2025). Old accounts deactivated in ServiceNow to disable in Entra: 10 (batch 1) + 78 (batch 3) + 2 (batch 6).

## Open items
1. ~~Delete stray transform script `e3ef5094…`~~ — **done** (DELETE captured in update set, reviewed 2026-10-28).
2. **Data source connection failing in dev** (blocks testing):
   `ORA-12505, TNS:listener does not currently know of SID given in connect descriptor`.
   Data source has Oracle SID `psprd`, but the Connection URL uses `SERVICE_NAME=PSDB`; the MID Server appears to be connecting by SID. Check that the custom Connection URL is used / clear SID, and confirm with DBA whether `psprd` is registered on `pspr-scan`/`psdr-scan`. Unrelated to the transform changes.
3. Cleanup decided: **delete** PS-created blank-User-ID users using [`cleanup/remove_ps_blank_userid_users.js`](../cleanup/remove_ps_blank_userid_users.js) (report mode first). Optionally size first with [`diagnostics/pair_ps_entra_records.js`](../diagnostics/pair_ps_entra_records.js).
4. Remove `first_name` / `last_name` / `name` from Entra → ServiceNow provisioning mappings (outside this update set; needs Entra app owner).
5. Dev testing per [build-guide.md](build-guide.md) step 6, then cleanup (step 7) and promotion (step 8).
