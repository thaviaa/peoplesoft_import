/**
 * merge_user_pairs.js  (ADO 269768 follow-up)
 * Scripts - Background, Global. Merges confirmed duplicate pairs of sys_user records:
 * re-points every reference (tasks, approvals, assets, manager fields, ...), moves group
 * memberships and directly assigned roles, copies the Employee ID if the survivor has none,
 * then retires the other record (delete or deactivate).
 *
 * MODE = 'report'  -> no changes. For each pair prints both records with last login,
 *                     reference counts, groups and roles, and a suggested survivor.
 * MODE = 'execute' -> merges. Only pairs with `keep` set ('a' or 'b') are merged.
 *
 * Retire options per pair:
 *   'delete'     record created by the PeopleSoft import (not in Entra). Deleted like the cleanup.
 *   'deactivate' Entra-provisioned record. Set inactive + locked out, NOT deleted, because Entra
 *                owns it: ask the Identity team to disable/remove that Entra account, or the next
 *                provisioning sync can reactivate it.
 *
 * Before execute: export the records as XML (the report prints a list URL).
 */
var MODE = 'report';      // 'report' | 'execute'
var SAMPLE_REFS = 8;      // reference tables to show per record in the report

// keep: '' = decide after report, 'a' or 'b' = record to keep. retire: 'delete' | 'deactivate'
var PAIRS = [
    // PeopleSoft-created (created by admin ~01:00, no email): keep the Entra record (b), delete a
    { name: 'Corinna Nikodem',  a: '5a843bcec3764710828b8dd9d0013195', b: 'c8ff0e309733995030aab2a3f153afeb', keep: 'b', retire: 'delete' },
    { name: 'Sherrill Baucom',  a: '8e61bada938b8b500aae32d51bba10e0', b: '4ef19e309773995030aab2a3f153af1f', keep: 'b', retire: 'delete' },
    { name: 'Starasia Daniels', a: 'ec71361e938b8b500aae32d51bba1084', b: 'f19c3ac647637e1050edcb94116d430a', keep: 'b', retire: 'delete' },

    // Entra-provisioned duplicates: survivor chosen from the 12/11 report (login, references, groups)
    { name: 'Amore Mccullough',         a: 'e38edf20970b251008747da71153afec', b: 'e3eed69f972df110cc467d021153af48', keep: 'a', retire: 'deactivate' },
    { name: 'Candi Harper',             a: '021384f9938c93100aae32d51bba10f3', b: 'd240daf09733995030aab2a3f153af2c', keep: 'b', retire: 'deactivate' },   // a = library account with personal email as User ID
    { name: 'Emmanuel Burford',         a: '2661193947a412d050edcb94116d4385', b: '8a56ae6b930b5a1045f3b1266aba10e6', keep: 'a', retire: 'deactivate' },   // b = typo account
    { name: 'Eric Waldron',             a: 'a7e9a1bc978ea95064a937671153afe0', b: 'e0e900c093d096100aae32d51bba10b6', keep: 'a', retire: 'deactivate' },
    { name: 'Jasmine Gaddy',            a: '0acb633597f93150cc467d021153af47', b: '9b91d2bc9733995030aab2a3f153af20', keep: 'a', retire: 'deactivate' },
    { name: 'Kandi Peterson',           a: '24059f7947731a1050edcb94116d4309', b: '2df57f14c3667294828b8dd9d00131c7', keep: 'a', retire: 'deactivate' },   // a = more recent login; confirm primary UPN with Identity
    { name: 'Lavanya Gangadi',          a: '1827c0209789c21064a937671153af27', b: 'a0d63b699701a19030aab2a3f153af43', keep: 'b', retire: 'deactivate' },   // a = typo account
    { name: 'Lissette Ordonez',         a: '701aadbc978ea95064a937671153af64', b: 'd695e49d9791bd9030aab2a3f153af69', keep: 'a', retire: 'deactivate' },
    { name: 'Miriam De Godoy Warfield', a: 'd63ea480478d66d050edcb94116d433d', b: 'd688946d4758c35450edcb94116d4356', keep: 'a', retire: 'deactivate' },
    { name: 'Tyler Robinson',           a: 'd1405f4747af835050edcb94116d4351', b: 'd7d52c814701835050edcb94116d4398', keep: 'b', retire: 'deactivate' }
];

