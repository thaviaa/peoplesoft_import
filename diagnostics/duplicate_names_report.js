/**
 * duplicate_names_report.js  (read-only)
 * Scripts - Background, Global. Lists every sys_user name that appears on 2+ records,
 * as it is NOW, and sorts each name into a category:
 *
 *   A  PS copy left      one record has a blank User ID (one of the cleanup's "kept for review")
 *   B  Same person       records share an Employee ID or an email (Entra-side duplicate, Identity team)
 *   C  Different people  every record has its own, different Employee ID (not a duplicate)
 *   D  Review            can't tell: missing Employee IDs and no shared email
 *
 * Prints a summary, then every name with its records. Also prints a list URL for one category
 * at a time (set LIST_CATEGORY), because a URL for all of them would be too long.
 */
var ACTIVE_ONLY = false;     // true = only count active users
var LIST_CATEGORY = 'A';     // category to print a list URL for ('' = none); B is covered by the "Entra duplicate users" report
var SHOW = { A: true, B: true, C: false, D: true };   // which categories to print in detail

var CAT_LABEL = { A: 'PS copy left (blank User ID)', B: 'Same person (shared Employee ID or email)',
    C: 'Different people (different Employee IDs)', D: 'Review (not enough data to tell)' };

gs.info('Instance: ' + gs.getProperty('instance_name') + ' | active only: ' + ACTIVE_ONLY);

var names = [];
var ga = new GlideAggregate('sys_user');
ga.addNotNullQuery('name');
if (ACTIVE_ONLY) ga.addQuery('active', true);
ga.addAggregate('COUNT', 'name');
ga.groupBy('name');
ga.addHaving('COUNT', '>', '1');
ga.query();
while (ga.next()) names.push(ga.getValue('name'));

var groups = { A: [], B: [], C: [], D: [] };
var idsByCat = { A: [], B: [], C: [], D: [] };
var records = 0;

names.forEach(function (n) {
    var recs = [];
    var u = new GlideRecord('sys_user');
    u.addQuery('name', n);
    if (ACTIVE_ONLY) u.addQuery('active', true);
    u.orderByDesc('active');
    u.query();
    while (u.next()) {
        recs.push({
            id: u.getUniqueValue(),
            uid: u.getValue('user_name') || '',
            email: (u.getValue('email') || '').toLowerCase(),
            emp: u.getValue('u_employee_id') || '',
            active: u.getValue('active') == '1',
            created: u.sys_created_on.getDisplayValue(),
            by: u.getValue('sys_created_by') || ''
        });
    }
    if (recs.length < 2) return;   // case differences etc.
    records += recs.length;

    var emps = {}, emails = {}, sharedEmp = false, sharedEmail = false, blankUid = false, empCount = 0;
    recs.forEach(function (r) {
        if (!r.uid) blankUid = true;
        if (r.emp) { empCount++; if (emps[r.emp]) sharedEmp = true; emps[r.emp] = true; }
        if (r.email) { if (emails[r.email]) sharedEmail = true; emails[r.email] = true; }
    });

    var cat;
    if (blankUid) cat = 'A';
    else if (sharedEmp || sharedEmail) cat = 'B';
    else if (empCount == recs.length) cat = 'C';
    else cat = 'D';

    groups[cat].push({ name: n, recs: recs });
    recs.forEach(function (r) { idsByCat[cat].push(r.id); });
});

var out = [];
out.push('Names on 2+ users: ' + names.length + ' (' + records + ' records)');
['A', 'B', 'C', 'D'].forEach(function (c) {
    out.push('  ' + c + '  ' + CAT_LABEL[c] + ': ' + groups[c].length + ' names, ' + idsByCat[c].length + ' records');
});
gs.info(out.join('\n'));

['A', 'B', 'C', 'D'].forEach(function (c) {
    if (!SHOW[c] || !groups[c].length) return;
    var lines = ['', c + '  ' + CAT_LABEL[c] + ' (' + groups[c].length + ')'];
    groups[c].forEach(function (g) {
        lines.push(g.name + ' (' + g.recs.length + ')');
        g.recs.forEach(function (r) {
            lines.push('    ' + (r.uid || '(blank User ID)') + ' | email=' + (r.email || '-') + ' | emplid=' + (r.emp || '-') +
                ' | active=' + r.active + ' | created=' + r.created + ' by ' + r.by + ' | ' + r.id);
        });
    });
    // split long output into several log entries
    for (var i = 0; i < lines.length; i += 300) gs.info(lines.slice(i, i + 300).join('\n'));
});

if (LIST_CATEGORY && idsByCat[LIST_CATEGORY] && idsByCat[LIST_CATEGORY].length) {
    var ids = idsByCat[LIST_CATEGORY];
    if (ids.length > 150) {
        gs.info('\nList URL skipped for ' + LIST_CATEGORY + ': ' + ids.length + ' records is too long for a URL. For category B use the "Entra duplicate users" report instead.');
    } else {
        gs.info('\nList URL for category ' + LIST_CATEGORY + ':\n' + gs.getProperty('glide.servlet.uri') +
            'sys_user_list.do?sysparm_query=' + encodeURIComponent('sys_idIN' + ids.join(',') + '^GROUPBYname^ORDERBYname'));
    }
}
