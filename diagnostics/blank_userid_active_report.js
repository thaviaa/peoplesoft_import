/**
 * blank_userid_active_report.js  (read-only)
 * Scripts - Background, Global. Lists ACTIVE sys_user records with an empty User ID
 * (sys_user_list.do?sysparm_query=user_name=NULL^active=true) and sorts them:
 *
 *   PS   has an Employee ID: PeopleSoft copy the cleanup kept (has references, no Entra match)
 *   MAN  no Employee ID, created by a person: manual record
 *   SYS  no Employee ID, created by admin/system/integration
 *
 * For each record: created by/on, last login, reference count, groups, and any user WITH a
 * User ID that has the same name or the same Employee ID (the likely Entra account).
 * A blank User ID account can't sign in, so last login should be empty.
 */
var REF_SAMPLE = 5;
var SKIP_PREFIXES = ['ts_', 'v_', 'syslog', 'sys_rollback', 'sys_history', 'sys_audit'];
var SKIP_TABLES = ['sys_audit', 'sys_email', 'sys_journal_field', 'sys_attachment', 'sys_user_preference',
    'sys_user_session', 'sys_import_set_row', 'sys_update_xml', 'sys_cache_flush'];
var OWNED_TABLES = ['cmn_notif_device', 'cmn_notif_message', 'live_notification'];

gs.info('Instance: ' + gs.getProperty('instance_name'));

var recs = [], ids = [];
var u = new GlideRecord('sys_user');
u.addNullQuery('user_name');
u.addQuery('active', true);
u.orderBy('name');
u.query();
while (u.next()) {
    var by = u.getValue('sys_created_by') || '';
    var emp = u.getValue('u_employee_id') || '';
    recs.push({
        id: u.getUniqueValue(), name: u.getValue('name') || '(no name)', emp: emp, email: u.getValue('email') || '',
        by: by, on: u.sys_created_on.getDisplayValue(), login: u.last_login_time.getDisplayValue() || 'never',
        cat: emp ? 'PS' : (by.indexOf('@') > -1 ? 'MAN' : 'SYS'), refs: 0, byTable: {}
    });
    ids.push(u.getUniqueValue());
}
gs.info('Active users with empty User ID: ' + recs.length);

// reference counts, one query per reference field
var index = {};
recs.forEach(function (r) { index[r.id] = r; });
var d = new GlideRecord('sys_dictionary');
d.addQuery('internal_type', 'reference');
d.addQuery('reference', 'sys_user');
d.query();
while (d.next() && ids.length) {
    var t = d.getValue('name'), f = d.getValue('element');
    if (!t || !f || SKIP_TABLES.indexOf(t) > -1 || OWNED_TABLES.indexOf(t) > -1) continue;
    var skip = false;
    SKIP_PREFIXES.forEach(function (p) { if (t.indexOf(p) === 0) skip = true; });
    if (skip) continue;
    var probe = new GlideRecord(t);
    if (!probe.isValid() || !probe.isValidField(f)) continue;
    var ga = new GlideAggregate(t);
    ga.addQuery(f, 'IN', ids.join(','));
    ga.addAggregate('COUNT');
    ga.groupBy(f);
    ga.query();
    while (ga.next()) {
        var r = index[ga.getValue(f)];
        if (!r) continue;
        var c = parseInt(ga.getAggregate('COUNT'), 10);
        r.refs += c;
        r.byTable[t + '.' + f] = c;
    }
}

function matches(r) {
    var out = [];
    var m = new GlideRecord('sys_user');
    var q = m.addQuery('name', r.name);
    if (r.emp) q.addOrCondition('u_employee_id', r.emp);
    m.addNotNullQuery('user_name');
    m.orderByDesc('active');
    m.query();
    while (m.next()) {
        var e = m.getValue('u_employee_id') || '-';
        var note = '';
        if (r.emp && e == r.emp) note = '  <-- same Employee ID: same person';
        else if (r.emp && e != '-' && e != r.emp) note = '  (different Employee ID)';
        out.push('      ' + m.getValue('user_name') + ' | active=' + m.getValue('active') + ' | emplid=' + e +
            ' | last login=' + (m.last_login_time.getDisplayValue() || 'never') + ' | ' + m.getUniqueValue() + note);
    }
    return out;
}

var summary = { PS: 0, MAN: 0, SYS: 0, noRefs: 0, withMatch: 0 };
var lines = [];
['PS', 'MAN', 'SYS'].forEach(function (cat) {
    var label = { PS: 'PS   has Employee ID (PeopleSoft copy kept by cleanup)', MAN: 'MAN  no Employee ID, created by a person',
        SYS: 'SYS  no Employee ID, created by admin/system/integration' }[cat];
    var group = recs.filter(function (r) { return r.cat == cat; });
    summary[cat] = group.length;
    if (!group.length) return;
    lines.push('', label + ' (' + group.length + ')');
    group.forEach(function (r) {
        var top = Object.keys(r.byTable).sort(function (a, b) { return r.byTable[b] - r.byTable[a]; })
            .slice(0, REF_SAMPLE).map(function (k) { return k + '=' + r.byTable[k]; }).join(', ');
        if (!r.refs) summary.noRefs++;
        lines.push(r.name + ' | emplid=' + (r.emp || '-') + ' | email=' + (r.email || '-') + ' | created=' + r.on + ' by ' + r.by +
            ' | last login=' + r.login + ' | refs=' + r.refs + (top ? ' (' + top + ')' : '') + ' | ' + r.id);
        var m = matches(r);
        if (m.length) { summary.withMatch++; lines.push('    users with a User ID, same name or Employee ID:'); lines = lines.concat(m); }
        else lines.push('    no user with a User ID has this name or Employee ID');
    });
});

gs.info('Summary: PS=' + summary.PS + ', MAN=' + summary.MAN + ', SYS=' + summary.SYS +
    ' | no references=' + summary.noRefs + ' | have a likely Entra account=' + summary.withMatch);
for (var i = 0; i < lines.length; i += 300) gs.info(lines.slice(i, i + 300).join('\n'));
