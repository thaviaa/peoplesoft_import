/**
 * match_blank_userid_users.js  (read-only)
 * Scripts - Background, Global. For every ACTIVE sys_user with an empty User ID, finds the
 * real user (one WITH a User ID) it most likely stands for, and prints ready-to-paste PAIRS
 * lines for cleanup/merge_user_pairs.js.
 *
 * Why: 149 of these were created in one batch on 2025-11-26 10:29 by an import whose
 * reference field (assigned_to) did not match an existing user, so it created a new user
 * from the source text. The names came out mangled, e.g.
 *   "AlbertMc McClure"     = Albert McClure       "StephaniePmith Smith" = Stephanie Smith
 *   "BryanDaSilva DaSilvaRamos" = Bryan DaSilvaRamos   "Calvin Johnson2" = Calvin Johnson
 * so exact name matching misses them. This script undoes the pattern and compares
 * letters-only keys against first+last name, full name and the User ID (before the @).
 *
 * Match levels:
 *   EXACT  cleaned name = a user's name or User ID (letters only)
 *   FUZZY  same last name, first name starts the same (3+ letters)
 * A record is AUTO-paired only if exactly one person matches. PeopleSoft copies (have an
 * Employee ID) are never auto-paired on name alone: they're listed for review.
 */
var INCLUDE_INACTIVE_TARGETS = true;   // match to inactive users too (assets of people who left)

function letters(s) { return (s || '').toLowerCase().replace(/[^a-z]/g, ''); }
function stripSuffix(l) { return l.length > 5 ? l.replace(/(jr|sr|iii|ii|ll|iv)$/, '') : l; }
function cleanName(full) {
    var parts = (full || '').trim().split(/\s+/);
    if (parts.length < 2) return { first: parts[0] || '', last: '' };
    var first = parts[0], last = parts.slice(1).join(' ');
    var lastL = last.replace(/[^A-Za-z]/g, '');
    for (var k = Math.min(lastL.length, first.length - 2); k >= 2; k--) {
        if (first.slice(-k).toLowerCase() == lastL.slice(0, k).toLowerCase()) { first = first.slice(0, -k); break; }
    }
    var tail = lastL.slice(1).toLowerCase();
    if (tail.length >= 3 && first.length > tail.length + 2 && first.toLowerCase().slice(-tail.length) == tail)
        first = first.slice(0, -(tail.length + 1));
    return { first: first, last: last.replace(/\d+$/, '') };
}

gs.info('Instance: ' + gs.getProperty('instance_name'));

// 1. Index every user that has a User ID
var exact = {}, byLast = {}, people = {};
function add(map, key, id) { if (!key || key.length < 4) return; (map[key] = map[key] || {})[id] = true; }
var u = new GlideRecord('sys_user');
u.addNotNullQuery('user_name');
if (!INCLUDE_INACTIVE_TARGETS) u.addQuery('active', true);
u.query();
while (u.next()) {
    var id = u.getUniqueValue();
    var fn = letters(u.getValue('first_name')), ln = letters(u.getValue('last_name'));
    var local = (u.getValue('user_name') || '').split('@')[0];
    var lp = local.split('.');
    people[id] = { uid: u.getValue('user_name'), active: u.getValue('active') == '1', emp: u.getValue('u_employee_id') || '',
        login: u.last_login_time.getDisplayValue() || 'never', name: u.getValue('name') };
    add(exact, fn + ln, id);
    add(exact, stripSuffix(fn + ln), id);
    add(exact, letters(u.getValue('name')), id);
    add(exact, letters(local), id);
    add(exact, stripSuffix(letters(local)), id);
    if (ln) (byLast[stripSuffix(ln)] = byLast[stripSuffix(ln)] || []).push({ id: id, first: fn });
    if (lp.length == 2) (byLast[stripSuffix(letters(lp[1]))] = byLast[stripSuffix(letters(lp[1]))] || []).push({ id: id, first: letters(lp[0]) });
}

