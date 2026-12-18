'use strict';
'require view';
'require rpc';
'require ui';
'require poll';
'require dom';
'require zapret2.icons as icons';

var callJobStart = rpc.declare({
	object: 'luci.zapret2',
	method: 'job_start',
	params: [ 'job', 'domains', 'scanlevel', 'ipvs', 'tests' ]
});

var callJobStop = rpc.declare({
	object: 'luci.zapret2',
	method: 'job_stop',
	params: [ 'job' ]
});

var callJobLog = rpc.declare({
	object: 'luci.zapret2',
	method: 'job_log',
	params: [ 'job' ]
});

/* the test log is written by blockcheck2.sh; it is always shown as text, never as HTML */

var TESTS = [
	[ 'http',  _('HTTP'),            'http' ],
	[ 'tls12', _('HTTPS (TLS 1.2)'), 'https_tls12' ],
	[ 'tls13', _('HTTPS (TLS 1.3)'), 'https_tls13' ],
	[ 'quic',  _('QUIC (HTTP/3)'),   'http3' ]
];

/* Each check covers a single domain, IP version and protocol. The number of
 * attempts inside a check is adaptive and cannot predict time remaining. */
function scanState(res) {
	var p = res.progress;
	if (!p)
		return null;
	var total = p.domains.trim().split(/\s+/).length * p.ipvs.length;
	var state = { checks: [], total: 0, done: 0, active: null };
	TESTS.forEach(function(test, i) {
		if (p.tests[i] !== '1')
			return;
		var skip = (test[0] === 'tls13' && res.no_tls13) || (test[0] === 'quic' && res.no_quic);
		var count = skip ? 0 : Math.min(total, p.done[test[2]] || 0);
		var active = !skip && res.running && p.current && p.current.protocol === test[2];
		var phase = skip ? 'skip' : active ? 'active' : count === total ? 'done' :
			!res.running ? 'stopped' : 'waiting';
		state.checks.push({ label: test[1], phase: phase, done: count, total: total });
		if (active)
			state.active = test[1];
		state.total += skip ? 0 : total;
		state.done += count;
	});
	return state;
}

function duration(seconds) {
	function pad(n) { return n < 10 ? '0' + n : String(n); }
	var hours = Math.floor(seconds / 3600);
	return (hours ? hours + ':' : '') + pad(Math.floor(seconds / 60) % 60) + ':' + pad(seconds % 60);
}

function protocolWidget(check) {
	var styles = {
		active:  [ 'activity', _('Testing'), icons.colors.info ],
		done:    [ 'check-circle', _('Completed'), icons.colors.ok ],
		waiting: [ 'clock', _('Waiting'), icons.colors.off ],
		skip:    [ 'ban', _('Unsupported by curl'), icons.colors.off ],
		stopped: [ 'stop', _('Incomplete'), icons.colors.warn ]
	};
	var style = styles[check.phase], color = style[2];
	var active = check.phase === 'active';
	return E('div', {
		'style': 'min-width:0;padding:.85em;border-radius:10px;border:1px solid ' +
			(active ? color + '88;background:' + color + '0e' : icons.colors.line)
	}, [
		E('div', { 'style': 'display:flex;align-items:center;justify-content:space-between;gap:.3em;flex-wrap:wrap' }, [
			E('strong', [ check.label ]),
			E('span', { 'style': 'font-variant-numeric:tabular-nums;opacity:.85' },
				[ check.phase === 'skip' ? '—' : check.done + '/' + check.total ])
		]),
		E('div', { 'style': 'margin-top:.5em;color:' + icons.ink(color) }, [ icons.label(style[0], style[1], 16) ])
	]);
}

