// Shared FlowScript helpers: tokenizer and #id/.class selectors.
// Spec: docs/flowscript-format.md. Used by index.html, gui.html and chart.html.
(function () {
    var RESERVED = ['if', 'if2', 'else', 'endif', 'endthen', 'endflow', 'none', 'then',
                    'endprocess', 'endelse', 'file', 'db', 'pagebreak', 'while', 'endwhile'];
    var NAME = '[A-Za-z][A-Za-z0-9_-]*';
    var SEL_RE = new RegExp('^[#.]' + NAME + '$');
    var NAME_RE = new RegExp('^' + NAME + '$');

    // Text → { tokens, lines }. A line starting with a reserved word gives the
    // word and (if any) the rest of the line as a second token. lines[k] is the
    // 0-based source line of tokens[k]. Blank lines give no tokens.
    function tokenize(text) {
        var tokens = [], lines = [];
        String(text || '').split(/\r?\n/).forEach(function (line, n) {
            var t = line.trim();
            if (!t) return;
            var m = t.match(/^(\S+)(?:\s+(.*))?$/);
            if (RESERVED.indexOf(m[1]) >= 0) {
                tokens.push(m[1]); lines.push(n);
                if (m[2]) { tokens.push(m[2]); lines.push(n); }
            } else {
                tokens.push(t); lines.push(n);
            }
        });
        return { tokens: tokens, lines: lines };
    }

    // Strip trailing selectors: "ship order #ship .happy" →
    // { text: "ship order", id: "ship", classes: ["happy"] }.
    function splitSelectors(str) {
        var words = String(str || '').trim().split(/\s+/);
        var id = null, classes = [], extraIds = [];
        while (words.length && SEL_RE.test(words[words.length - 1])) {
            var w = words.pop();
            if (w[0] === '#') { if (id) extraIds.push(id); id = w.slice(1); }
            else classes.unshift(w.slice(1));
        }
        if (extraIds.length) console.warn('FlowScript: more than one #id on a line; using #' + id);
        return { text: words.join(' '), id: id, classes: classes };
    }

    // "charge card" → "charge-card"; falls back to the node type when the
    // label has no usable letters (e.g. non-Latin text).
    function slug(label, fallback) {
        var s = String(label || '').toLowerCase().normalize('NFKD')
            .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
        if (!/^[a-z]/.test(s)) s = (fallback || 'node') + (s ? '-' + s : '');
        return s;
    }

    window.FlowScript = {
        RESERVED: RESERVED,
        isName: function (s) { return NAME_RE.test(s); },
        tokenize: tokenize,
        splitSelectors: splitSelectors,
        slug: slug
    };
})();
