/**
 * tidy_inactive_emplid.js  (ADO 269768 follow-up, batch 4)
 * Scripts - Background, Global (report), or the one-time job from
 * servicenow/create_tidy_emplid_job.js (execute, runs as System Administrator).
 *
 * For Employee IDs shared by 2+ users where EVERY account is inactive (person has left;
 * ALL_INACTIVE in diagnostics/same_emplid_report.js), keep the Employee ID on one record
 * and clear it on the other copies, so a rehire always matches one record in the
 * PeopleSoft import. Nothing else changes: no merge, no delete, records stay inactive.
 *
 * Keeper: latest last login; if nobody logged in, a clean User ID over a 32-hex-prefixed one
 *         (Entra deleted-object rename), then the most recently created record.
 * Placeholder IDs (non-numeric: na, n/a, Non-Em, C00000) are not real PeopleSoft IDs and are
 *          shared by different people: cleared on EVERY record (active or not) when
 *          CLEAR_PLACEHOLDERS = true. Nothing else changes on those records.
 * Skipped: any real-ID group with an active account (held for Identity) or an empty User ID.
 * Execute logs a RESTORE list (sys_id=Employee ID) to undo.
 */
var MODE = 'report';      // 'report' | 'execute'
var CLEAR_PLACEHOLDERS = true;

gs.info('Instance: ' + gs.getProperty('instance_name') + ' | MODE=' + MODE);
var execute = MODE === 'execute';
var emps = [];
var ga = new GlideAggregate('sys_user');
ga.addNotNullQuery('u_employee_id');
ga.addAggregate('COUNT', 'u_employee_id');
ga.groupBy('u_employee_id');
ga.addHaving('COUNT', '>', '1');
ga.query();
while (ga.next()) emps.push(ga.getValue('u_employee_id'));

var out = [], restore = [], skipped = [], t = { groups: 0, cleared: 0, placeholders: 0 };
function clear(id, e, needInactive) {
    if (!execute) return ' | would clear';
    var g = new GlideRecord('sys_user');
    if (!g.get(id) || g.getValue('u_employee_id') != e || (needInactive && g.getValue('active') == '1')) return ' | SKIP (changed since query)';
    g.setValue('u_employee_id', '');
    g.update();
    restore.push(id + '=' + e);
    return ' | cleared';
}
emps.forEach(function (e) {
    if (!/^\d+$/.test(e)) {
        if (!CLEAR_PLACEHOLDERS) { skipped.push(e + ' (placeholder ID)'); return; }
        out.push('PLACEHOLDER ' + e + ' (cleared on every record)');
        var p = new GlideRecord('sys_user');
        p.addQuery('u_employee_id', e);
        p.query();
        while (p.next()) {
            var res = clear(p.getUniqueValue(), e, false);
            if (res.indexOf('SKIP') < 0) t.placeholders++;
            out.push('    CLEAR ' + (p.getValue('active') == '1' ? 'ACTIVE   ' : 'inactive ') + (p.getValue('user_name') || '(empty)') + ' | ' +
                p.getValue('name') + ' | ' + p.getUniqueValue() + res);
        }
        return;
    }
    var recs = [], bad = '';
    var u = new GlideRecord('sys_user');
    u.addQuery('u_employee_id', e);
    u.query();
    while (u.next()) {
        if (u.getValue('active') == '1') bad = 'has an active account';
        if (!u.getValue('user_name')) bad = 'has an empty User ID';
        recs.push({ id: u.getUniqueValue(), uid: u.getValue('user_name'), name: u.getValue('name'),
            login: u.getValue('last_login_time') || '', created: u.getValue('sys_created_on'),
            loginD: u.last_login_time.getDisplayValue() || 'never' });
    }
    if (bad) { skipped.push(e + ' (' + bad + ')'); return; }
    recs.sort(function (x, y) {
        if (x.login != y.login) return x.login > y.login ? -1 : 1;
        var hx = /^[0-9a-f]{32}/i.test(x.uid || ''), hy = /^[0-9a-f]{32}/i.test(y.uid || '');
        if (hx != hy) return hx ? 1 : -1;   // prefer a clean User ID over a 32-hex-prefixed (Entra deleted) one
        return x.created > y.created ? -1 : 1;
    });
    t.groups++;
    out.push('EMPLID ' + e + '\n    KEEP  ' + recs[0].uid + ' | ' + recs[0].name + ' | last login=' + recs[0].loginD);
    for (var i = 1; i < recs.length; i++) {
        var r = recs[i];
        var line = '    CLEAR ' + r.uid + ' | ' + r.name + ' | last login=' + r.loginD + ' | ' + r.id;
        var res2 = clear(r.id, e, true);
        if (res2.indexOf('SKIP') < 0) t.cleared++;
        line += res2;
        out.push(line);
    }
});

out.push('\nSkipped (' + skipped.length + '): ' + skipped.join(', '));
out.push('\nTotals: groups=' + t.groups + ', ' + (execute ? 'cleared=' : 'would clear=') + t.cleared +
    ', placeholder IDs ' + (execute ? 'cleared=' : 'would clear=') + t.placeholders);
if (execute) out.push('RESTORE (sys_id=Employee ID): ' + restore.join(','));
for (var i = 0; i < out.length; i += 150) gs.info(out.slice(i, i + 150).join('\n'));
