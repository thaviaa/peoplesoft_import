# Build Guide — Fix duplicate users from PeopleSoft Employee import

Step-by-step changes to the **Peoplesoft Employee import** transform map in **meckncdev**.
Background and root cause: [root-cause-analysis.md](root-cause-analysis.md).

## 0. Prerequisites

1. Switch **Application scope** to **PeopleSoft Integration** (the map lives in `x_meug_peoplesof_0`).
2. Create and select an update set in that scope, e.g. `PeopleSoft - Fix user coalesce (DEF/ADO #)`.
3. Run [`diagnostics/confirm_root_cause.js`](../diagnostics/confirm_root_cause.js) in **Scripts - Background** and record the three counts as the baseline.
4. Export the current map as XML (header + field maps + scripts) as a rollback copy.

## 1. Open the transform map

`System Import Sets > Administration > Transform Maps` → **Peoplesoft Employee import**
(direct: `sys_transform_map.do?sys_id=b54eb56bc3105e9057c46625990131db`)

## 2. Remove the existing coalesce flags

In the **Field Maps** related list:

| Field map | Change |
|---|---|
| `u_emplid → u_employee_id` | Coalesce = **false** |
| `u_emailid → user_name` | Coalesce = **false** (see step 5 for target) |

Keep both field maps; they still copy values.

## 3. Add the scripted sys_id coalesce

Field Maps → **New**:

| Field | Value |
|---|---|
| Source table | `x_meug_peoplesof_0_peoplesoft_import` |
| Target field | **Sys ID** (`sys_id`) |
| Coalesce | **true** |
| Use source script | **true** |
| Source script | contents of [`transform/sys_id_coalesce.js`](../transform/sys_id_coalesce.js) |

Save. This should now be the **only** field map with Coalesce checked.

## 4. Transform scripts

In the **Transform Scripts** related list:

1. **onBefore, order 100** (emplid/email lookup, sys_id `4e2c5070c3b01a1057c46625990131af`) → **Active = false**. It runs after matching and has no effect.
   Direct: `sys_transform_script.do?sys_id=4e2c5070c3b01a1057c46625990131af`
2. **New** transform script:
   - When: **onBefore**
   - Order: **90**
   - Active: true
   - Script: [`transform/onBefore_update_only.js`](../transform/onBefore_update_only.js)
   - Effect: rows that match no existing user are **skipped**, never inserted. PeopleSoft only updates users Entra created.
3. Leave **order 110** (location) and **order 120** (department) as-is.

## 5. Remove the email field map

**Entra ID is the source of truth for User ID and Email.** PeopleSoft must not write either field.

After this fix, PeopleSoft will start **updating** users that Entra created. The existing map `u_emailid → user_name` would overwrite their User ID, the value Entra uses for SSO. Example: Entra created Jane as `jane.doe@mecknc.gov`; PeopleSoft has `jdoe@mecknc.gov`. The import would change her User ID to `jdoe@…`, SSO would stop matching, and Entra may create another record.

**Change:** delete (or, if you want a rollback path, note the sys_id then delete) the field map `u_emailid → user_name`. Do **not** add a `u_emailid → email` map either.

PeopleSoft's email is still used, but only as a **matching key**: [`sys_id_coalesce.js`](../transform/sys_id_coalesce.js) reads `source.u_emailid` to find the Entra user by `user_name` or `email`. It never writes it.

Because the import is update-only (step 4), PeopleSoft no longer creates users with a blank User ID. Someone in PeopleSoft without an Entra account is skipped until Entra provisions them; the next import run then matches them by email and sets their location and employee ID.

## 5a. Names

PeopleSoft sets the preferred first name (`u_pref_first_name`); Entra has no preferred-name attribute, so names come from the PeopleSoft import.

### Replace the Name field map

PeopleSoft's `NAME_DISPLAY` is the legal name with the nickname in quotes. Example (EMPLID 108673): `Michael "Scott" Newell`, while `PREF_FIRST_NAME` = `Scott`. Mapping it straight to `name` would show `Michael "Scott" Newell` next to First name `Scott`.

