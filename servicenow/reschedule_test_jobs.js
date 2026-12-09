/**
 * Background script (GLOBAL scope, Test): moves jobs 3-6 to business hours today and adds
 * a job that runs the PeopleSoft import between 4 and 5 (the 01:00 import won't happen in the day).
 *
 *   10:00  3 - PS cleanup - EXECUTE (full)        ~1-1.5 hrs (dev: 73 min for 3,090 users)
 *   12:00  4 - Confirm root cause (after cleanup)  ~1 min
 *   12:15  4b - Run PeopleSoft import (Execute Now on MECK Employee Location Update)  ~10-20 min
 *   13:15  5 - Validate import run                 ~1 min
 *   13:30  6 - Confirm root cause (after re-import) ~1 min
 *
 * Safety: job 3 is only scheduled if its script has MODE = 'execute', MAX_USERS = 0, exactly one
 * MANUAL_MAP block, and the expected number of uncommented pairs. Otherwise nothing is changed.
 * Times in the past are refused (a Run Once job with a past time fires immediately).
 */
var DAY = '2026-12-09';
var EXPECTED_PAIRS = 3;
var IMPORT_JOB = 'MECK Employee Location Update';
var plan = [
    { name: '3 - 269768 - PS cleanup - EXECUTE (full)',            time: '10:00:00' },
    { name: '4 - 269768 - Confirm root cause (after cleanup)',     time: '12:00:00' },
    { name: '4b - 269768 - Run PeopleSoft import',                 time: '12:15:00', create: true },
    { name: '5 - 269768 - Validate import run (after 01:00 import)', time: '13:15:00' },
    { name: '6 - 269768 - Confirm root cause (after re-import)',   time: '13:30:00' }
];

// ---- Pre-checks ----
var problems = [];
var j3 = new GlideRecord('sysauto_script');
if (!j3.get('name', plan[0].name)) problems.push('Job 3 not found');
else {
    var s = j3.getValue('script');
    if (!/var MODE = 'execute'/.test(s)) problems.push("Job 3 MODE is not 'execute'");
    if (!/var MAX_USERS = 0;/.test(s)) problems.push('Job 3 MAX_USERS is not 0');
    var blocks = s.split('var MANUAL_MAP').length - 1;
    if (blocks !== 1) problems.push('Job 3 has ' + blocks + ' MANUAL_MAP blocks (expected 1)');
    var st = s.indexOf('var MANUAL_MAP'), en = s.indexOf('};', st);
    var pairs = s.substring(st, en).split('\n').filter(function (l) { return /^\s*'[0-9a-f]{32}'\s*:/.test(l); }).length;
    if (pairs !== EXPECTED_PAIRS) problems.push('Job 3 has ' + pairs + ' uncommented MANUAL_MAP pairs (expected ' + EXPECTED_PAIRS + ')');
}
var imp = new GlideRecord('scheduled_import_set');
if (!imp.get('name', IMPORT_JOB)) problems.push('Scheduled import "' + IMPORT_JOB + '" not found');

var now = new GlideDateTime();
var times = plan.map(function (p) {
    var t = new GlideDateTime();
    t.setDisplayValue(DAY + ' ' + p.time, 'yyyy-MM-dd HH:mm:ss');
    if (t.before(now)) problems.push(p.name + ' time ' + t.getDisplayValue() + ' is in the past');
    return t;
});

if (problems.length) {
    gs.info('NOTHING CHANGED. Fix these first:\n  - ' + problems.join('\n  - '));
} else {
    var admin = new GlideRecord('sys_user');
    admin.get('user_name', 'admin');

    plan.forEach(function (p, i) {
        var gr = new GlideRecord('sysauto_script');
        var exists = gr.get('name', p.name);
        if (!exists && !p.create) { gs.info('Skipped (not found): ' + p.name); return; }
        if (!exists) {
            gr.initialize();
            gr.setValue('name', p.name);
            gr.setValue('script',
                "var imp = new GlideRecord('scheduled_import_set');\n" +
                "if (imp.get('name', '" + IMPORT_JOB + "')) {\n" +
                "    SncTriggerSynchronizer.executeNow(imp);\n" +
                "    gs.info('269768: started scheduled import " + IMPORT_JOB + "');\n" +
                "} else gs.error('269768: scheduled import not found: " + IMPORT_JOB + "');\n");
        }
        gr.setValue('run_type', 'once');
        gr.setValue('run_start', times[i].getValue());
        gr.setValue('run_as', admin.getUniqueValue());
        gr.setValue('active', true);
        var id = exists ? gr.update() : gr.insert();
        gs.info((exists ? 'Rescheduled ' : 'Created ') + p.name + ' | runs ' + times[i].getDisplayValue() + ' | ' + id);
    });
    gs.info('Done. Check Script Log Statements after each time above.');
}
