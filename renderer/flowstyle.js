// .flowstyle: a small CSS subset that holds a chart's layout, styles and
// manual connections. Spec: docs/flowscript-format.md, section 3.
//
//   #charge { x: 400; y: 40 }            position (only on #id rules)
//   .error  { fill: #fdecea; border: red }
//   db      { fill: #eef4ff }
//   #charge:right -> #failed:left        manual connection
//
// Loaded after chart.js, drag.js and connect.js, so nodes and the connection
// layer exist when it runs.
(function () {
    var TYPES = ['process', 'db', 'file', 'diamond', 'endflow'];
    var SIDES = ['top', 'right', 'bottom', 'left'];
    var NAME = '[A-Za-z][A-Za-z0-9_-]*';
    var SEL_RE = new RegExp('^(?:[#.]' + NAME + '|' + TYPES.join('|') + ')$');
    var CONN_RE = new RegExp('^#(' + NAME + '):(' + SIDES.join('|') + ')\\s*->\\s*#(' + NAME + '):(' + SIDES.join('|') + ')$');

    // ---- parse / serialize -------------------------------------------------
    // The model is a list of items, kept in file order so comments and hand-
    // written rules survive a save:
    //   { type: 'comment', text }
    //   { type: 'rule', sels: ['#a', '.b'], props: [['fill', '#fff'], ...] }
    //   { type: 'conn', from, fromSide, to, toSide }
    // Each item remembers whether a blank line came before it.

    function parse(text) {
        var s = String(text || ''), p = 0, items = [];
        while (p < s.length) {
            var ws = s.slice(p).match(/^\s*/)[0];
            var blank = items.length > 0 && (ws.match(/\n/g) || []).length >= 2;
            p += ws.length;
            if (p >= s.length) break;

            if (s.startsWith('/*', p)) {
                var end = s.indexOf('*/', p + 2);
                end = end < 0 ? s.length : end + 2;
                items.push({ type: 'comment', text: s.slice(p, end), blank: blank });
                p = end;
                continue;
            }

            var stop = s.slice(p).search(/[{;\n]/);
            stop = stop < 0 ? s.length : p + stop;
            var head = s.slice(p, stop).trim();

            if (head.indexOf('->') >= 0) {
                var m = head.match(CONN_RE);
                if (m) items.push({ type: 'conn', from: m[1], fromSide: m[2], to: m[3], toSide: m[4], blank: blank });
                else console.warn('flowstyle: bad connection "' + head + '"');
                p = stop + 1;
            } else if (s[stop] === '{') {
                var close = s.indexOf('}', stop);
                if (close < 0) close = s.length;
                var sels = head.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
                sels.forEach(function (x) { if (!SEL_RE.test(x)) console.warn('flowstyle: unsupported selector "' + x + '"'); });
                var props = [];
                s.slice(stop + 1, close).split(';').forEach(function (decl) {
                    decl = decl.trim();
                    if (!decl) return;
                    var pm = decl.match(/^([A-Za-z-]+)\s*:\s*(.+)$/);
                    if (pm) props.push([pm[1].toLowerCase(), pm[2].trim()]);
                    else console.warn('flowstyle: bad declaration "' + decl + '"');
                });
                items.push({ type: 'rule', sels: sels, props: props, blank: blank });
                p = close + 1;
            } else {
                if (head) console.warn('flowstyle: ignored "' + head + '"');
                p = stop + 1;
            }
        }
        return items;
    }

    function serialize(items) {
        return items.map(function (it, k) {
            var line;
            if (it.type === 'comment') line = it.text;
            else if (it.type === 'conn') line = '#' + it.from + ':' + it.fromSide + ' -> #' + it.to + ':' + it.toSide;
            else line = it.sels.join(', ') + ' { ' + it.props.map(function (pr) { return pr[0] + ': ' + pr[1]; }).join('; ') + ' }';
            return (it.blank && k > 0 ? '\n' : '') + line;
        }).join('\n') + (items.length ? '\n' : '');
    }

    // ---- values (allowlist, spec 4.2) ----------------------------------------

    function color(v) {
        if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(v)) return v;
        if (/^[a-z]+$/i.test(v) && window.CSS && CSS.supports('color', v)) return v;
        return null;
    }
    function num(v, min, max) {
        var m = String(v).match(/^(-?\d+(?:\.\d+)?)(?:px)?$/);
        if (!m) return null;
        var n = parseFloat(m[1]);
        if (!isFinite(n) || (min !== undefined && n < min) || (max !== undefined && n > max)) return null;
        return n;
    }
    var CHECK = {
        'fill':         color,
        'border':       color,
        'text':         color,
        'border-width': function (v) { var n = num(v, 0, 10); return n === null ? null : n + 'px'; },
        'border-style': function (v) { return /^(solid|dashed|dotted)$/.test(v) ? v : null; },
        'font-weight':  function (v) { return /^(normal|bold)$/.test(v) ? v : null; }
    };

    // ---- nodes -------------------------------------------------------------

    function nodeLis() { return Array.prototype.slice.call(document.querySelectorAll('#main > li[id]')); }

    function typeOf(li) {
        if (li.classList.contains('d')) return 'diamond';
        if (li.querySelector('.proc-db')) return 'db';
        if (li.querySelector('.proc-file')) return 'file';
        if (li.querySelector('.endflow')) return 'endflow';
        if (li.querySelector('.proc-doc, p.process')) return 'process';
        return null;
    }

    function liById(id) {
        if (!FlowScript.isName(id)) return null;
        return document.querySelector('#main > li[data-fs-id="' + id + '"]');
    }

    function styleTargets(li, type) {
        var box = type === 'diamond' ? li.querySelector('.diamond')
                : li.querySelector('.proc-doc, p.process, .proc-file, .proc-db, .endflow');
        var textEl = type === 'diamond' ? li.querySelector('.d-body')
                   : type === 'endflow' ? li.querySelector('.endflow-label') : box;
        return { box: box, textEl: textEl };
    }

    // Back to the stylesheet's look, before the style file is applied again.
    function clearStyle(li, type) {
        var t = styleTargets(li, type);
        if (!t.box) return;
        ['background-color', 'border-color', 'border-width', 'border-style', '--fs-fill', '--fs-border'].forEach(function (p) {
            t.box.style.removeProperty(p);
        });
        t.textEl.style.removeProperty('color');
        t.textEl.style.removeProperty('font-weight');
    }

    // Apply checked values as single style properties, never as CSS text.
    function applyStyle(li, type, props) {
        var t = styleTargets(li, type), box = t.box, textEl = t.textEl;
        if (!box) return;
        Object.keys(props).forEach(function (k) {
            var v = props[k];
            if (k === 'text') { textEl.style.color = v; return; }
            if (k === 'font-weight') { textEl.style.fontWeight = v; return; }
            if (type === 'diamond') {
                // The diamond is drawn with CSS borders; only its fill can change.
                if (k === 'fill') box.style.setProperty('--fs-fill', v);
                else console.warn('flowstyle: "' + k + '" is not supported on diamonds');
                return;
            }
            if (k === 'fill')         { box.style.backgroundColor = v; box.style.setProperty('--fs-fill', v); }
            if (k === 'border')       { box.style.borderColor = v; box.style.setProperty('--fs-border', v); }
            if (k === 'border-width') box.style.borderWidth = v;
            if (k === 'border-style') box.style.borderStyle = v;
        });
    }

    // opts.positions / opts.conns: false to apply only the styles.
    function apply(items, opts) {
        opts = opts || {};
        var allIds = window._fsAllIds || {};
        // Check every rule once, whether or not it matches a node here.
        if (opts.warn !== false) items.forEach(function (it) {
            if (it.type !== 'rule') return;
            it.sels.forEach(function (x) {
                if (x[0] === '#' && !allIds[x.slice(1)]) console.warn('flowstyle: no node with ID ' + x);
            });
            var one = it.sels.length === 1 && it.sels[0][0] === '#';
            it.props.forEach(function (pr) {
                var k = pr[0], v = pr[1];
                if (k === 'x' || k === 'y') {
                    if (!one) console.warn('flowstyle: x/y only work in a rule for one #id (' + it.sels.join(', ') + ')');
                    else if (num(v) === null) console.warn('flowstyle: bad ' + k + ' "' + v + '"');
                } else if (!CHECK[k]) console.warn('flowstyle: unknown property "' + k + '"');
                else if (CHECK[k](v) === null) console.warn('flowstyle: bad value for ' + k + ': "' + v + '"');
            });
        });

        nodeLis().forEach(function (li) {
            var type = typeOf(li);
            if (!type) return;
            var id = li.dataset.fsId, classes = (li.dataset.fsClass || '').split(' ').filter(Boolean);
            // Collect matching declarations, then sort by specificity (type <
            // .class < #id), keeping file order among equals: the CSS cascade.
            var hits = [];
            items.forEach(function (it, order) {
                if (it.type !== 'rule') return;
                var spec = 0;
                it.sels.forEach(function (x) {
                    if (x === type) spec = Math.max(spec, 1);
                    else if (x[0] === '.' && classes.indexOf(x.slice(1)) >= 0) spec = Math.max(spec, 2);
                    else if (id && x === '#' + id) spec = Math.max(spec, 3);
                });
                if (spec) hits.push({ spec: spec, order: order, it: it });
            });
            hits.sort(function (a, b) { return a.spec - b.spec || a.order - b.order; });

            var style = {}, x = null, y = null;
            hits.forEach(function (h) {
                h.it.props.forEach(function (pr) {
                    var k = pr[0], v = pr[1];
                    // problems were reported above, once per rule
                    if (k === 'x' || k === 'y') {
                        var n = num(v);
                        if (h.spec !== 3 || h.it.sels.length !== 1 || n === null) return;
                        if (k === 'x') x = n; else y = n;
                        return;
                    }
                    var ok = CHECK[k] ? CHECK[k](v) : null;
                    if (ok !== null) style[k] = ok;
                });
            });

            if (opts.positions !== false && (x !== null || y !== null)) {
                li.style.position = 'absolute';
                if (x !== null) li.style.left = x + 'px';
                if (y !== null) li.style.top = y + 'px';
                li.dataset.fsMoved = '1';
            }
            clearStyle(li, type);
            applyStyle(li, type, style);
        });

        items.forEach(function (it) {
            if (it.type !== 'conn' || opts.conns === false) return;
            var a = liById(it.from), b = liById(it.to);
            if (!a || !b) {
                if (!allIds[it.from] || !allIds[it.to]) console.warn('flowstyle: connection to unknown node #' + (allIds[it.from] ? it.to : it.from));
                return;   // otherwise the nodes are on another page
            }
            if (window._addManualConnection) {
                window._addManualConnection(window._connElFor(a), it.fromSide, window._connElFor(b), it.toSide);
            }
        });
    }

    // ---- save ---------------------------------------------------------------

    var model = [];
    var pendingEdits = {};   // line → generated ID, written to the text by compute()

    // Give a node an ID the first time it is saved, generated from its label,
    // and remember to add it to its line in the chart text (spec 3.3).
    function ensureId(li, lineEdits) {
        if (li.dataset.fsId) return li.dataset.fsId;
        var allIds = window._fsAllIds;
        if (li.dataset.fileOf) {
            var owner = document.getElementById(li.dataset.fileOf);
            var oid = owner && ensureId(owner, lineEdits);
            if (!oid) return null;
            li.dataset.fsId = oid + '-file';
            allIds[li.dataset.fsId] = true;
            return li.dataset.fsId;
        }
        if (li.dataset.fsLine === undefined) return null;
        var base = FlowScript.slug(li.dataset.fsLabel, typeOf(li) || 'node'), id = base;
        for (var k = 2; allIds[id] || allIds[id + '-file']; k++) id = base + '-' + k;
        allIds[id] = true;
        li.dataset.fsId = id;
        lineEdits[li.dataset.fsLine] = id;
        var file = document.querySelector('#main > li[data-file-of="' + li.id + '"]');
        if (file && !file.dataset.fsId) { file.dataset.fsId = id + '-file'; allIds[file.dataset.fsId] = true; }
        return id;
    }

    function setPos(id, x, y) {
        var rules = model.filter(function (it) { return it.type === 'rule' && it.sels.length === 1 && it.sels[0] === '#' + id; });
        var rule = rules.filter(function (r) { return r.props.some(function (p) { return p[0] === 'x' || p[0] === 'y'; }); })[0] || rules[0];
        if (!rule) {
            rule = { type: 'rule', sels: ['#' + id], props: [] };
            // keep positions together: after the last rule that has one
            var at = -1;
            model.forEach(function (it, k) {
                if (it.type === 'rule' && it.props.some(function (p) { return p[0] === 'x'; })) at = k;
            });
            if (at < 0) model.push(rule); else model.splice(at + 1, 0, rule);
        }
        [['y', y], ['x', x]].forEach(function (kv) {
            var pr = rule.props.filter(function (p) { return p[0] === kv[0]; })[0];
            if (pr) pr[1] = String(kv[1]);
            else rule.props.unshift([kv[0], String(kv[1])]);
        });
    }

    // Fill or text colour from the toolbar: set (or, with null, remove) one
    // property in each selected node's own #id rule. One undo step.
    function setNodeStyle(lis, prop, value) {
        if (value !== null && !CHECK[prop](value)) return;
        lis.forEach(function (li) {
            if (!typeOf(li)) return;
            var id = ensureId(li, pendingEdits);
            if (!id) return;
            var rule = model.filter(function (it) { return it.type === 'rule' && it.sels.length === 1 && it.sels[0] === '#' + id; })[0];
            if (!rule) {
                if (value === null) return;
                rule = { type: 'rule', sels: ['#' + id], props: [] };
                model.push(rule);
            }
            rule.props = rule.props.filter(function (p) { return p[0] !== prop; });
            if (value !== null) rule.props.push([prop, value]);
        });
        // A rule left empty by "No color" goes away.
        model = model.filter(function (it) { return it.type !== 'rule' || it.props.length; });
        apply(model, { positions: false, conns: false, warn: false });
        commit('style');
    }

    // Fold the current page's moved nodes and manual connections into the
    // model. Returns the new style text, chart text and the IDs it added.
    function compute() {
        var allIds = window._fsAllIds || {};
        var lineEdits = pendingEdits, skipped = 0;
        pendingEdits = {};

        nodeLis().forEach(function (li) {
            if (!li.dataset.fsMoved) return;
            var id = ensureId(li, lineEdits);
            if (!id) { skipped++; return; }
            setPos(id, Math.round(parseFloat(li.style.left) || 0), Math.round(parseFloat(li.style.top) || 0));
        });

        // Manual connections: replace those on this page, keep other pages'.
        var conns = [];
        (window._getConnections ? window._getConnections() : []).forEach(function (c) {
            if (!c.manual) return;
            var a = c.from.closest('li'), b = c.to.closest('li');
            var ia = a && ensureId(a, lineEdits), ib = b && ensureId(b, lineEdits);
            if (!ia || !ib) { skipped++; return; }
            conns.push({ type: 'conn', from: ia, fromSide: c.fromSide, to: ib, toSide: c.toSide });
        });
        var firstConn = -1;
        model = model.filter(function (it, k) {
            if (it.type !== 'conn') return true;
            if (firstConn < 0) firstConn = k;
            var onPage = liById(it.from) && liById(it.to);
            return !onPage && allIds[it.from] && allIds[it.to];
        });
        if (conns.length) {
            conns[0].blank = true;
            var at = firstConn < 0 ? model.length : Math.min(firstConn, model.length);
            Array.prototype.splice.apply(model, [at, 0].concat(conns));
        }

        // Drop positions of nodes that no longer exist anywhere in the file.
        model = model.filter(function (it) {
            if (it.type !== 'rule' || it.sels.length !== 1 || it.sels[0][0] !== '#' || allIds[it.sels[0].slice(1)]) return true;
            it.props = it.props.filter(function (p) { return p[0] !== 'x' && p[0] !== 'y'; });
            return it.props.length > 0;
        });

        var text = sessionStorage.getItem('srcText') || '';
        var added = Object.keys(lineEdits).map(function (n) { return lineEdits[n]; });
        if (added.length) {
            var lines = text.split(/\r?\n/);
            Object.keys(lineEdits).forEach(function (n) {
                if (lines[n] !== undefined) lines[n] = lines[n].replace(/\s+$/, '') + ' #' + lineEdits[n];
            });
            text = lines.join('\n');
        }
        return { style: serialize(model), text: text, added: added, skipped: skipped };
    }

    // ---- session state and undo/redo ------------------------------------------
    // The state is { style, text }. It lives in sessionStorage, so it survives
    // switching page tabs (which reloads the chart). History is a stack of
    // earlier states, also in sessionStorage; main.js clears it on Build Chart.

    var HIST_KEY = 'fsHistory', HIST_MAX = 100;
    var lastKind = null, lastTime = 0;

    function current() {
        return { style: sessionStorage.getItem('style') || '', text: sessionStorage.getItem('srcText') || '' };
    }
    function history() {
        try { return JSON.parse(sessionStorage.getItem(HIST_KEY)) || { undo: [], redo: [] }; }
        catch (e) { return { undo: [], redo: [] }; }
    }
    function storeHistory(h) {
        if (h.undo.length > HIST_MAX) h.undo = h.undo.slice(-HIST_MAX);
        sessionStorage.setItem(HIST_KEY, JSON.stringify(h));
        updateButtons(h);
    }
    function storeState(st) {
        var r = FlowScript.tokenize(st.text);
        sessionStorage.setItem('src', JSON.stringify(r.tokens));
        sessionStorage.setItem('srcLines', JSON.stringify(r.lines));
        sessionStorage.setItem('srcText', st.text);
        sessionStorage.setItem('style', st.style);
        sessionStorage.setItem('srcFrom', 'ta');
    }

    // Called after every drag, nudge or connection change.
    function commit(kind) {
        var before = current();
        var res = compute();
        if (res.style === before.style && res.text === before.text) return;
        var h = history(), now = Date.now();
        // A run of arrow-key nudges is one undo step.
        var merge = kind === 'nudge' && lastKind === 'nudge' && now - lastTime < 1000 && h.undo.length;
        if (!merge) h.undo.push(before);
        h.redo = [];
        lastKind = kind; lastTime = now;
        storeState({ style: res.style, text: res.text });
        storeHistory(h);
        announce();
        if (res.added.length) status('Added ' + res.added.map(function (id) { return '#' + id; }).join(' ') + ' to chart text');
        else if (res.skipped) status(res.skipped + ' item' + (res.skipped > 1 ? 's' : '') + ' not kept (no line info)');
    }

    function undoRedo(from, to) {
        var h = history();
        if (!h[from].length) return;
        h[to].push(current());
        var st = h[from].pop(), before = current();
        lastKind = null;
        storeState(st);
        storeHistory(h);
        // A rebuild changed the chart itself: draw it again. Otherwise only
        // layout and IDs differ, which restore() handles in place.
        if (shape(st) !== shape(before)) { location.reload(); return; }
        restore(st);
        announce();
    }

    // What has to match for restore() to work in place: the chart text without
    // selectors. IDs, classes, positions, styles and connections are redone.
    function shape(st) {
        var toks = FlowScript.tokenize(st.text).tokens.map(function (t) { return FlowScript.splitSelectors(t).text; });
        return JSON.stringify(toks);
    }

    // Let the sidebar know the chart text or style changed.
    function announce() {
        document.dispatchEvent(new CustomEvent('fs:state', { detail: current() }));
    }

    // A rebuild from the sidebar: one undo step, then the page reloads.
    function build(st) {
        var before = current();
        if (st.text === before.text && st.style === before.style && sessionStorage.getItem('src')) return false;
        if (sessionStorage.getItem('src')) {
            var h = history();
            h.undo.push(before);
            h.redo = [];
            storeHistory(h);
        }
        storeState(st);
        return true;
    }

    // Show a state without reloading: IDs from the text, then positions and
    // connections from the style, starting from the automatic layout.
    function restore(st) {
        var allIds = window._fsAllIds, lines = st.text.split(/\r?\n/);
        nodeLis().forEach(function (li) {
            if (li.dataset.fsLine === undefined) return;
            var old = li.dataset.fsId;
            var sel = FlowScript.splitSelectors(lines[li.dataset.fsLine] || ''), id = sel.id;
            if (id) { li.dataset.fsId = id; allIds[id] = true; } else delete li.dataset.fsId;
            if (sel.classes.length) li.dataset.fsClass = sel.classes.join(' '); else delete li.dataset.fsClass;
            if (old && old !== id) delete allIds[old];
        });
        nodeLis().forEach(function (li) {
            if (!li.dataset.fileOf) return;
            var owner = document.getElementById(li.dataset.fileOf);
            var old = li.dataset.fsId;
            if (owner && owner.dataset.fsId) { li.dataset.fsId = owner.dataset.fsId + '-file'; allIds[li.dataset.fsId] = true; }
            else delete li.dataset.fsId;
            if (old && old !== li.dataset.fsId) delete allIds[old];
        });
        nodeLis().forEach(function (li) {
            li.style.left = li.dataset.autoX;
            li.style.top = li.dataset.autoY;
            delete li.dataset.fsMoved;
        });
        if (window._removeManualConns) window._removeManualConns();
        model = parse(st.style);
        apply(model, { warn: false });
    }

    function updateButtons(h) {
        h = h || history();
        var u = document.getElementById('btn-undo'), r = document.getElementById('btn-redo');
        if (u) u.disabled = !h.undo.length;
        if (r) r.disabled = !h.redo.length;
    }

    function save() {
        commit('save');
        var st = current();
        var base = sessionStorage.getItem('srcName') || 'chart';
        download(base + '.flowscript', st.text);
        download(base + '.flowstyle', st.style);
        status('Saved ' + base + '.flowscript and ' + base + '.flowstyle');
    }

    function download(name, text) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    }

    function status(msg) {
        var el = document.getElementById('save-status');
        if (!el) return;
        el.textContent = msg;
        clearTimeout(status.t);
        status.t = setTimeout(function () { el.textContent = ''; }, 5000);
    }

    window.addEventListener('DOMContentLoaded', function () {
        if (!document.getElementById('main') || !sessionStorage.getItem('src')) return;
        nodeLis().forEach(function (li) {
            li.dataset.autoX = li.style.left;
            li.dataset.autoY = li.style.top;
        });
        model = parse(sessionStorage.getItem('style') || '');
        apply(model);

        document.addEventListener('fs:change', function (e) { commit(e.detail && e.detail.kind); });
        var btn = document.getElementById('btn-save');
        if (btn) btn.addEventListener('click', save);
        var u = document.getElementById('btn-undo'), r = document.getElementById('btn-redo');
        if (u) u.addEventListener('click', function () { undoRedo('undo', 'redo'); });
        if (r) r.addEventListener('click', function () { undoRedo('redo', 'undo'); });
        document.addEventListener('keydown', function (e) {
            if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
            if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;
            var k = e.key.toLowerCase();
            if (k === 'z' && !e.shiftKey) { e.preventDefault(); undoRedo('undo', 'redo'); }
            else if ((k === 'z' && e.shiftKey) || k === 'y') { e.preventDefault(); undoRedo('redo', 'undo'); }
        });
        updateButtons();
    });

    window.FlowStyle = { parse: parse, serialize: serialize, build: build, current: current,
                         setNodeStyle: setNodeStyle, status: status };
})();