1. Open the field map `u_name_display → name`.
2. Check **Use source script** and paste [`transform/name_source_script.js`](../transform/name_source_script.js). Result: `Scott Newell`.
3. Leave the `first_name` source script as-is (it already prefers `u_pref_first_name`).

## 6. Test in dev

1. Run the import: Data Source **Peoplesoft import** → **Load All Records**, then transform.
2. Run [`diagnostics/validate_import_run.js`](../diagnostics/validate_import_run.js) in **Global** scope (it reads `sys_audit`). Add a few known duplicate EMPLIDs to `SPOT_EMPLIDS` first.
3. Check the import set's **Transform History** related list: the **Peoplesoft Employee import** run should show **Inserts = 0** and **Errors = 0**.
4. Re-run [`diagnostics/confirm_root_cause.js`](../diagnostics/confirm_root_cause.js). Compare to the baseline (224 / 3,134 / 848). The first two **must not increase**.

| Check | Pass |
|---|---|
| Rows inserted | 0 |
| Rows in error | 0 |
| New sys_user created by the import user | 0 |
| User ID / Email changed by the import user | 0 |
| Spot check: Name = preferred first + last (EMPLID 108673 → `Scott Newell`) | ✅ |
| Spot check: location matches PeopleSoft `DESCR` | ✅ |
| Duplicate EMPLIDs (224) / blank User ID (3,134) | not increased |

Existing duplicates will still show 2+ records per EMPLID until cleanup (step 7). That is expected.

## 7. Clean up existing duplicates

Do **after** the fix is verified, so the next import doesn't recreate them. See the cleanup steps in [root-cause-analysis.md](root-cause-analysis.md#cleanup-after-fix-is-in-place). Deactivate, don't delete.

## 8. Promote

1. Mark the update set **Complete**; move to test/prod per normal change process.
2. In prod, run `confirm_root_cause.js` before and after the first scheduled import.
3. Attach before/after counts to the ADO defect.

## 9. Nightly schedule (prod)

The nightly job already exists: Scheduled Data Import **MECK Employee Location Update** (PeopleSoft Integration scope).
It uses data source Peoplesoft import and runs all three maps in order (Location 100, Business Unit 200, Employee 300),
so committing the 269768 update set changes what it does. **No new schedule is needed; do not create a second one.**

Verify in prod:

| Field | Expected |
|---|---|
| Active | true |
| Run | Daily, 01:00 |
| Run as | System Administrator |
| Data source | Peoplesoft import |

Run the cleanup script once in prod before or soon after the first nightly run, then check the next morning with
`validate_import_run.js` (0 inserted, 0 errors).

In Test, deactivate the job while QA runs the test plan, so imports run only when QA starts them; reactivate after sign-off.

## 10. Prod cleanup, run overnight

During the day: XML backup of `user_nameISEMPTY^u_employee_idISNOTEMPTY`; report mode with `MANUAL_MAP = {}`; add confirmed
pairs using **prod** sys_ids; test batch `MAX_USERS = 25` and spot-check a merge.

Full run as a one-time Scheduled Job (System Definition → Scheduled Jobs → New → Automatically run a script of your choosing),
created directly in prod, **not** in the 269768 update set:

| Field | Value |
|---|---|
| Name | 269768 – PS blank User ID cleanup (one-time) |
| Run | **Once** (never recurring) |
| Time | 21:00, so it finishes before the 01:00 import |
| Run as | System Administrator |
| Script | `cleanup/remove_ps_blank_userid_users.js` with `MODE = 'execute'`, `MAX_USERS = 0`, prod `MANUAL_MAP` |

Next morning: summary in Script Log Statements (`PS copies`); `confirm_root_cause.js` (blank User ID = report's
"has references" count); `validate_import_run.js` on the 01:00 import (0 inserted, 0 errors); delete or deactivate the job.

## Rollback

Re-import the XML exported in step 0.4, or back out the update set. Re-enabling the original two coalesce fields restores prior behavior (including the defect).