function progressWidget(res, clock) {
	var state = scanState(res);
	if (!state)
		return [];
	var p = res.progress;
	var stopped = !res.running && res.log.indexOf('* blockcheck cancelled') >= 0;
	var complete = p.summary && state.total > 0 && state.done === state.total;
	var title = !res.running ? (stopped ? _('Stopped') : complete ? _('Completed') : _('Incomplete')) :
		p.summary ? _('Finishing the test') : state.active ? p.current.domain :
		p.dns ? _('Checking DNS') : _('Preparing tests');
	var subtitle = state.active ? state.active + ' · IPv' + p.current.ip : p.domains;
	var percent = state.total ? Math.floor(100 * state.done / state.total) : 0;
	var accent = res.running ? '#65d8ff' : complete ? '#56e1bd' : '#ffc776';
	var heading = res.running ? 'search' : stopped ? 'stop' : complete ? 'check' : 'alert';
	var ring = E('span', {
		'style': 'display:grid;place-items:center;flex:none;width:3em;height:3em;color:' + accent +
			';border-radius:50%;border:2px solid ' + accent + '55;background:' + accent + '12'
	}, [ icons.icon(heading, 22) ]);
	if (res.running && ring.animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches)
		ring.animate([{ boxShadow: '0 0 0 0 ' + accent + '50' }, { boxShadow: '0 0 0 8px ' + accent + '00' }],
			{ duration: 1600, iterations: Infinity });

	function metric(label, node) {
		return E('div', {}, [
			E('div', { 'style': 'opacity:.8;font-size:90%' }, [ label ]),
			E('strong', { 'style': 'font-size:135%;font-variant-numeric:tabular-nums' }, [ node ])
		]);
	}

	return [
		E('div', { 'style': 'margin-top:1em;padding:1.2em;border-radius:12px;color:#fff;background:linear-gradient(115deg,#162f48,#124e63)' }, [
			E('div', { 'style': 'display:flex;align-items:center;gap:1em 2em;flex-wrap:wrap' }, [
				E('div', { 'style': 'display:flex;align-items:center;gap:1em;flex:1 1 19em;min-width:0' }, [
					ring,
					E('div', { 'style': 'min-width:0;overflow-wrap:anywhere' }, [
						E('strong', { 'style': 'font-size:130%' }, [ title ]),
						E('div', { 'style': 'margin-top:.2em;opacity:.85' }, [ subtitle ])
					])
				]),
				E('div', { 'style': 'display:flex;gap:2em' }, [
					metric(_('Attempts'), String(p.attempts)),
					metric(_('Elapsed'), clock)
				])
			]),
			state.total ? E('div', { 'style': 'margin-top:1em' }, [
				E('div', { 'style': 'display:flex;justify-content:space-between;gap:.5em;margin-bottom:.4em' }, [
					E('span', [ _('%d of %d checks completed').format(state.done, state.total) ]),
					E('strong', [ percent + '%' ])
				]),
				E('div', {
					'role': 'progressbar', 'aria-label': _('Completed checks'), 'aria-valuemin': '0',
					'aria-valuemax': state.total, 'aria-valuenow': state.done,
					'style': 'background:rgba(255,255,255,.18);border-radius:6px;overflow:hidden'
				}, [ E('div', { 'style': 'height:7px;border-radius:6px;background:' + accent + ';width:' + percent + '%' }) ])
			]) : ''
		]),
		E('div', { 'style': 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13em),1fr));gap:.6em;margin-top:.65em' },
			state.checks.map(protocolWidget))
	];
}

/* Only SUMMARY contains confirmed results. Lines printed during the scan
 * include failed attempts. COMMON and COVERAGE repeat results without domains. */
function parseSummary(res) {
	var summary = res.summary;
	if (summary == null) {
		var m = /(?:^|\n)\* SUMMARY\r?\n/.exec(res.log || '');
		if (!m)
			return [];
		summary = res.log.slice(m.index + m[0].length).split(/\r?\n\r?\n/, 1)[0];
	}
	var lines = summary.split(/\r?\n/);
	if (res.truncated)
		lines.pop(); // never suggest an incomplete command

	var groups = new Map();
	lines.forEach(function(line) {
		var row = /^curl_test_(http|https_tls12|https_tls13|http3) ipv([46]) (\S+) : (.+)$/.exec(line);
		if (!row)
			return;
		var value = row[4].trim();
		var opts = /^nfqws2 (--.+)$/.exec(value);
		var kind = opts ? 'options' : value === 'working without bypass' ? 'direct' :
			value === 'nfqws2 not working' ? 'failed' : /^test aborted/.test(value) ? 'aborted' : null;
		if (!kind)
			return;

		var key = row[1] + row[2];
		if (!groups.has(key))
			groups.set(key, {
				protocol: row[1], ip: row[2], options: new Map(),
				direct: new Set(), failed: new Set(), aborted: new Set()
			});
		var group = groups.get(key);
		if (opts) {
			if (!group.options.has(opts[1]))
				group.options.set(opts[1], new Set());
			group.options.get(opts[1]).add(row[3]);
		}
		else
			group[kind].add(row[3]);
	});
	return Array.from(groups.values()).map(function(group) {
		group.options = Array.from(group.options.entries()).sort(function(a, b) {
			return b[1].size - a[1].size;
		});
		return group;
	});
}

