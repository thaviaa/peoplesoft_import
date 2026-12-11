/**
 * same_emplid_report.js  (read-only)
 * Scripts - Background, Global. Finds Employee IDs shared by 2+ users that HAVE a User ID
 * (Entra accounts), e.g. Jonathan.Carter (inactive) + Jonathan.Carter2 (active), both 101460.
 *
 *   ONE_ACTIVE    exactly one active account, the rest inactive  -> merge old into the active one
 *   ALL_INACTIVE  every account inactive (person has left)        -> optional, keep latest login
 *   MULTI_ACTIVE  2+ active accounts                              -> Identity team first
 *
 * Name match is shown but not required (name changes are common: Lamison/Daniels).
 * Prints ready-to-paste PAIRS for ONE_ACTIVE (and ALL_INACTIVE if INCLUDE_ALL_INACTIVE):
 *   a = old inactive account (retire: deactivate, stays inactive, Employee ID cleared)
 *   b = active account (keep)
 */
var INCLUDE_ALL_INACTIVE = false;
var SHOW_DETAIL = true;

gs.info('Instance: ' + gs.getProperty('instance_name'));
var emps = [];
var ga = new GlideAggregate('sys_user');
ga.addNotNullQuery('u_employee_id');
ga.addNotNullQuery('user_name');
ga.addAggregate('COUNT', 'u_employee_id');
ga.groupBy('u_employee_id');
ga.addHaving('COUNT', '>', '1');
ga.query();
while (ga.next()) emps.push(ga.getValue('u_employee_id'));

var res = { ONE_ACTIVE: [], ALL_INACTIVE: [], MULTI_ACTIVE: [] };
emps.forEach(function (e) {
    var recs = [];
    var u = new GlideRecord('sys_user');
    u.addQuery('u_employee_id', e);
    u.addNotNullQuery('user_name');
    u.orderByDesc('active');
    u.orderByDesc('last_login_time');
    u.query();
    while (u.next()) recs.push({ id: u.getUniqueValue(), uid: u.getValue('user_name'), name: u.getValue('name'),
        email: u.getValue('email') || '-', active: u.getValue('active') == '1', login: u.getValue('last_login_time') || '',
        loginD: u.last_login_time.getDisplayValue() || 'never', created: u.sys_created_on.getDisplayValue() });
    var act = recs.filter(function (r) { return r.active; }).length;
    var names = {};
    recs.forEach(function (r) { names[(r.name || '').toLowerCase()] = true; });
    var g = { emp: e, recs: recs, sameName: Object.keys(names).length == 1 };
    if (act == 1) res.ONE_ACTIVE.push(g); else if (act == 0) res.ALL_INACTIVE.push(g); else res.MULTI_ACTIVE.push(g);
});

gs.info('Employee IDs on 2+ users with a User ID: ' + emps.length +
    '\n  ONE_ACTIVE (merge old into active):  ' + res.ONE_ACTIVE.length + ' (same name: ' + res.ONE_ACTIVE.filter(function (g) { return g.sameName; }).length + ')' +
    '\n  ALL_INACTIVE (person left):          ' + res.ALL_INACTIVE.length +
    '\n  MULTI_ACTIVE (Identity team first):  ' + res.MULTI_ACTIVE.length);

if (SHOW_DETAIL) {
    ['ONE_ACTIVE', 'MULTI_ACTIVE', 'ALL_INACTIVE'].forEach(function (k) {
        var lines = ['', k + ' (' + res[k].length + ')'];
        res[k].forEach(function (g) {
            lines.push('EMPLID ' + g.emp + (g.sameName ? '' : '  [names differ]'));
            g.recs.forEach(function (r) {
                lines.push('    ' + (r.active ? 'ACTIVE  ' : 'inactive') + ' | ' + r.uid + ' | ' + r.name + ' | email=' + r.email +
                    ' | last login=' + r.loginD + ' | created=' + r.created + ' | ' + r.id);
            });
        });
        for (var i = 0; i < lines.length; i += 250) gs.info(lines.slice(i, i + 250).join('\n'));
    });
}

// PAIRS: keep the active one (or, for ALL_INACTIVE, the latest login); retire each other account
var pairs = [];
function addPairs(g) {
    var keep = g.recs[0];   // sorted active first, then latest login
    g.recs.slice(1).forEach(function (r) {
        pairs.push("    { name: '" + (r.name || '').replace(/'/g, "\\'") + " (" + g.emp + ")', a: '" + r.id + "', b: '" + keep.id +
            "', keep: 'b', retire: 'deactivate' },   // " + r.uid + ' -> ' + keep.uid);
    });
}
res.ONE_ACTIVE.forEach(addPairs);
if (INCLUDE_ALL_INACTIVE) res.ALL_INACTIVE.forEach(addPairs);
for (var j = 0; j < pairs.length; j += 150)
    gs.info('\nPAIRS (' + pairs.length + '), part ' + (j / 150 + 1) + ':\n' + pairs.slice(j, j + 150).join('\n'));
