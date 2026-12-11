/**
 * held_emplid_ps_check.js  (read-only)
 * Scripts - Background, Global. For Employee IDs still shared by 2 accounts, shows what PeopleSoft
 * (the latest import row) says the person's name and email are, next to each ServiceNow account,
 * and which account matches PeopleSoft. PeopleSoft is the source of truth for who owns an Employee ID.
 */
var EMPLIDS = ['101785', '126486', '128645', '133336', '133894', '135853', '136446', '137125', '138702'];
var importTable = 'x_meug_peoplesof_0_peoplesoft_import';
function norm(v) { return (v || '').toLowerCase().replace(/[^a-z]/g, ''); }
var out = ['Instance: ' + gs.getProperty('instance_name')];
EMPLIDS.forEach(function (e) {
    var ps = new GlideRecord(importTable);
    ps.addQuery('u_emplid', e);
    ps.orderByDesc('sys_created_on');
    ps.setLimit(1);
    ps.query();
    var psFirst = '', psPref = '', psLast = '', psEmail = '';
    if (ps.next()) {
        psFirst = ps.getValue('u_first_name'); psPref = ps.getValue('u_pref_first_name');
        psLast = ps.getValue('u_last_name'); psEmail = ps.getValue('u_emailid');
        out.push('\nEMPLID ' + e + ' | PeopleSoft: ' + psFirst + (psPref ? ' (pref ' + psPref + ')' : '') + ' ' + psLast +
            ' | email=' + (psEmail || '-') + ' | row ' + ps.sys_created_on.getDisplayValue());
    } else out.push('\nEMPLID ' + e + ' | PeopleSoft: NOT IN RECENT IMPORT ROWS');
    var u = new GlideRecord('sys_user');
    u.addQuery('u_employee_id', e);
    u.orderByDesc('active');
    u.query();
    while (u.next()) {
        var em = norm(u.getValue('email')), uid = norm(u.getValue('user_name'));
        var f = norm(u.getValue('first_name')), l = norm(u.getValue('last_name'));
        var m = [];
        if (psEmail && (norm(psEmail) == em || norm(psEmail) == uid)) m.push('email');
        if (psLast && norm(psLast) == l && (norm(psFirst) == f || norm(psPref) == f)) m.push('name');
        else if (psLast && norm(psLast) == l) m.push('last name');
        out.push('    ' + (u.getValue('active') == '1' ? 'ACTIVE  ' : 'inactive') + ' | ' + u.getValue('user_name') + ' | ' +
            u.getValue('name') + ' | email=' + (u.getValue('email') || '-') + ' | last login=' + (u.last_login_time.getDisplayValue() || 'never') +
            ' | matches PS: ' + (m.length ? m.join('+') : 'NO'));
    }
});
gs.info(out.join('\n'));
