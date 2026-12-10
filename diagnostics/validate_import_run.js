/**
 * Background script (read-only) — run in GLOBAL scope
 * Validates the most recent PeopleSoft import RUN after the coalesce fix.
 *
 * The data source uses Batch Import (1,000 rows per batch), so one run creates several
 * import sets a few seconds apart. This script finds the newest set and every set created
 * within RUN_WINDOW_MIN minutes before it, and reports on all of them together.
 *
 * Expected results:
 *   1. Row outcomes: inserted = 0, error = 0
 *   2. "Skipped: no matching user" count = PeopleSoft rows with no Entra user
 *   3. No new sys_user records created by the import
 *   4. No User ID / Email changes made by the import (Entra owns them)
 *   5. Rows vs distinct EMPLIDs (the feed currently sends each employee 3 times)
 *   6. Spot-check users show preferred name, correct location, one record per EMPLID
 */
var importTable = 'x_meug_peoplesof_0_peoplesoft_import';
var RUN_WINDOW_MIN = 30;
var SPOT_EMPLIDS = ['108673']; // add EMPLIDs from bucket_duplicates.js / known dupes
var out = [];

var last = new GlideRecord('sys_import_set');
last.addQuery('table_name', importTable);
last.orderByDesc('sys_created_on');
last.setLimit(1);
last.query();

if (!last.next()) {
    gs.info('No import set found for ' + importTable);
} else {
    var from = new GlideDateTime(last.getValue('sys_created_on'));
    from.addSeconds(-60 * RUN_WINDOW_MIN);
    var sets = [], first = null;
    var s = new GlideRecord('sys_import_set');
    s.addQuery('table_name', importTable);
    s.addQuery('sys_created_on', '>=', from);
    s.addQuery('sys_created_on', '<=', last.getValue('sys_created_on'));
    s.orderBy('sys_created_on');
    s.query();
    while (s.next()) {
        sets.push(s.getUniqueValue());
        if (!first) first = s.getValue('sys_created_on');
        out.push('  ' + s.getValue('number') + ' | state=' + s.getValue('state') + ' | created=' + s.sys_created_on.getDisplayValue());
    }
    out.unshift('Import run: ' + sets.length + ' import set(s), started ' + first);
    var started = first;

    // 1. Row outcomes
    out.push('\n--- 1. Row outcomes, all sets (expect inserted = 0, error = 0) ---');
    var ga = new GlideAggregate(importTable);
    ga.addQuery('sys_import_set', 'IN', sets.join(','));
    ga.addAggregate('COUNT');
    ga.groupBy('sys_import_state');
    ga.query();
    while (ga.next()) out.push('  ' + (ga.getValue('sys_import_state') || '(blank)') + ': ' + ga.getAggregate('COUNT'));

    // 2. Skipped by the update-only guard (rows and distinct employees)
    var sk = new GlideAggregate(importTable);
    sk.addQuery('sys_import_set', 'IN', sets.join(','));
    sk.addQuery('sys_import_state_comment', 'STARTSWITH', 'Skipped: no matching');
    sk.addAggregate('COUNT', 'u_emplid');
    sk.groupBy('u_emplid');
    sk.query();
    var skRows = 0, skEmp = 0;
    while (sk.next()) { skEmp++; skRows += parseInt(sk.getAggregate('COUNT', 'u_emplid'), 10); }
    out.push('\n--- 2. Skipped by update-only guard (no matching user) ---\n  rows: ' + skRows + ' | distinct EMPLIDs: ' + skEmp);

    var er = new GlideRecord(importTable);
    er.addQuery('sys_import_set', 'IN', sets.join(','));
    er.addQuery('sys_import_state', 'error');
    er.setLimit(10);
    er.query();
    if (er.hasNext()) out.push('  Sample errors:');
    while (er.next()) out.push('  EMPLID ' + er.getValue('u_emplid') + ': ' + er.getValue('sys_import_state_comment'));

    // 3. Users created since the run started
    out.push('\n--- 3. sys_user records created since run started (expect none from the import user) ---');
    var nu = new GlideAggregate('sys_user');
    nu.addQuery('sys_created_on', '>=', started);
    nu.addAggregate('COUNT');
    nu.groupBy('sys_created_by');
    nu.query();
    var anyNew = false;
    while (nu.next()) { anyNew = true; out.push('  created_by ' + nu.getValue('sys_created_by') + ': ' + nu.getAggregate('COUNT')); }
    if (!anyNew) out.push('  none');

    // 4. User ID / Email changes since the run started
    out.push('\n--- 4. User ID / Email changes since run started (expect none from the import user) ---');
    var au = new GlideAggregate('sys_audit');
    au.addQuery('tablename', 'sys_user');
    au.addQuery('fieldname', 'IN', 'user_name,email');
    au.addQuery('sys_created_on', '>=', started);
    au.addAggregate('COUNT');
    au.groupBy('user');
    au.groupBy('fieldname');
    au.query();
    var anyAudit = false;
    while (au.next()) { anyAudit = true; out.push('  ' + au.getValue('user') + ' changed ' + au.getValue('fieldname') + ': ' + au.getAggregate('COUNT')); }
    if (!anyAudit) out.push('  none');

    // 5. Rows vs distinct employees
    var rc = new GlideAggregate(importTable);
    rc.addQuery('sys_import_set', 'IN', sets.join(','));
    rc.addAggregate('COUNT', 'u_emplid');
    rc.groupBy('u_emplid');
    rc.query();
    var rows = 0, emps = 0, maxN = 0;
    while (rc.next()) { emps++; var n = parseInt(rc.getAggregate('COUNT', 'u_emplid'), 10); rows += n; if (n > maxN) maxN = n; }
    out.push('\n--- 5. Feed size ---\n  rows: ' + rows + ' | distinct EMPLIDs: ' + emps + ' | max rows per EMPLID: ' + maxN);

    // 6. Spot checks
    out.push('\n--- 6. Spot checks ---');
    SPOT_EMPLIDS.forEach(function (id) {
        var u = new GlideRecord('sys_user');
        u.addQuery('u_employee_id', id);
        u.query();
        out.push('  EMPLID ' + id + ': ' + u.getRowCount() + ' record(s)' + (u.getRowCount() > 1 ? '  <-- still duplicated (expected until cleanup)' : ''));
        while (u.next()) {
            out.push('    name=' + u.getValue('name') + ' | first=' + u.getValue('first_name') + ' | last=' + u.getValue('last_name') +
                ' | user_name=' + u.getValue('user_name') + ' | email=' + u.getValue('email') +
                ' | location=' + u.getDisplayValue('location') + ' | dept=' + u.getDisplayValue('department') +
                ' | active=' + u.getValue('active') + ' | updated=' + u.getValue('sys_updated_on'));
        }
    });

    gs.info(out.join('\n'));
}