// MOVE_ACCESS: move group memberships / direct roles to the kept account. Set false when the
// retired account is an OLD inactive account (its access is stale; don't grant it to the active one).
var MOVE_ACCESS = true;
// Activity/log tables: not re-pointed (history of who clicked what stays on the old record).
var NO_REPOINT = ['sys_ui_navigator_history', 'sys_ui_recent_selection', 'text_search', 'sys_push_request',
    'ua_app_usage', 'ua_ct_usage', 'ua_sp_usage', 'sp_log', 'sys_search_event', 'sys_search_autocomplete_query_event',
    'sys_query_string_log', 'sys_user_login_history', 'sys_user_role_history', 'sys_user_presence', 'cxs_relevant_doc', 'kb_use'];

var SKIP_TABLES = ['sys_audit', 'sys_history_line', 'sys_history_set', 'syslog', 'sys_email',
    'sys_journal_field', 'sys_attachment', 'sys_user_preference', 'sys_user_session',
    'sys_rollback_sequence', 'sys_import_set_row', 'sys_update_xml', 'sys_cache_flush'];
var SKIP_PREFIXES = ['ts_', 'v_', 'syslog', 'sys_rollback', 'sys_history', 'sys_audit'];
var OWNED_TABLES = ['cmn_notif_device', 'cmn_notif_message', 'live_notification'];

var execute = (MODE === 'execute');
var out = ['MODE = ' + MODE + (execute ? '' : '  (no changes made)'), 'Instance: ' + gs.getProperty('instance_name')];
var totals = { merged: 0, skipped: 0, refs: 0, groups: 0, roles: 0, deleted: 0, deactivated: 0 };

function skipTable(t) {
    if (SKIP_TABLES.indexOf(t) > -1) return true;
    for (var i = 0; i < SKIP_PREFIXES.length; i++) if (t.indexOf(SKIP_PREFIXES[i]) === 0) return true;
    return false;
}

var refFields = [];
var d = new GlideRecord('sys_dictionary');
d.addQuery('internal_type', 'reference');
d.addQuery('reference', 'sys_user');
d.query();
while (d.next()) {
    var t = d.getValue('name'), f = d.getValue('element');
    if (!t || !f || skipTable(t)) continue;
    var probe = new GlideRecord(t);
    if (probe.isValid() && probe.isValidField(f)) refFields.push({ t: t, f: f });
}

// Reference counts for every record in PAIRS, one query per reference field
var REFS = {};
function buildRefCounts(ids) {
    ids.forEach(function (id) { REFS[id] = { total: 0, byTable: {} }; });
    refFields.forEach(function (fd) {
        if (OWNED_TABLES.indexOf(fd.t) > -1) return;
        var ga = new GlideAggregate(fd.t);
        ga.addQuery(fd.f, 'IN', ids.join(','));
        ga.addAggregate('COUNT');
        ga.groupBy(fd.f);
        ga.query();
        while (ga.next()) {
            var id = ga.getValue(fd.f), c = parseInt(ga.getAggregate('COUNT'), 10);
            if (REFS[id] && c) { REFS[id].byTable[fd.t + '.' + fd.f] = c; REFS[id].total += c; }
        }
    });
}
function countRefs(id) { return REFS[id] || { total: 0, byTable: {} }; }

function listOf(table, userId, field) {
    var names = [];
    var g = new GlideRecord(table);
    g.addQuery('user', userId);
    if (table === 'sys_user_has_role') g.addQuery('inherited', false);
    g.query();
    while (g.next()) names.push(g[field].getDisplayValue());
    return names;
}

