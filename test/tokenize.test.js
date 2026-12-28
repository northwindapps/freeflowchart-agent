import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { tokenize, tokenizeWithLines, splitSelectors } from '../lib/tokenize.js';

// Parity check against the web app's tokenizer (sibling checkout).
const FLOWSCRIPT_JS = new URL('../../freeflowchart/flowscript.js', import.meta.url);
const haveOriginal = fs.existsSync(FLOWSCRIPT_JS);

function original() {
    const ctx = { window: {}, console: { warn() {} } };
    vm.createContext(ctx);
    vm.runInContext(fs.readFileSync(FLOWSCRIPT_JS, 'utf8'), ctx);
    return ctx.window.FlowScript;
}

const SAMPLES = [
    'a\nwhile items left? #loop\n  take item\nendwhile\nwhile\nendwhile\nendflow',
    'start\nif ok?\n  then\n    do yes\n  endthen\nelse\n    do no\n  endelse\nendif\nfinish (https://example.com)\nendflow done',
    'start\ndb Product Catalog <- file(products.xlsx)\nselect item\ncheckout\nendflow done',
    'if2 member?\n  then\n    apply discount\n  endthen\nendif\nif2 coupon?\n  then\n    apply coupon\n  endthen\nendif\nprocess payment\nendflow',
    'none of the above\nfile spec.pdf\nendprocess\n\n   indented   label  \nendflow',
    'pagebreak Plan A\nstart\nendflow\npagebreak\nnext\npagebreak Plan C\nx\nendflow\npagebreak',
    'charge card #charge .money\nif ok? #check\n  then\n    fix issue #5\n  endthen\nendif\nendflow #done\r\nrelease v1.2 .x .y',
];

test('matches the web app tokenizer', { skip: !haveOriginal && 'freeflowchart checkout not found' }, () => {
    const FS = original();
    for (const s of SAMPLES) {
        const o = FS.tokenize(s);
        assert.deepEqual(tokenize(s), Array.from(o.tokens), s);
        assert.deepEqual(tokenizeWithLines(s).map((t) => t.line - 1), Array.from(o.lines), s);
    }
});

test('matches the web app selector parsing', { skip: !haveOriginal && 'freeflowchart checkout not found' }, () => {
    const FS = original();
    for (const s of ['charge card #charge .money', 'fix issue #5', 'release v1.2', 'see #notes here',
        'a #x #y', '#only', 'ship order #ship .happy', '  ']) {
        const o = FS.splitSelectors(s);
        assert.deepEqual(splitSelectors(s), { text: o.text, id: o.id, classes: Array.from(o.classes) }, s);
    }
});

test('keyword at line start splits off the label', () => {
    assert.deepEqual(tokenize('if ok?').map((t) => t.trim()).filter(Boolean), ['if', 'ok?']);
    assert.deepEqual(tokenize('none of these').map((t) => t.trim()).filter(Boolean), ['none', 'of these']);
});

test('tracks source lines', async () => {
    const { tokenizeWithLines } = await import('../lib/tokenize.js');
    const t = tokenizeWithLines('start\n\nif ok?\n  then\nx').filter((t) => t.text.trim());
    assert.deepEqual(t.map((x) => [x.text.trim(), x.line]), [['start', 1], ['if', 3], ['ok?', 3], ['then', 4], ['x', 5]]);
});
