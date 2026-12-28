// Port of FlowScript.tokenize / splitSelectors from freeflowchart/flowscript.js.
// Must stay behavior-identical, because renderer/chart.js consumes exactly this
// token stream (test/tokenize.test.js checks parity with the web app).

export const RESERVED_WORDS = [
    'if', 'if2', 'else', 'endif', 'endthen', 'endflow', 'none',
    'then', 'endprocess', 'endelse', 'file', 'db', 'pagebreak', 'while', 'endwhile',
];

const NAME = '[A-Za-z][A-Za-z0-9_-]*';
const SEL_RE = new RegExp(`^[#.]${NAME}$`);

/**
 * Tokens with the 1-based source line each came from. A line starting with a
 * reserved word gives the word and (if any) the rest of the line as a second
 * token. Blank lines give no tokens.
 */
export function tokenizeWithLines(script) {
    const tokens = [];
    String(script).split(/\r?\n/).forEach((raw, n) => {
        const t = raw.trim();
        if (!t) return;
        const m = t.match(/^(\S+)(?:\s+(.*))?$/);
        if (RESERVED_WORDS.includes(m[1])) {
            tokens.push({ text: m[1], line: n + 1 });
            if (m[2]) tokens.push({ text: m[2], line: n + 1 });
        } else {
            tokens.push({ text: t, line: n + 1 });
        }
    });
    return tokens;
}

export function tokenize(script) {
    return tokenizeWithLines(script).map((t) => t.text);
}

/**
 * Strip trailing selectors: "ship order #ship .happy" →
 * { text: "ship order", id: "ship", classes: ["happy"] }.
 * With several #ids on a line the leftmost wins, as in the web app.
 */
export function splitSelectors(str) {
    const words = String(str || '').trim().split(/\s+/);
    let id = null;
    const classes = [];
    while (words.length && SEL_RE.test(words[words.length - 1])) {
        const w = words.pop();
        if (w[0] === '#') id = w.slice(1);
        else classes.unshift(w.slice(1));
    }
    return { text: words.join(' '), id, classes };
}