function describe(u, refs) {
    var top = Object.keys(refs.byTable).sort(function (x, y) { return refs.byTable[y] - refs.byTable[x]; })
        .slice(0, SAMPLE_REFS).map(function (k) { return k + '=' + refs.byTable[k]; }).join(', ');
    var groups = listOf('sys_user_grmember', u.getUniqueValue(), 'group');
    var roles = listOf('sys_user_has_role', u.getUniqueValue(), 'role');
    return u.getValue('user_name') + ' | email=' + (u.getValue('email') || '-') + ' | emplid=' + (u.getValue('u_employee_id') || '-') +
        ' | active=' + u.getValue('active') + ' | last login=' + (u.last_login_time.getDisplayValue() || 'never') +
        ' | created=' + u.sys_created_on.getDisplayValue() + ' by ' + u.getValue('sys_created_by') +
        '\n        refs=' + refs.total + (top ? ' (' + top + ')' : '') +
        '\n        groups=' + groups.length + (groups.length ? ' [' + groups.join(', ') + ']' : '') +
        ' | direct roles=' + roles.length + (roles.length ? ' [' + roles.join(', ') + ']' : '');
}

function suggest(a, b, ra, rb) {
    var la = a.getValue('last_login_time') || '', lb = b.getValue('last_login_time') || '';
    if (la != lb) return (la > lb ? 'a' : 'b') + ' (more recent login)';
    if (ra.total != rb.total) return (ra.total > rb.total ? 'a' : 'b') + ' (more references)';
    return (a.getValue('sys_created_on') < b.getValue('sys_created_on') ? 'a' : 'b') + ' (older record)';
}

function moveMembership(gr, table, keyField, newId) {
    var ex = new GlideRecord(table);
    ex.addQuery('user', newId);
    ex.addQuery(keyField, gr.getValue(keyField));
    ex.query();
    if (!ex.hasNext()) {
        var ins = new GlideRecord(table);
        ins.initialize();
        ins.setValue('user', newId);
        ins.setValue(keyField, gr.getValue(keyField));
        ins.insert();
    }
    gr.deleteRecord();
}

function merge(oldId, newId) {
    // only the fields that actually reference oldId (from the counts), plus owned tables
    var touched = REFS[oldId] ? Object.keys(REFS[oldId].byTable) : null;
    refFields.forEach(function (fd) {
        var isOwned = OWNED_TABLES.indexOf(fd.t) > -1;
        if (touched && !isOwned && touched.indexOf(fd.t + '.' + fd.f) < 0) return;
        if (!isOwned && NO_REPOINT.indexOf(fd.t) > -1) return;
        var isAccess = (fd.t === 'sys_user_grmember' || fd.t === 'sys_user_has_role') && fd.f === 'user';
        if (isAccess && !MOVE_ACCESS) return;
        var gr = new GlideRecord(fd.t);
        gr.addQuery(fd.f, oldId);
        gr.query();
        while (gr.next()) {
            if (isOwned) { gr.deleteRecord(); continue; }
            if (fd.t === 'sys_user_grmember' && fd.f === 'user') { moveMembership(gr, 'sys_user_grmember', 'group', newId); totals.groups++; }
            else if (fd.t === 'sys_user_has_role' && fd.f === 'user') {
                if (gr.getValue('inherited') == '1') continue;
                moveMembership(gr, 'sys_user_has_role', 'role', newId); totals.roles++;
            } else {
                gr.setValue(fd.f, newId);
                gr.setWorkflow(false);
                gr.update();
                totals.refs++;
            }
        }
    });
}