function copyOptions(code) {
	function copied() {
		ui.addNotification(null, E('p', [ _('Options copied.') ]), 'info');
	}

	function selectText() {
		/* Clipboard API is unavailable on plain HTTP, common on routers. */
		var selection = window.getSelection();
		selection.selectAllChildren(code);
		if (document.execCommand && document.execCommand('copy'))
			copied();
		else
			ui.addNotification(null, E('p', [ _('Copy the selected options manually.') ]), 'info');
	}

	if (navigator.clipboard && navigator.clipboard.writeText)
		return navigator.clipboard.writeText(code.textContent).then(copied, selectText);
	selectText();
}

function optionRow(entry) {
	var code = E('code', { 'style': 'white-space:pre-wrap;overflow-wrap:anywhere;user-select:all' }, [ entry[0] ]);
	return E('div', { 'style': 'display:flex;align-items:center;gap:.6em;flex-wrap:wrap;margin-top:.7em' }, [
		E('div', { 'style': 'flex:1 1 24em;min-width:0' }, [
			E('div', { 'style': 'margin-bottom:.3em;overflow-wrap:anywhere;color:' + icons.ink(icons.colors.ok) },
				[ icons.icon('check-circle', 16), ' ', Array.from(entry[1]).join(', ') ]),
			code
		]),
		E('button', { 'class': 'cbi-button', 'click': function() { return copyOptions(code); } },
			[ icons.label('copy', _('Copy options'), 16) ])
	]);
}

function resultCard(group) {
	var protocol = { http: _('HTTP'), https_tls12: _('HTTPS (TLS 1.2)'), https_tls13: _('HTTPS (TLS 1.3)'), http3: _('QUIC (HTTP/3)') };
	var rows = [
		E('strong', { 'style': 'margin-right:.7em' }, [ protocol[group.protocol] ]),
		icons.chip('network', 'IPv' + group.ip, icons.colors.info)
	];
	if (group.options.length)
		rows.push(optionRow(group.options[0]));
	if (group.options.length > 1)
		rows.push(E('details', { 'style': 'margin-top:.7em' }, [
			E('summary', { 'style': 'cursor:pointer' }, [ _('More working options (%d)').format(group.options.length - 1) ])
		].concat(group.options.slice(1).map(optionRow))));

	function note(domains, label, icon, color) {
		if (domains.size)
			rows.push(E('div', { 'style': 'margin-top:.6em;overflow-wrap:anywhere' },
				[ icons.chip(icon, label, color), ' ', Array.from(domains).join(', ') ]));
	}
	note(group.direct, _('Works without bypass'), 'check', icons.colors.ok);
	note(group.failed, _('No match'), 'search', icons.colors.warn);
	note(group.aborted, _('Test aborted'), 'alert', icons.colors.bad);

	return E('div', {
		'style': 'margin:.6em 0;padding:.85em 1em;border:1px solid ' + icons.colors.line + ';border-radius:10px'
	}, rows);
}

