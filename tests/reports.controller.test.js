'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { openDatabase } = require('../backend/database');
const controller = require('../backend/controllers/reports.controller');

test('Etapa 9: controller entrega overview e CSV com cabeçalhos de exportação', () => {
  const { db } = openDatabase({ filename: ':memory:' });
  try {
    const req = { app: { locals: { db } }, query: { from: '2026-11-01', to: '2026-11-30' }, params: {} };
    let jsonBody;
    const jsonRes = { json(body) { jsonBody = body; return this; } };
    controller.overview(req, jsonRes, error => { throw error; });
    assert.equal(jsonBody.success, true);
    assert.equal(jsonBody.data.summary.revenue_cents, 0);

    req.params.type = 'sales';
    let body;
    const headers = {};
    const csvRes = {
      setHeader(name, value) { headers[name] = value; return this; },
      status(code) { this.statusCode = code; return this; },
      send(value) { body = value; return this; }
    };
    controller.exportCsv(req, csvRes, error => { throw error; });
    assert.equal(csvRes.statusCode, 200);
    assert.match(headers['Content-Type'], /text\/csv/);
    assert.match(headers['Content-Disposition'], /de-minas-sales/);
    assert.ok(body.startsWith('\uFEFF'));
    assert.match(body, /Venda/);
  } finally { db.close(); }
});
