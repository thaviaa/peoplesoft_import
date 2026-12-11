/**
 * swap_emplid_keeper.js  (ADO 269768 follow-up, batch 4 fix-up)
 * Batch 4 ran with the first keeper rule, so in 4 all-inactive groups the Employee ID stayed on the
 * 32-hex-prefixed (Entra deleted) copy. This moves it to the clean User ID record. All records stay inactive.
 * Run from servicenow/create_swap_emplid_job.js (as System Administrator), or MODE = 'report' in Scripts - Background.
 */
var MODE = 'report';      // 'report' | 'execute'
var SWAPS = [             // [Employee ID, sys_id of the clean User ID record]
    ['120943', '9baba3c997f7d95030aab2a3f153af88'],   // skrakker@cmlibrary.org
    ['133762', '6798cbd5976c8a1064a937671153afe2'],   // Kayla.Bailey@
    ['134320', 'e51eeedc9366869045f3b1266aba1060'],   // Amy.Connick@
    ['134327', '211eeedc9366869045f3b1266aba1054']    // Rita.Grimmig@
];
var execute = MODE === 'execute', out = ['Instance: ' + gs.getProperty('instance_name') + ' | MODE=' + MODE], n = 0;
SWAPS.forEach(function (s) {
    var emp = s[0], clean = new GlideRecord('sys_user');
    if (!clean.get(s[1])) { out.push(emp + ' SKIP clean record not found'); return; }
    var cur = new GlideRecord('sys_user');
    cur.addQuery('u_employee_id', emp);
    cur.query();
    if (cur.getRowCount() != 1 || !cur.next()) { out.push(emp + ' SKIP expected exactly 1 record with this Employee ID'); return; }
    if (!/^[0-9a-f]{32}/i.test(cur.getValue('user_name')) || cur.getValue('active') == '1' || clean.getValue('active') == '1') {
        out.push(emp + ' SKIP holder is ' + cur.getValue('user_name') + ' (not a hex-prefixed inactive copy)'); return;
    }
    out.push(emp + ' | from ' + cur.getValue('user_name') + ' (' + cur.getUniqueValue() + ') -> ' + clean.getValue('user_name') + (execute ? ' | moved' : ' | would move'));
    if (execute) {
        cur.setValue('u_employee_id', '');
        cur.update();
        clean.setValue('u_employee_id', emp);
        clean.update();
    }
    n++;
});
out.push('Totals: swaps ' + (execute ? 'done=' : 'would do=') + n);
gs.info(out.join('\n'));