return view.extend({
	parseSummary: parseSummary,
	scanState: scanState,

	selectedTests: function() {
		return this.testBoxes.filter(function(b) { return b.checked; })
			.map(function(b) { return b.value; }).join(',');
	},

	startTest: function() {
		var tests = this.selectedTests();
		var domains = Array.from(new Set(this.domains.value.trim().toLowerCase().split(/[\s,]+/))).join(' ');
		if (domains.length > 512 || !/^[a-z0-9][a-z0-9._-]*( [a-z0-9][a-z0-9._-]*)*$/.test(domains)) {
			ui.addNotification(null, E('p', [ _('Enter domain names separated by spaces, without URLs or ports.') ]), 'warning');
			return;
		}
		if (!tests) {
			ui.addNotification(null, E('p', [ _('Select at least one test.') ]), 'warning');
			return;
		}
		this.domains.value = domains;
		this.startBtn.disabled = true;
		return callJobStart('blockcheck', domains, this.scanlevel.value, this.ipvs.value, tests).then(L.bind(function(res) {
			if (!res || !res.ok)
				ui.addNotification(null, E('p', [
					res && res.rc === 3 ? _('Wait for diagnostics to finish.') :
						_('Cannot start the test: %s').format((res && res.error) || _('already running?'))
				]), 'danger');
			else {
				this.previous = null;
				this.output.open = false;
			}
			return this.pollLog();
		}, this)).catch(L.bind(function(err) {
			this.startBtn.disabled = false;
			ui.addNotification(null, E('p', [ err.message ]), 'danger');
		}, this));
	},

	stopTest: function() {
		return callJobStop('blockcheck').then(L.bind(function(res) {
			if (!res || !res.ok)
				ui.addNotification(null, E('p', [ _('Could not stop the test.') ]), 'danger');
			return this.pollLog();
		}, this));
	},

	showResults: function(res) {
		var cancelled = res.log.indexOf('* blockcheck cancelled') >= 0;
		var groups = cancelled ? [] : this.parseSummary(res);
		var items = [];
		var hasOptions = groups.some(function(g) { return g.options.length; });
		var unsupported = [];
		if (res.no_tls13) unsupported.push('TLS 1.3');
		if (res.no_quic) unsupported.push('QUIC');
		if (unsupported.length)
			items.push(E('p', [ _('Skipped because curl lacks support for %s.').format(unsupported.join(', ')) ]));
		if (res.truncated)
			items.push(E('p', [ _('Only part of the summary fits. Test fewer domains at a time.') ]));
		if (res.log.indexOf('* zapret2 restart failed') >= 0)
			items.push(E('p', [ icons.label('alert', _('Could not restart zapret2. Check the service status.')) ]));

		if (groups.length) {
			items.push(E('h3', [ icons.label('activity', _('Strategy test results'), 20) ]));
			if (hasOptions)
				items.push(E('div', { 'class': 'cbi-section-descr' }, [
					_('Options that worked for the most domains are listed first. Your active preset is unchanged.'), ' ',
					E('a', { 'href': L.url('admin', 'services', 'zapret2', 'presets') }, [ _('Open presets') ])
				]));
			items = items.concat(groups.map(resultCard));
		}
		else if (res.log && !cancelled)
			items.push(E('p', [ icons.label('alert', _('No results. Check the test log.')) ]));
		dom.content(this.results, items);
		return groups.length > 0;
	},

	pollLog: function() {
		var request = ++this.request;
		return callJobLog('blockcheck').then(L.bind(function(res) {
			if (request !== this.request || !res || !res.ok)
				return;
			var text = res.log || '';
			var running = !!res.running;
			this.startBtn.disabled = running;
			this.stopBtn.disabled = !running;
			this.stopBtn.style.display = running ? '' : 'none';
			var p = res.progress;
			if (p)
				this.elapsed.textContent = duration(p.elapsed);
			if (this.previous && this.previous.log === text && this.previous.running === res.running &&
			    this.previous.summary === res.summary && this.previous.started === (p && p.started) &&
			    this.previous.attempts === (p && p.attempts))
				return;
			if (running && p && (!this.previous || this.previous.started !== p.started)) {
				this.domains.value = p.domains;
				this.ipvs.value = p.ipvs;
				this.scanlevel.value = p.level;
				this.testBoxes.forEach(function(box, i) { box.checked = p.tests[i] === '1'; });
			}
			[ this.domains, this.ipvs, this.scanlevel ].concat(this.testBoxes).forEach(function(input) {
				input.disabled = running;
			});
			this.previous = { log: text, running: res.running, summary: res.summary,
				started: p && p.started, attempts: p && p.attempts };
			dom.content(this.progress, progressWidget(res, this.elapsed));

			var stick = this.logbox.scrollTop + this.logbox.clientHeight >= this.logbox.scrollHeight - 20;
			this.logbox.textContent = text || _('(no output yet)');
			if (stick)
				this.logbox.scrollTop = this.logbox.scrollHeight;

			var label = _('Idle');
			var color = icons.colors.off;
			if (running) {
				label = _('Running...');
				color = icons.colors.info;
				dom.content(this.results, []);
			}
			else if (text.indexOf('* blockcheck cancelled') >= 0) {
				label = _('Stopped');
				this.showResults(res);
			}
			else if (text || res.summary) {
				var found = this.showResults(res);
				label = found ? _('Completed') : _('No results');
				color = found ? icons.colors.ok : icons.colors.warn;
				this.output.open = !found;
			}
			else
				dom.content(this.results, []);
			dom.content(this.status, [ icons.chip(running ? 'clock' : 'activity', label, color) ]);
		}, this));
	},

	render: function() {
		var self = this;
		this.request = 0;
		this.previous = null;

		this.domains = E('input', {
			'type': 'text', 'class': 'cbi-input-text', 'style': 'width:100%',
			'value': 'youtube.com discord.com', 'placeholder': 'youtube.com discord.com', 'maxlength': '512'
		});
		this.scanlevel = E('select', { 'class': 'cbi-input-select', 'style': 'width:100%;min-width:0' }, [
			E('option', { 'value': 'veryquick' }, _('veryquick - the fastest check')),
			E('option', { 'value': 'quick', 'selected': '' }, _('quick - find something that works, fast')),
			E('option', { 'value': 'standard' }, _('standard - more variants')),
			E('option', { 'value': 'force' }, _('force - everything, even if the site already works'))
		]);
		this.ipvs = E('select', { 'class': 'cbi-input-select', 'style': 'width:100%;min-width:0' }, [
			E('option', { 'value': '4' }, 'IPv4'),
			E('option', { 'value': '6' }, 'IPv6'),
			E('option', { 'value': '46' }, 'IPv4 + IPv6')
		]);
		this.testBoxes = TESTS.map(function(t) {
			return E('input', { 'type': 'checkbox', 'value': t[0], 'checked': '' });
		});

		var testLabels = TESTS.map(function(t, i) {
			return E('label', { 'style': 'margin-right:1.5em;white-space:nowrap' }, [ self.testBoxes[i], ' ', t[1] ]);
		});

		this.startBtn = E('button', {
			'class': 'cbi-button cbi-button-action',
			'click': L.bind(this.startTest, this)
		}, [ icons.label('play', _('Start test')) ]);
		this.stopBtn = E('button', {
			'class': 'cbi-button cbi-button-negative',
			'style': 'display:none',
			'disabled': '',
			'click': ui.createHandlerFn(this, 'stopTest')
		}, [ icons.label('stop', _('Stop')) ]);
		this.status = E('span', { 'role': 'status' });
		this.progress = E('div');
		this.elapsed = E('span');
		this.results = E('div');
		this.logbox = E('pre', {
			'style': 'max-height:28em;overflow:auto;font-size:85%;white-space:pre-wrap;overflow-wrap:anywhere'
		});
		this.logbox.textContent = _('(no output yet)');
		this.output = E('details', { 'style': 'margin-top:1.2em' }, [
			E('summary', { 'style': 'cursor:pointer;font-weight:bold' }, [ icons.label('terminal', _('Test log'), 17) ]),
			this.logbox
		]);

		var field = function(label, widget) {
			return E('label', { 'style': 'display:block;min-width:0' }, [
				E('strong', { 'style': 'display:block;margin-bottom:.35em' }, [ label ]),
				widget
			]);
		};

		var node = E('div', {}, [
			E('h2', [ icons.heading('search', _('Zapret2: strategy test')) ]),
			E('div', { 'class': 'cbi-map-descr' }, [
				_('Enter domains separated by spaces. Blockcheck2 tests nfqws2 options for each protocol on your connection.')
			]),
			E('div', { 'class': 'cbi-section', 'style': 'padding:1em;border-radius:10px;border:1px solid ' + icons.colors.line }, [
				E('div', { 'style': 'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,18em),1fr));gap:1em' }, [
					field(_('Domains'), this.domains),
					field(_('Scan level'), this.scanlevel),
					field(_('IP version'), this.ipvs)
				]),
				E('div', { 'style': 'display:flex;flex-wrap:wrap;gap:.5em;align-items:center;margin:1em 0' },
					[ E('strong', [ _('Tests') ]) ].concat(testLabels)),
				E('div', { 'style': 'display:flex;gap:.5em;align-items:center;color:' + icons.ink(icons.colors.warn) }, [
					icons.icon('clock', 17),
					E('span', [ _('While the test is running, the zapret2 service is stopped (and started again afterwards). The test takes from minutes to over an hour.') ])
				]),
				E('div', { 'style': 'display:flex;flex-wrap:wrap;align-items:center;gap:.6em;margin-top:1em' },
					[ this.startBtn, this.stopBtn, this.status ])
			]),
			this.progress,
			this.results,
			this.output
		]);

		poll.add(L.bind(this.pollLog, this), 2);
		this.pollLog();

		return node;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
