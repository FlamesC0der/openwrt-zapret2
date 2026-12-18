// SPDX-License-Identifier: MIT
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// Load the LuCI view without starting any RPC calls or rendering the page.
const file = process.argv[2] || path.join(__dirname,
	'../luci-app-zapret2/htdocs/luci-static/resources/view/zapret2/blockcheck.js');
const load = new Function('view', 'rpc', '_', fs.readFileSync(file, 'utf8'));
const { parseSummary, scanState } = load({ extend: v => v }, { declare() {} }, s => s);

assert.equal(scanState({ log: 'old log' }), null);
const progress = {
	domains: 'one.test two.test', tests: '1111', ipvs: '46', attempts: 230,
	done: { http: 4, https_tls12: 3, https_tls13: 3 },
	current: { protocol: 'https_tls12', domain: 'two.test', ip: '6' }
};
const running = scanState({ running: true, no_quic: true, progress });
assert.equal(running.done, 10);
assert.equal(running.total, 12);
assert.equal(running.active, 'HTTPS (TLS 1.2)');
assert.deepEqual(running.checks.map(c => c.phase), ['done', 'active', 'waiting', 'skip']);
const stopped = scanState({ running: false, no_quic: true, progress });
assert.equal(stopped.active, null);
assert.equal(stopped.done, 10);
assert.deepEqual(stopped.checks.map(c => c.phase), ['done', 'stopped', 'stopped', 'skip']);
const skipped = scanState({ running: false, no_quic: true, no_tls13: true,
	progress: { ...progress, tests: '0011', done: {}, current: null } });
assert.equal(skipped.total, 0);
assert.deepEqual(skipped.checks.map(c => c.phase), ['skip', 'skip']);
const finished = scanState({ running: false, progress: {
	...progress, ipvs: '4', tests: '0100', done: { https_tls12: 2 }, current: null, summary: true
} });
assert.equal(finished.total, 2);
assert.equal(finished.done, 2);
assert.equal(finished.checks[0].phase, 'done');
console.log('ok               blockcheck2 progress');

const trial = '- curl_test_http ipv4 a.test : nfqws2 --trial';
assert.deepEqual(parseSummary({ log: trial }), []);

const log = [
	trial,
	'* SUMMARY',
	'curl_test_https_tls12 ipv4 a.test : nfqws2 --first',
	'curl_test_https_tls12 ipv4 a.test : nfqws2 --first',
	'curl_test_https_tls12 ipv4 a.test : nfqws2 --second',
	'curl_test_https_tls12 ipv4 b.test : nfqws2 --second',
	'curl_test_https_tls12 ipv6 a.test : nfqws2 not working',
	'curl_test_https_tls13 ipv4 b.test : test aborted, no reason to continue. curl code 28',
	'curl_test_http ipv4 a.test : working without bypass',
	'curl_test_http3 ipv6 b.test : nfqws2 --payload=quic_initial --lua-desync=send:ipfrag',
	'',
	'* COMMON',
	'curl_test_https_tls12 ipv4 : nfqws2 --second',
	'',
	'* COVERAGE',
	'2/2 : curl_test_https_tls12 ipv4 : nfqws2 --second'
].join('\n');

const groups = parseSummary({ log });
assert.equal(groups.length, 5);
assert.deepEqual(groups[0].options, [
	['--second', new Set(['a.test', 'b.test'])],
	['--first', new Set(['a.test'])]
]);
assert.equal(groups[1].ip, '6');
assert.deepEqual([...groups[1].failed], ['a.test']);
assert.deepEqual([...groups[2].aborted], ['b.test']);
assert.deepEqual([...groups[3].direct], ['a.test']);
assert.equal(groups[4].protocol, 'http3');
assert.equal(groups[4].options[0][0], '--payload=quic_initial --lua-desync=send:ipfrag');

// The beginning of a long summary can travel separately from the end of the log.
const summary = 'curl_test_http ipv4 a.test : nfqws2 --ok\ncurl_test_http ipv4 b.test : nfqws2 --partial';
const truncated = parseSummary({ log: 'tail', summary, truncated: true });
assert.deepEqual(truncated[0].options, [['--ok', new Set(['a.test'])]]);
console.log('ok               blockcheck2 summary');
