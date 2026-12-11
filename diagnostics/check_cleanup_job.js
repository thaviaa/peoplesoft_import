// Did the one-time cleanup job run? Read-only. Scripts - Background, Global.
var JOB = '1 - 269768 - PS blank User ID cleanup (one-time)';
var SINCE = '2026-12-10 20:00:00';   // your time zone
gs.info('Instance: ' + gs.getProperty('instance_name') + ' | now ' + new GlideDateTime().getDisplayValue());

var since = new GlideDateTime();
since.setDisplayValue(SINCE, 'yyyy-MM-dd HH:mm:ss');

// 1. The job record
var j = new GlideRecord('sysauto_script');
if (!j.get('name', JOB)) {
  gs.info('JOB NOT FOUND: ' + JOB);
} else {
  gs.info('Job ' + j.sys_id + ' | active=' + j.active + ' | run_type=' + j.run_type +
    ' | run_start=' + j.run_start.getDisplayValue() + ' | run_as=' + j.run_as.getDisplayValue() +
    ' | updated=' + j.sys_updated_on.getDisplayValue() + ' by ' + j.sys_updated_by);
  var s = j.getValue('script') || '';
  gs.info('  script: execute=' + (s.indexOf("var MODE = 'execute';") > -1) +
    ' | MAX_USERS=0 ' + (s.indexOf('var MAX_USERS = 0;') > -1) + ' | length=' + s.length);

  // 2. Its trigger (exists only while waiting / running)
  var t = new GlideRecord('sys_trigger');
  t.addQuery('document_key', j.sys_id);
  t.query();
  gs.info('  sys_trigger rows: ' + t.getRowCount());
  while (t.next()) {
    gs.info('  trigger: next_action=' + t.next_action.getDisplayValue() + ' | state=' + t.state.getDisplayValue() +
      ' | claimed_by=' + t.claimed_by + ' | trigger_type=' + t.trigger_type.getDisplayValue());
  }
}

// 3. Cleanup output in the log
var l = new GlideRecord('syslog');
l.addQuery('sys_created_on', '>=', since);
l.addQuery('message', 'CONTAINS', 'PS copies');
l.orderByDesc('sys_created_on');
l.setLimit(3);
l.query();
gs.info('Log entries with "PS copies" since ' + SINCE + ': ' + l.getRowCount());
while (l.next()) gs.info('  ' + l.sys_created_on.getDisplayValue() + ' | ' + l.getValue('message').substring(0, 400));

// 4. Errors logged by scheduled scripts since then
var e = new GlideRecord('syslog');
e.addQuery('sys_created_on', '>=', since);
e.addQuery('level', 2);
e.addQuery('message', 'CONTAINS', '269768').addOrCondition('source', 'CONTAINS', 'sysauto');
e.setLimit(5);
e.query();
gs.info('Related errors: ' + e.getRowCount());
while (e.next()) gs.info('  ' + e.sys_created_on.getDisplayValue() + ' | ' + e.source + ' | ' + e.getValue('message').substring(0, 300));

// 5. Effect on data
var del = new GlideAggregate('sys_audit_delete');
del.addQuery('tablename', 'sys_user');
del.addQuery('sys_created_on', '>=', since);
del.addAggregate('COUNT');
del.query();
gs.info('sys_user records deleted since ' + SINCE + ': ' + (del.next() ? del.getAggregate('COUNT') : 0));

var b = new GlideAggregate('sys_user');
b.addNullQuery('user_name');
b.addNotNullQuery('u_employee_id');
b.addAggregate('COUNT');
b.query();
gs.info('Blank User ID users now: ' + (b.next() ? b.getAggregate('COUNT') : '?'));
