// Finds the Entra duplicate report pieces (Script Include + Report Source) on any instance,
// by content rather than by name, and any deleted copies. Run in Scripts - Background (Global).
gs.info('Instance: ' + gs.getProperty('instance_name'));
var si = new GlideRecord('sys_script_include');
si.addQuery('script', 'CONTAINS', 'getEntraDuplicateIds');
si.query();
gs.info('Script Includes found: ' + si.getRowCount());
while (si.next()) {
  gs.info('SI: ' + si.name + ' | ' + si.sys_id + ' | ' + si.sys_scope.getDisplayValue());
}
var rs = new GlideRecord('sys_report_source');
rs.addQuery('filter', 'CONTAINS', 'DuplicateUserUtil');
rs.query();
gs.info('Report Sources found: ' + rs.getRowCount());
while (rs.next()) {
  gs.info('RS: ' + rs.name + ' | ' + rs.sys_id);
}
var del = new GlideRecord('sys_audit_delete');
del.addQuery('tablename', 'IN', 'sys_script_include,sys_report_source');
del.addQuery('payload', 'CONTAINS', 'DuplicateUserUtil');
del.query();
gs.info('Deleted records found: ' + del.getRowCount());
while (del.next()) {
  gs.info('DEL: ' + del.tablename + ' | ' + del.sys_created_on + ' | ' + del.sys_created_by);
}
