/**
 * create_swap_emplid_job.js  (ADO 269768 follow-up, batch 4 fix-up)
 * Run in mecknc: Scripts - Background, scope = global, current update set = Default.
 * Creates a one-time job (run as System Administrator) that runs cleanup/swap_emplid_keeper.js in
 * EXECUTE mode: moves the Employee ID from the hex-prefixed copy to the clean User ID record in 4 groups.
 * Output: System Logs > Script Log Statements, search "Totals: swaps".
 */
(function () {
    var START_IN_MINUTES = 2;
    var JOB_NAME = '5 - 269768 - Move Employee ID to clean User ID (one-time)';
    var JOB_SCRIPT = [
    "/**",
    " * swap_emplid_keeper.js  (ADO 269768 follow-up, batch 4 fix-up)",
    " * Batch 4 ran with the first keeper rule, so in 4 all-inactive groups the Employee ID stayed on the",
    " * 32-hex-prefixed (Entra deleted) copy. This moves it to the clean User ID record. All records stay inactive.",
    " * Run from servicenow/create_swap_emplid_job.js (as System Administrator), or MODE = 'report' in Scripts - Background.",
    " */",
    "var MODE = 'execute';      // 'report' | 'execute'",
    "var SWAPS = [             // [Employee ID, sys_id of the clean User ID record]",
    "    ['120943', '9baba3c997f7d95030aab2a3f153af88'],   // skrakker@cmlibrary.org",
    "    ['133762', '6798cbd5976c8a1064a937671153afe2'],   // Kayla.Bailey@",
    "    ['134320', 'e51eeedc9366869045f3b1266aba1060'],   // Amy.Connick@",
    "    ['134327', '211eeedc9366869045f3b1266aba1054']    // Rita.Grimmig@",
    "];",
    "var execute = MODE === 'execute', out = ['Instance: ' + gs.getProperty('instance_name') + ' | MODE=' + MODE], n = 0;",
    "SWAPS.forEach(function (s) {",
    "    var emp = s[0], clean = new GlideRecord('sys_user');",
    "    if (!clean.get(s[1])) { out.push(emp + ' SKIP clean record not found'); return; }",
    "    var cur = new GlideRecord('sys_user');",
    "    cur.addQuery('u_employee_id', emp);",
    "    cur.query();",
    "    if (cur.getRowCount() != 1 || !cur.next()) { out.push(emp + ' SKIP expected exactly 1 record with this Employee ID'); return; }",
    "    if (!/^[0-9a-f]{32}/i.test(cur.getValue('user_name')) || cur.getValue('active') == '1' || clean.getValue('active') == '1') {",
    "        out.push(emp + ' SKIP holder is ' + cur.getValue('user_name') + ' (not a hex-prefixed inactive copy)'); return;",
    "    }",
    "    out.push(emp + ' | from ' + cur.getValue('user_name') + ' (' + cur.getUniqueValue() + ') -> ' + clean.getValue('user_name') + (execute ? ' | moved' : ' | would move'));",
    "    if (execute) {",
    "        cur.setValue('u_employee_id', '');",
    "        cur.update();",
    "        clean.setValue('u_employee_id', emp);",
    "        clean.update();",
    "    }",
    "    n++;",
    "});",
    "out.push('Totals: swaps ' + (execute ? 'done=' : 'would do=') + n);",
    "gs.info(out.join('\\n'));"
].join('\n');

    var ok = true;
    function stop(m) { gs.info('STOP: ' + m); ok = false; }
    gs.info('Instance: ' + gs.getProperty('instance_name'));
    if (gs.getCurrentApplicationId() != 'global') stop('switch the application scope to Global.');
    var us = new GlideRecord('sys_update_set');
    us.get(new GlideUpdateSet().get());
    gs.info('Current update set: ' + us.getValue('name'));
    if (us.getValue('name') != 'Default') stop('switch your current update set to Default.');
    if (JOB_SCRIPT.indexOf("var MODE = 'execute';") < 0) stop('embedded script is not in execute mode.');

    var admin = new GlideRecord('sys_user');
    admin.addQuery('name', 'System Administrator');
    admin.addQuery('active', true);
    admin.setLimit(1);
    admin.query();
    if (!admin.next()) admin.get('user_name', 'admin');
    if (!admin.isValidRecord()) stop('System Administrator user not found.');
    if (!ok) { gs.info('Nothing was created or changed.'); return; }

    var when = new GlideDateTime();
    when.addSeconds(START_IN_MINUTES * 60);
    var gr = new GlideRecord('sysauto_script');
    var exists = gr.get('name', JOB_NAME);
    if (!exists) gr.initialize();
    gr.setValue('name', JOB_NAME);
    gr.setValue('script', JOB_SCRIPT);
    gr.setValue('run_type', 'once');
    gr.setValue('run_start', when.getValue());
    gr.setValue('run_as', admin.getUniqueValue());
    gr.setValue('active', true);
    var id = exists ? gr.update() : gr.insert();
    gs.info((exists ? 'Updated' : 'Created') + ' job "' + JOB_NAME + '" | ' + id);
    gs.info('  runs once at ' + when.getDisplayValue() + ' as ' + admin.getValue('name') + ' (' + admin.getValue('user_name') + ')');
    gs.info('  MODE=execute');
    gs.info('Check: System Logs > Script Log Statements, search "Totals: swaps". Then deactivate this job.');
})();
