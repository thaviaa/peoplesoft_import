/**
 * emplid_groupby_reconcile.js  (read-only)
 * Scripts - Background, Global. Explains the sys_user list "Group by Employee Id" view.
 * same_emplid_report.js only counts users WITH a User ID. The list counts every user,
 * so it also shows Employee IDs where one of the records has an EMPTY User ID.
 * This prints the full breakdown and the detail for groups the report did not cover.
 */
gs.info('Instance: ' + gs.getProperty('instance_name'));
var groups = [];
var ga = new GlideAggregate('sys_user');
ga.addNotNullQuery('u_employee_id');
ga.addAggregate('COUNT', 'u_employee_id');
ga.groupBy('u_employee_id');
ga.addHaving('COUNT', '>', '1');
ga.query();
while (ga.next()) groups.push(ga.getValue('u_employee_id'));

var empty = new GlideAggregate('sys_user');
empty.addNullQuery('u_employee_id');
empty.addAggregate('COUNT');
empty.query();
var emptyCount = empty.next() ? empty.getAggregate('COUNT') : 0;

var covered = 0, withBlank = [], cats = {};
groups.forEach(function (e) {
    var recs = [], blank = 0, act = 0, actBlank = 0;
    var u = new GlideRecord('sys_user');
    u.addQuery('u_employee_id', e);
    u.orderByDesc('active');
    u.query();
    while (u.next()) {
        var isBlank = !u.getValue('user_name'), isAct = u.getValue('active') == '1';
        if (isBlank) blank++;
        if (isAct) act++;
        if (isBlank && isAct) actBlank++;
        recs.push((isAct ? 'ACTIVE  ' : 'inactive') + ' | ' + (u.getValue('user_name') || '(empty User ID)') + ' | ' + u.getValue('name') +
            ' | email=' + (u.getValue('email') || '-') + ' | created=' + u.sys_created_on.getDisplayValue() + ' by ' + u.getValue('sys_created_by') +
            ' | refs? see sys_id ' + u.getUniqueValue());
    }
    if (!blank) { covered++; return; }
    var cat = actBlank ? 'BLANK_ACTIVE' : 'BLANK_INACTIVE';
    cats[cat] = (cats[cat] || 0) + 1;
    withBlank.push({ e: e, cat: cat, recs: recs });
});

gs.info('Employee IDs on 2+ users (any User ID): ' + groups.length +
    '\n  (empty) Employee ID group:                 ' + emptyCount + ' users (service accounts, vendors, contractors: not duplicates)' +
    '\n  Covered by same_emplid_report (62 expected): ' + covered +
    '\n  Include a record with EMPTY User ID:        ' + withBlank.length +
    '\n    BLANK_ACTIVE   (empty-User-ID record is active):   ' + (cats.BLANK_ACTIVE || 0) +
    '\n    BLANK_INACTIVE (empty-User-ID record is inactive): ' + (cats.BLANK_INACTIVE || 0));

var lines = [''];
withBlank.forEach(function (g) {
    lines.push('EMPLID ' + g.e + '  [' + g.cat + ']');
    g.recs.forEach(function (r) { lines.push('    ' + r); });
});
for (var i = 0; i < lines.length; i += 150) gs.info(lines.slice(i, i + 150).join('\n'));