// 2. Match each active blank-User-ID record
var res = { AUTO: [], REVIEW: [], AMBIGUOUS: [], NONE: [] };
var b = new GlideRecord('sys_user');
b.addNullQuery('user_name');
b.addQuery('active', true);
b.orderBy('name');
b.query();
while (b.next()) {
    var name = b.getValue('name') || '';
    var emp = b.getValue('u_employee_id') || '';
    var cn = cleanName(name);
    var f = letters(cn.first), l = stripSuffix(letters(cn.last));
    var found = {}, level = '';
    [f + l, letters(name), letters(name.replace(/\d+$/, ''))].forEach(function (k) {
        for (var cid in (exact[k] || {})) found[cid] = true;
    });
    if (Object.keys(found).length) level = 'EXACT';
    else if (l && f.length >= 3) {
        (byLast[l] || []).forEach(function (c) {
            if (c.first.length >= 3 && (c.first.indexOf(f.slice(0, 3)) === 0) &&
                (c.first.indexOf(f) === 0 || f.indexOf(c.first) === 0)) found[c.id] = true;
        });
        if (Object.keys(found).length) level = 'FUZZY';
    }
    var ids = Object.keys(found);
    // prefer active people if both active and inactive match
    var act = ids.filter(function (x) { return people[x].active; });
    if (act.length && act.length < ids.length) ids = act;
    // the same Employee ID always wins
    if (emp) {
        var same = ids.filter(function (x) { return people[x].emp == emp; });
        if (same.length) ids = same;
    }
    var rec = { id: b.getUniqueValue(), name: name, emp: emp, clean: cn.first + ' ' + cn.last, level: level, ids: ids,
        by: b.getValue('sys_created_by'), on: b.sys_created_on.getDisplayValue() };
    var diffEmp = emp && ids.length == 1 && people[ids[0]].emp && people[ids[0]].emp != emp;
    if (!ids.length) res.NONE.push(rec);
    else if (ids.length > 1) res.AMBIGUOUS.push(rec);
    else if (emp || diffEmp) res.REVIEW.push(rec);
    else res.AUTO.push(rec);
}

function show(r) {
    var head = r.name + (r.clean.trim() != r.name ? '  (read as "' + r.clean.trim() + '")' : '') + ' | emplid=' + (r.emp || '-') +
        ' | ' + r.level + ' | ' + r.id;
    return [head].concat(r.ids.map(function (x) {
        var p = people[x];
        return '      -> ' + p.uid + ' | ' + p.name + ' | active=' + p.active + ' | emplid=' + (p.emp || '-') + ' | last login=' + p.login + ' | ' + x;
    })).join('\n');
}

var out = [];
out.push('Active users with empty User ID: ' + (res.AUTO.length + res.REVIEW.length + res.AMBIGUOUS.length + res.NONE.length));
out.push('  AUTO (one clear match, safe to merge):        ' + res.AUTO.length);
out.push('  REVIEW (PeopleSoft copy, name match only):    ' + res.REVIEW.length);
out.push('  AMBIGUOUS (more than one possible person):    ' + res.AMBIGUOUS.length);
out.push('  NONE (no user with a User ID matches):        ' + res.NONE.length);
gs.info(out.join('\n'));

['AUTO', 'REVIEW', 'AMBIGUOUS', 'NONE'].forEach(function (k) {
    if (!res[k].length) return;
    var lines = ['', k + ' (' + res[k].length + ')'].concat(res[k].map(show));
    for (var i = 0; i < lines.length; i += 200) gs.info(lines.slice(i, i + 200).join('\n'));
});

// 3. Ready-to-paste PAIRS for merge_user_pairs.js (a = blank record, retire by delete; b = real user, keep)
if (res.AUTO.length) {
    var pairs = res.AUTO.map(function (r) {
        return "    { name: '" + r.name.replace(/'/g, "\\'") + "', a: '" + r.id + "', b: '" + r.ids[0] + "', keep: 'b', retire: 'delete' },";
    });
    for (var j = 0; j < pairs.length; j += 150)
        gs.info('\nPAIRS for merge_user_pairs.js (AUTO only), part ' + (j / 150 + 1) + ':\n' + pairs.slice(j, j + 150).join('\n'));
}