var allIds = [];
var pairIds = [];
PAIRS.forEach(function (p) { pairIds.push(p.a, p.b); });
buildRefCounts(pairIds);
PAIRS.forEach(function (p, i) {
    var a = new GlideRecord('sys_user'), b = new GlideRecord('sys_user');
    var lines = ['', (i + 1) + '. ' + p.name + '  [keep=' + (p.keep || 'not set') + ', retire=' + p.retire + ']'];
    if (!a.get(p.a) || !b.get(p.b)) {
        lines.push('   SKIP: record not found (a=' + a.isValidRecord() + ', b=' + b.isValidRecord() + ')');
        totals.skipped++; out.push(lines.join('\n')); return;
    }
    allIds.push(p.a, p.b);
    var ra = countRefs(p.a), rb = countRefs(p.b);
    lines.push('   a: ' + describe(a, ra));
    lines.push('   b: ' + describe(b, rb));
    lines.push('   suggested keep: ' + suggest(a, b, ra, rb));
    var ea = a.getValue('u_employee_id'), eb = b.getValue('u_employee_id');
    if (ea && eb && ea != eb) lines.push('   WARNING: different Employee IDs, probably not the same person. Not merged.');
    var loginRisk = false;
    if (p.keep === 'a' || p.keep === 'b') {
        var kRec = p.keep === 'a' ? a : b, oRec = p.keep === 'a' ? b : a;
        var lk = kRec.getValue('last_login_time') || '', lo = oRec.getValue('last_login_time') || '';
        if (lo && lo > lk && oRec.getValue('active') == '1') {   // an already-inactive old account can't be the one they sign in with
            loginRisk = true;
            lines.push('   WARNING: the record to retire (' + oRec.getValue('user_name') + ') has the more recent login. The user may sign in with it.' +
                ' Not merged until confirmed: set keep to the other letter, or add force: true.');
        }
    }

    if (execute) {
        if (p.keep !== 'a' && p.keep !== 'b') { lines.push('   not merged: keep not set'); totals.skipped++; }
        else if (ea && eb && ea != eb) { totals.skipped++; }
        else if (loginRisk && !p.force) { lines.push('   not merged: login warning'); totals.skipped++; }
        else {
            var keep = p.keep === 'a' ? a : b, old = p.keep === 'a' ? b : a;
            var oldId = old.getUniqueValue(), newId = keep.getUniqueValue();
            merge(oldId, newId);
            if (!keep.getValue('u_employee_id') && old.getValue('u_employee_id')) {
                var emp = old.getValue('u_employee_id');
                if (p.retire === 'deactivate') { old.setValue('u_employee_id', ''); old.update(); }
                keep.setValue('u_employee_id', emp);
                keep.update();
                lines.push('   employee ID ' + emp + ' copied to kept record');
            }
            var r = new GlideRecord('sys_user');
            if (r.get(oldId)) {
                if (p.retire === 'delete') { r.deleteRecord(); totals.deleted++; lines.push('   MERGED: kept ' + keep.getValue('user_name') + ', deleted ' + old.getValue('user_name')); }
                else {
                    r.setValue('active', false);
                    r.setValue('locked_out', true);
                    // same Employee ID on the retired account: clear it so the PeopleSoft import
                    // and duplicate reports only see the kept account
                    if (r.getValue('u_employee_id') && r.getValue('u_employee_id') == keep.getValue('u_employee_id')) r.setValue('u_employee_id', '');
                    r.update();
                    totals.deactivated++;
                    lines.push('   MERGED: kept ' + keep.getValue('user_name') + ', deactivated ' + old.getValue('user_name') + ' (ask Identity to disable it in Entra)');
                }
            }
            totals.merged++;
        }
    }
    out.push(lines.join('\n'));
});

out.push('\nBackup before execute (Export > XML):\n' + gs.getProperty('glide.servlet.uri') +
    'sys_user_list.do?sysparm_query=' + encodeURIComponent('sys_idIN' + allIds.join(',')));
if (execute) out.push('\nTotals: merged=' + totals.merged + ', skipped=' + totals.skipped + ', refs re-pointed=' + totals.refs +
    ', groups moved=' + totals.groups + ', roles moved=' + totals.roles + ', deleted=' + totals.deleted + ', deactivated=' + totals.deactivated);
gs.info(out.join('\n'));
