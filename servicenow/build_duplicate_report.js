/**
 * build_duplicate_report.js  (ADO 269768)
 * Run ONCE in meckncdev: Scripts - Background, scope = global.
 *
 * Builds the "Entra duplicate users" report pieces in a NEW update set:
 *   1. Update set  "MECK - AT - 269768 - Duplicate Report" (Global), made current
 *   2. Script Include DuplicateUserUtil (Global, all scopes, sandbox/client callable)
 *   3. Report Source  "Entra duplicate users" on sys_user
 * Each record is confirmed in the update set (forced in if not captured).
 * Safe to re-run: reuses the update set and updates existing records.
 *
 * NOT built here: the Platform Analytics visualization (build it in the designer
 * with this update set current, see docs/entra-duplicate-report-setup.md 3b).
 */
(function () {
    var US_NAME = 'MECK - AT - 269768 - Duplicate Report';
    var SI_NAME = 'DuplicateUserUtil';
    var RS_NAME = 'Entra duplicate users';
    var RS_FILTER = 'sys_idINjavascript:new DuplicateUserUtil().getEntraDuplicateIds()^ORDERBYname';
    var SI_SCRIPT = [
        "/**",
        " * Script Include: DuplicateUserUtil   (Global scope)",
        " *   Accessible from: All application scopes",
        " *   Client callable / Sandbox enabled: true  (required to use it in a report filter)",
        " *",
        " * Returns sys_ids of users that HAVE a User ID and share an Employee ID or an",
        " * email with at least one other user that has a User ID (Entra-side duplicates).",
        " *",
        " * Used by the Dynamic Filter Option \"Entra duplicate users\" on sys_user, so a",
        " * report can use: Sys ID  is (dynamic)  Entra duplicate users",
        " */",
        "var DuplicateUserUtil = Class.create();",
        "DuplicateUserUtil.prototype = {",
        "    initialize: function () {},",
        "",
        "    getEntraDuplicateIds: function () {",
        "        var ids = {};",
        "        this._collect('u_employee_id', ids);",
        "        this._collect('email', ids);",
        "        // Comma-separated string: works in list filters, report sources and",
        "        // Platform Analytics data sources (some reject arrays and show \"IN NULL\").",
        "        return Object.keys(ids).join(',');",
        "    },",
        "",
        "    _collect: function (field, ids) {",
        "        var keys = [];",
        "        var ga = new GlideAggregate('sys_user');",
        "        ga.addNotNullQuery(field);",
        "        ga.addNotNullQuery('user_name');",
        "        ga.addAggregate('COUNT', field);",
        "        ga.groupBy(field);",
        "        ga.addHaving('COUNT', '>', '1');",
        "        ga.query();",
        "        while (ga.next()) keys.push(ga.getValue(field));",
        "",
        "        for (var i = 0; i < keys.length; i += 500) {",
        "            var gr = new GlideRecord('sys_user');",
        "            gr.addQuery(field, 'IN', keys.slice(i, i + 500).join(','));",
        "            gr.addNotNullQuery('user_name');",
        "            gr.query();",
        "            while (gr.next()) ids[gr.getUniqueValue()] = true;",
        "        }",
        "    },",
        "",
        "    type: 'DuplicateUserUtil'",
        "};"
    ].join('\n');

    if (gs.getCurrentApplicationId() != 'global') {
        gs.info('STOP: switch the application scope to Global and run again.');
        return;
    }
    gs.info('Instance: ' + gs.getProperty('instance_name'));

    // 1. Update set
    var us = new GlideRecord('sys_update_set');
    us.addQuery('name', US_NAME);
    us.addQuery('state', 'in progress');
    us.query();
    var usId;
    if (us.next()) {
        usId = us.getUniqueValue();
        gs.info('Update set exists, reusing: ' + usId);
    } else {
        us.initialize();
        us.setValue('name', US_NAME);
        us.setValue('application', 'global');
        us.setValue('state', 'in progress');
        us.setValue('description', 'ADO 269768: Entra duplicate users report (DuplicateUserUtil + Report Source + visualization).');
        usId = us.insert();
        gs.info('Created update set: ' + usId);
    }
    new GlideUpdateSet().set(usId);
    gs.info('Current update set is now: ' + US_NAME);

    function setIf(gr, field, value) {
        if (gr.isValidField(field)) gr.setValue(field, value);
    }

    function ensureCaptured(gr) {
        var key = gr.getTableName() + '_' + gr.getUniqueValue();
        var x = new GlideRecord('sys_update_xml');
        x.addQuery('name', key);
        x.addQuery('update_set', usId);
        x.query();
        if (!x.hasNext()) {
            new GlideUpdateManager2().saveRecord(gr);
            x.query();
        }
        gs.info('   in update set: ' + (x.hasNext() ? 'YES' : 'NO (add it manually: open record > Add to Update Set)'));
    }

    // 2. Script Include
    var si = new GlideRecord('sys_script_include');
    si.addQuery('name', SI_NAME);
    si.query();
    var siNew = !si.next();
    if (siNew) si.initialize();
    si.setValue('name', SI_NAME);
    setIf(si, 'api_name', 'global.' + SI_NAME);
    si.setValue('script', SI_SCRIPT);
    si.setValue('active', true);
    setIf(si, 'access', 'public');          // Accessible from: All application scopes
    setIf(si, 'client_callable', true);
    setIf(si, 'sandbox_callable', true);    // "Sandbox enabled" on newer releases
    setIf(si, 'description', 'ADO 269768: returns sys_ids of users with a User ID that share an Employee ID or email (Entra-side duplicates). Used by Report Source "Entra duplicate users".');
    if (siNew) si.insert(); else si.update();
    gs.info((siNew ? 'Created' : 'Updated') + ' Script Include ' + SI_NAME + ': ' + si.getUniqueValue());
    ensureCaptured(si);

    // Quick test of the Script Include
    try {
        var ids = new DuplicateUserUtil().getEntraDuplicateIds();
        gs.info('   test: getEntraDuplicateIds() returned ' + (ids ? ids.split(',').length : 0) + ' users');
    } catch (e) {
        gs.info('   test failed: ' + e);
    }

    // 3. Report Source
    var rs = new GlideRecord('sys_report_source');
    rs.addQuery('name', RS_NAME);
    rs.query();
    var rsNew = !rs.next();
    if (rsNew) rs.initialize();
    rs.setValue('name', RS_NAME);
    rs.setValue('table', 'sys_user');
    rs.setValue('filter', RS_FILTER);
    if (rsNew) rs.insert(); else rs.update();
    gs.info((rsNew ? 'Created' : 'Updated') + ' Report Source ' + RS_NAME + ': ' + rs.getUniqueValue());
    ensureCaptured(rs);

    gs.info('DONE. Next: build the visualization in Platform Analytics with this update set current, then mark it Complete.');
})();
