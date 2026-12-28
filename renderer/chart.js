window.addEventListener('DOMContentLoaded', function () {
    var mainUL = document.querySelector('#main');
    var values = JSON.parse(sessionStorage.getItem('src'));
    if (!values) return;
    var srcLines = JSON.parse(sessionStorage.getItem('srcLines') || 'null');
    if (!srcLines || srcLines.length !== values.length) srcLines = null;

    var NODE_W = 220, H_GAP = 100, ROW_H = 320, TOP_BUFFER = 200;
    var curX = {}, laneY = {}, diamondX = {}, diamondType = {};
    var autoConns = [], lastNodeId = {}, lastDiamondId = {};
    var maxPlacedY = 0;
    var sectionBaseY = 0;
    var pendingBranch = null;
    var pendingExits = [];        // explicit endif/endelse exits → drain on any node
    var pendingExitsStack = [];   // stack for saving pendingExits across else-branches
    var pendingNoPathExits = [];  // implicit-endif diamond "no" exits → drain on very next node
    var diamondHadElse = {};      // diamondId -> true when an else was seen for it

    var loopStack = [];           // open while blocks: { id, lane, tracks used by loops inside }

    function gx(L) { return curX[L] || 0; }
    function gy(L) { return (laneY[L] !== undefined ? laneY[L] : L * ROW_H + sectionBaseY) + TOP_BUFFER; }
    function advance(L) { curX[L] = gx(L) + NODE_W + H_GAP; }

    // Exits that leave downward (a diamond's bottom "no" path) or come from a lower
    // row enter the next node from below, so the line doesn't cut through the
    // branch nodes sitting between them on the way to the node's left side.
    // A diamond's bottom tip is one of its own exits, so a merge enters a
    // diamond at its left tip, joining the line that already arrives there.
    function exitEntrySide(ex, L, id) {
        if (tokens[id] === 'if' || tokens[id] === 'if2' || tokens[id] === 'while') return 'left';
        if (ex.fromSide === 'bottom') return 'bottom';
        if (ex.y !== undefined && ex.y > gy(L)) return 'bottom';
        return 'left';
    }

    function connectToPrev(L, id) {
        // Diamond "no" chain exits: drain onto the very next node (connects chained ifs)
        pendingNoPathExits.concat(pendingExits).forEach(function (ex) {
            var c = { fromId: ex.fromId, fromSide: ex.fromSide, toId: id, toSide: exitEntrySide(ex, L, id) };
            if (ex.fromSide === 'bottom' && dropLevel[ex.fromId] !== undefined) c.drop = dropLevel[ex.fromId];
            autoConns.push(c);
        });
        pendingNoPathExits = [];
        pendingExits = [];

        if (pendingBranch) {
            autoConns.push({ fromId: pendingBranch.fromId, fromSide: pendingBranch.fromSide, toId: id, toSide: pendingBranch.toSide });
            pendingBranch = null;
        } else if (lastNodeId[L] !== undefined) {
            autoConns.push({ fromId: lastNodeId[L], fromSide: 'right', toId: id, toSide: 'left' });
        }
        lastNodeId[L] = id;
    }

    // A branch without nodes ("none"): its line goes on to the node after endif.
    function keepEmptyBranch(L) {
        if (pendingBranch) pendingExits.push({ fromId: pendingBranch.fromId, fromSide: pendingBranch.fromSide, y: gy(L) });
        pendingBranch = null;
    }

    // Non-blank tokens. isPageName[i]: token i is the text after "pagebreak" on the same line.
    // tokLine[i]: source line of token i (null when the chart came without line info).
    var tokens = [], isPageName = [], tokLine = [];
    for (var r = 0; r < values.length; r++) {
        if (!(values[r] && values[r].replace(/\s/g, ''))) continue;
        tokens.push(values[r]);
        tokLine.push(srcLines ? srcLines[r] : null);
        isPageName.push(r > 0 && values[r - 1] === 'pagebreak' && (!srcLines || srcLines[r] === srcLines[r - 1]));
    }
    function sameLine(a, b) { return tokLine[a] === null || tokLine[a] === tokLine[b]; }

    // Selectors (#id .class) at the end of node lines, read over the whole file
    // so IDs are unique across pages. sel[i].text is the token without them.
    var RESERVED = FlowScript.RESERVED, sel = [], allIds = {};
    for (var i = 0; i < tokens.length; i++) {
        if (RESERVED.indexOf(tokens[i]) >= 0 || isPageName[i]) { sel.push({ text: tokens[i], id: null, classes: [] }); continue; }
        var s = FlowScript.splitSelectors(tokens[i]);
        if (s.id && allIds[s.id]) { console.warn('FlowScript: duplicate ID #' + s.id + ' ignored'); s.id = null; }
        if (s.id) allIds[s.id] = true;
        sel.push(s);
    }
    window._fsAllIds = allIds;

    // Put a node's ID, classes, source line and plain label on its <li>.
    function tagNode(id, selTok, label) {
        var li = document.getElementById(String(id));
        if (!li) return;
        var s = sel[selTok] || { id: null, classes: [] };
        if (s.id) li.dataset.fsId = s.id;
        if (s.classes.length) li.dataset.fsClass = s.classes.join(' ');
        if (tokLine[selTok] !== null && tokLine[selTok] !== undefined) li.dataset.fsLine = tokLine[selTok];
        li.dataset.fsLabel = label || '';
    }
    // An attached "<- file(...)" icon follows its node: ID "<id>-file".
    function tagFile(fileId, nodeId) {
        var f = document.getElementById(String(fileId)), n = document.getElementById(String(nodeId));
        if (!f || !n) return;
        f.dataset.fileOf = String(nodeId);
        if (n.dataset.fsId) { f.dataset.fsId = n.dataset.fsId + '-file'; allIds[f.dataset.fsId] = true; }
        if (n.dataset.fsClass) f.dataset.fsClass = n.dataset.fsClass;
    }

    // Pages (sheets): a top-level "pagebreak <name>" line starts a new, independent
    // chart. Only the selected page (?page=N, 1-based) is drawn. Tokens of other
    // pages become null, so node ids stay the global token index.
    var pageOfTok = [], pageNames = [''], pageUsed = [false], pg = 0, depth = 0;
    for (var i = 0; i < tokens.length; i++) {
        var t = tokens[i];
        if (isPageName[i] && tokens[i - 1] === 'pagebreak') { pageOfTok[i] = -1; continue; }
        if (t === 'pagebreak') {
            pageOfTok[i] = -1;
            if (depth > 0) { console.warn('pagebreak inside an if or while block is ignored'); continue; }
            pg++;
            pageNames[pg] = isPageName[i + 1] ? tokens[i + 1].trim() : '';
            pageUsed[pg] = false;
            continue;
        }
        if (t === 'if' || t === 'if2' || t === 'while') depth++;
        if (t === 'endif' || t === 'endwhile') depth = Math.max(0, depth - 1);
        pageOfTok[i] = pg;
        if (t.trim() !== 'none' && t.trim() !== 'endprocess') pageUsed[pg] = true;
    }
    var visiblePages = [];
    for (var p = 0; p <= pg; p++) if (pageUsed[p]) visiblePages.push(p);
    var reqPage = parseInt(new URLSearchParams(window.location.search).get('page'), 10) || 1;
    var activeIdx = Math.min(Math.max(reqPage, 1), Math.max(visiblePages.length, 1)) - 1;
    var activePage = visiblePages.length ? visiblePages[activeIdx] : 0;
    for (var i = 0; i < tokens.length; i++) if (pageOfTok[i] !== activePage) tokens[i] = null;

    window._pages = visiblePages.map(function (p, k) { return pageNames[p] || 'Page ' + (k + 1); });
    window._page = activeIdx;
    if (window._pages.length > 1) buildSheetTabs(window._pages, activeIdx);

    var FILE_RE = /<-\s+file\(/;
    // Is token i the first node of a branch that is entered from the top?
    function startsBelow(b, i) {
        if (b.side !== (b.type === 'if2' ? 'then' : 'else')) return false;
        return b.tok[b.side] === i - 1 || (tokens[i - 1] === 'db' && b.tok[b.side] === i - 2);
    }

    // The blocks (if, if2, while) as a tree, to give every branch its own rows.
    // branchRow[i]: row of the branch that token i (then/else) starts.
    // dropLevel[id]: how deep blocks are nested in a loop or an if, so that the
    // "no" lines of nested blocks run below each other instead of on top.
    // files, loops: extra space (in rows) above a branch's row, for files attached
    // above its nodes and for the return lines of its loops.
    var blockEnd = {}, dropLevel = {}, branchRow = {}, roots = [], open = [];
    for (var i = 0; i < tokens.length; i++) {
        var t = tokens[i], top = open[open.length - 1];
        if (t === 'if' || t === 'if2' || t === 'while') {
            var block = { id: i, type: t, side: 'then', then: [], else: [], tok: {}, drops: 0,
                          files: { then: 0, else: 0 }, loops: { then: 0, else: 0 } };
            (top ? top[top.side] : roots).push(block);
            open.push(block);
        } else if ((t === 'then' || t === 'else') && top && top.type !== 'while') {
            top.side = t;
            top.tok[t] = i;
        } else if ((t === 'endif' || t === 'endwhile') && top && (top.type === 'while') === (t === 'endwhile')) {
            open.pop();
            blockEnd[top.id] = i;
            if (top.type === 'while' || top.drops) dropLevel[top.id] = top.drops;
            var outer = open[open.length - 1];
            if (outer) {
                outer.drops = Math.max(outer.drops, top.drops + 1);
                var row = top.type === 'if2' ? 'else' : 'then';   // the side in the diamond's row
                outer.files[outer.side] = Math.max(outer.files[outer.side], top.files[row]);
                outer.loops[outer.side] = Math.max(outer.loops[outer.side], top.type === 'while' ? 0.5 : top.loops[row]);
            }
        } else if (top && FILE_RE.test(t || '') && !startsBelow(top, i)) {
            top.files[top.side] = 0.5;
        }
    }
    function room(b, side) { return b.files[side] + b.loops[side]; }
    function rowsOf(blocks) {
        return blocks.reduce(function (n, b) { return Math.max(n, blockRows(b)); }, 1);
    }
    // Rows of a branch. One entered from the top puts a file attached to its
    // first node below that node (attachedFileSpot), which takes another row.
    function branchRows(b, side) {
        var n = rowsOf(b[side]), first = tokens[b.tok[side] + 1];
        if (first === 'db') first = tokens[b.tok[side] + 2];
        var fromTop = side === (b.type === 'if2' ? 'then' : 'else');
        return (fromTop ? room(b, side) : 0) + (fromTop && FILE_RE.test(first || '') ? Math.max(n, 2) : n);
    }
    function blockRows(b) {
        if (b.type === 'while') return rowsOf(b.then);
        if (b.type === 'if2') return branchRows(b, 'then') + rowsOf(b.else);
        return rowsOf(b.then) + (b.tok.else !== undefined ? branchRows(b, 'else') : 0);
    }
    // "if" has its then-branch in its own row and the else below; "if2" the reverse.
    function assignRows(blocks, row) {
        blocks.forEach(function (b) {
            var thenRow = row, elseRow = row;
            if (b.type === 'if') elseRow += rowsOf(b.then) + room(b, 'else');
            if (b.type === 'if2') thenRow += rowsOf(b.else) + room(b, 'then');
            branchRow[b.tok.then] = thenRow;
            branchRow[b.tok.else] = elseRow;
            assignRows(b.then, thenRow);
            assignRows(b.else, elseRow);
        });
    }
    assignRows(roots, 0);
    // A loop line above files in the first row needs more room below the toolbar.
    if (roots.some(function (b) {
        var row = b.type === 'if2' ? 'else' : 'then';
        return b.files[row] && (b.type === 'while' || b.loops[row]);
    })) TOP_BUFFER += 100;

    var laneOf = [], lane = 0;
    for (var i = 0; i < tokens.length; i++) {
        var t = tokens[i];
        if (t === 'endthen' || t === 'endelse') lane = Math.max(0, lane - 1);
        if (t === 'then'    || t === 'else')    lane++;
        laneOf.push(lane);
    }

    for (var i = 0; i < tokens.length; i++) {
        if (!tokens[i]) continue;
        var tok = tokens[i], L = laneOf[i];

        switch (tok) {
            case 'if': {
                var label = sel[i + 1] ? sel[i + 1].text : '';
                tokens[i + 1] = null;
                var px = gx(L);
                mkDiamond(L, px, label.trim(), i);
                tagNode(i, i + 1, label.trim());
                advance(L);
                curX[L + 1] = gx(L);
                diamondX[i] = px;
                diamondType[i] = 'if';
                break;
            }
            case 'if2': {
                var label = sel[i + 1] ? sel[i + 1].text : '';
                tokens[i + 1] = null;
                var px = gx(L);
                mkDiamond(L, px, label.trim(), i, 'if2');
                tagNode(i, i + 1, label.trim());
                advance(L);
                curX[L + 1] = px;
                diamondX[i] = px;
                diamondType[i] = 'if2';
                break;
            }
            // A loop: "yes" runs right into the body, which stays in this lane;
            // endwhile leads back to the check, and "no" goes on after the loop.
            case 'while': {
                var label = '', selTok = i;
                if (tokens[i + 1] && sameLine(i, i + 1)) {
                    selTok = i + 1;
                    label = sel[i + 1].text.trim();
                    tokens[i + 1] = null;
                }
                mkDiamond(L, gx(L), label, i, 'while');
                tagNode(i, selTok, label);
                advance(L);
                loopStack.push({ id: i, lane: L, tracks: 0 });
                break;
            }
            case 'endwhile': {
                var loop = loopStack[loopStack.length - 1];
                if (!loop || loop.lane !== L) {
                    console.warn('FlowScript: endwhile without a matching while is ignored');
                    break;
                }
                loopStack.pop();
                var backs = pendingNoPathExits.concat(pendingExits);
                if (lastNodeId[L] !== undefined) backs.push({ fromId: lastNodeId[L], fromSide: 'right' });
                // The last box of an else-branch is a dead end: only the main path goes
                // back, unless the else-branch is the only way back there is.
                var main = backs.filter(function (ex) { return !ex.inElse; });
                if (main.length) backs = main;
                // Every way back gets its own track around the loop, lower rows
                // further out, so the lines neither meet nor cross on the way.
                backs.sort(function (a, b) {
                    function top(id) { return parseFloat(document.getElementById(String(id)).style.top); }
                    // a diamond's bottom line runs below everything it skips
                    function y(ex) {
                        if (ex.fromSide !== 'bottom') return top(ex.fromId);
                        return Math.max.apply(null, [ex.fromId].concat(nodesIn(ex.fromId)).map(top)) + 1;
                    }
                    return y(a) - y(b);
                });
                // Room for these lines between the loop and the next node
                var lastX = Math.max.apply(null, [loop.id].concat(nodesIn(loop.id)).map(function (id) {
                    return parseFloat(document.getElementById(String(id)).style.left);
                }));
                if (backs.length) curX[L] = Math.max(gx(L), lastX + NODE_W + H_GAP + 60 + 12 * (loop.tracks + backs.length - 1));
                var outerLoop = loopStack[loopStack.length - 1];
                if (outerLoop) outerLoop.tracks = Math.max(outerLoop.tracks, loop.tracks + backs.length);
                backs.forEach(function (ex, k) {
                    autoConns.push({ fromId: ex.fromId, fromSide: ex.fromSide, toId: loop.id, toSide: 'top',
                                     loop: loop.tracks + k, drop: dropLevel[ex.fromId] });
                });
                pendingNoPathExits = [];
                pendingExits = [{ fromId: loop.id, fromSide: 'bottom' }];
                lastNodeId[L] = undefined;
                break;
            }
            case 'then': {
                if (branchRow[i] !== undefined) laneY[L] = branchRow[i] * ROW_H + sectionBaseY;
                var dId = lastDiamondId[L - 1];
                if (dId !== undefined) {
                    if (diamondType[dId] === 'if2') {
                        pendingBranch = { fromId: dId, fromSide: 'bottom', toSide: 'top' };
                    } else {
                        pendingBranch = { fromId: dId, fromSide: 'right', toSide: 'left' };
                    }
                }
                break;
            }
            case 'else': {
                if (branchRow[i] !== undefined) laneY[L] = branchRow[i] * ROW_H + sectionBaseY;
                var dId = lastDiamondId[L - 1];
                if (dId !== undefined) {
                    diamondHadElse[dId] = true;
                    if (diamondType[dId] === 'if2') {
                        pendingBranch = { fromId: dId, fromSide: 'right', toSide: 'left' };
                        curX[L] = gx(L - 1);
                    } else {
                        pendingBranch = { fromId: dId, fromSide: 'bottom', toSide: 'top' };
                        curX[L] = diamondX[dId] || 0;
                    }
                }
                // Save then-exits so else-branch nodes don't drain them
                pendingExitsStack.push(pendingExits.concat(pendingNoPathExits));
                pendingExits = [];
                pendingNoPathExits = [];
                break;
            }
            case 'endthen': {
                keepEmptyBranch(L);
                var thenExitId = lastNodeId[L + 1];
                if (thenExitId !== undefined) {
                    lastNodeId[L + 1] = undefined;
                    // Peek at next meaningful token
                    var nextTok = null;
                    for (var j = i + 1; j < tokens.length; j++) {
                        if (tokens[j] && tokens[j].trim()) { nextTok = tokens[j]; break; }
                    }
                    if (nextTok === 'else') {
                        // else follows: then-exit reconnects at post-endif node
                        pendingExits.push({ fromId: thenExitId, fromSide: 'right', y: gy(L + 1) });
                        curX[L] = Math.max(gx(L), gx(L + 1) || 0);
                    } else {
                        // No else: the yes-branch merges back into the node after endif,
                        // together with the diamond's "no" path.
                        pendingExits.push({ fromId: thenExitId, fromSide: 'right', y: gy(L + 1) });
                        var dId2 = lastDiamondId[L];
                        if (dId2 !== undefined) {
                            var noSide = diamondType[dId2] === 'if2' ? 'right' : 'bottom';
                            pendingNoPathExits.push({ fromId: dId2, fromSide: noSide, y: gy(L) });
                            delete lastDiamondId[L];
                        }
                        lastNodeId[L] = undefined;
                        curX[L] = Math.max(gx(L), gx(L + 1) || 0);
                    }
                } else if (diamondType[lastDiamondId[L]] === 'if') {
                    // The branch ended in endflow: still keep later nodes clear of it
                    curX[L] = Math.max(gx(L), gx(L + 1));
                }
                pendingBranch = null;
                break;
            }
            case 'endelse':
                keepEmptyBranch(L);
                if (lastNodeId[L + 1] !== undefined) {
                    pendingExits.push({ fromId: lastNodeId[L + 1], fromSide: 'right', y: gy(L + 1) });
                    lastNodeId[L + 1] = undefined;
                }
                // At the end of a loop these stop here (see endwhile). A diamond's own
                // yes/no always leads somewhere.
                pendingExits.forEach(function (ex) {
                    if (['if', 'if2', 'while'].indexOf(tokens[ex.fromId]) < 0) ex.inElse = true;
                });
                // Merge saved then-exits back so both branches connect to post-endif node
                pendingExits = pendingExits.concat(pendingExitsStack.pop() || []);
                pendingBranch = null;
                break;
            case 'endif': {
                var dId = lastDiamondId[L];
                // If no else branch, the diamond's no-path also exits to next node
                if (dId !== undefined && !diamondHadElse[dId]) {
                    var noSide = diamondType[dId] === 'if2' ? 'right' : 'bottom';
                    pendingExits.push({ fromId: dId, fromSide: noSide, y: gy(L) });
                }
                delete diamondHadElse[dId];
                lastNodeId[L] = undefined;
                pendingBranch = null;
                curX[L] = Math.max(gx(L), gx(L + 1) || 0);
                // When top-level endif leaves no pending connections, start a new flow section
                if (L === 0 && !loopStack.length && pendingExits.length === 0 && pendingNoPathExits.length === 0) {
                    sectionBaseY = maxPlacedY + 220;
                    Object.keys(laneY).forEach(function(k) { delete laneY[k]; });
                    curX[0] = 0;
                }
                break;
            }
            case 'endflow': {
                var efLabel = tokens[i + 1] || '', efSel = i;
                if (efLabel && sameLine(i, i + 1) && !['if','if2','else','endif','endthen','endflow','endelse','endprocess','then','none','file','db','while','endwhile'].includes(efLabel.trim())) {
                    tokens[i + 1] = null;
                    efSel = i + 1;
                    efLabel = sel[i + 1].text;
                } else {
                    efLabel = '';
                }
                mkEndflow(L, gx(L), i, efLabel.trim());
                tagNode(i, efSel, efLabel.trim());
                advance(L);
                break;
            }
            case 'file': {
                var label = sel[i + 1] ? sel[i + 1].text : '';
                tokens[i + 1] = null;
                mkProcFile(L, gx(L), label.trim(), i, false);
                tagNode(i, i + 1, label.trim());
                advance(L);
                break;
            }
            case 'db': {
                var label = sel[i + 1] ? sel[i + 1].text : '';
                tokens[i + 1] = null;
                var trimmedDb = label.trim();
                var fmDb = trimmedDb.match(/^(.*?)\s+<-\s+file\(([^)]*)\)\s*$/i);
                if (fmDb) {
                    var dbLabel = fmDb[1].trim();
                    var fileLabel = fmDb[2].trim();
                    var colX = gx(L);
                    var spot = attachedFileSpot(colX);
                    mkProcDb(L, colX, dbLabel, i);
                    tagNode(i, i + 1, dbLabel);
                    advance(L);
                    var fileId = '__f' + i;
                    mkProcFile(L, spot.x, fileLabel !== 'none' ? fileLabel : '', fileId, true, gy(L) - spot.up);
                    if (spot.below) maxPlacedY = Math.max(maxPlacedY, gy(L) - spot.up);
                    autoConns.push({ fromId: fileId, fromSide: spot.fromSide, toId: i, toSide: spot.toSide });
                    tagFile(fileId, i);
                } else {
                    mkProcDb(L, gx(L), trimmedDb, i);
                    tagNode(i, i + 1, trimmedDb);
                    advance(L);
                }
                break;
            }
            case 'endprocess':
            case 'none':
                break;
            default:
                if (tok.trim() && !sel[i].text) {
                    console.warn('FlowScript: line with only selectors ignored: ' + tok.trim());
                } else if (tok.trim()) {
                    var trimmed = sel[i].text;
                    var fm = trimmed.match(/^(.*?)\s+<-\s+file\(([^)]*)\)\s*$/i);
                    if (fm) {
                        var procPart = fm[1].trim();
                        var fileLabel = fm[2].trim();
                        var um2 = procPart.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
                        var pLabel = um2 ? um2[1].trim() : procPart;
                        var pUrl   = (um2 && um2[2] !== 'none') ? um2[2].trim() : '';
                        var colX = gx(L);
                        var spot = attachedFileSpot(colX);
                        // Process first so connectToPrev chains prev → process
                        mkProcDoc(L, colX, pLabel, pUrl, i);
                        tagNode(i, i, pLabel);
                        advance(L);
                        // File placed above the process (or below it, see attachedFileSpot)
                        var fileId = '__f' + i;
                        mkProcFile(L, spot.x, fileLabel !== 'none' ? fileLabel : '', fileId, true, gy(L) - spot.up);
                        if (spot.below) maxPlacedY = Math.max(maxPlacedY, gy(L) - spot.up);
                        autoConns.push({ fromId: fileId, fromSide: spot.fromSide, toId: i, toSide: spot.toSide });
                        tagFile(fileId, i);
                    } else {
                        var um = trimmed.match(/^(.*?)\s*\(([^)]*)\)\s*$/);
                        var nodeLabel = um ? um[1].trim() : trimmed;
                        var nodeUrl   = (um && um[2] !== 'none') ? um[2].trim() : '';
                        mkProcDoc(L, gx(L), nodeLabel, nodeUrl, i);
                        tagNode(i, i, nodeLabel);
                        advance(L);
                    }
                }
        }
    }

    if (loopStack.length) console.warn('FlowScript: while without endwhile; the loop is not closed');

    // Loop lines run around the loop's nodes, wherever those are (connect.js).
    autoConns.forEach(function (c) {
        if (c.loop !== undefined) c.around = nodesIn(c.toId);
        if (dropLevel[c.fromId] !== undefined && c.fromSide === 'bottom') c.under = nodesIn(c.fromId);
    });

    window._autoConns = autoConns;
    mainUL.style.minHeight = (maxPlacedY + 600) + 'px';

    // Ids of the nodes inside a block (from its diamond to its endif/endwhile).
    function nodesIn(id) {
        var ids = [];
        for (var k = +id + 1; k < blockEnd[id]; k++) {
            [k, '__f' + k].forEach(function (n) { if (document.getElementById(String(n))) ids.push(String(n)); });
        }
        return ids;
    }

    function place(li, L, px) {
        li.style.position = 'absolute';
        li.style.left = px + 'px';
        li.style.top  = gy(L) + 'px';
        mainUL.appendChild(li);
        maxPlacedY = Math.max(maxPlacedY, gy(L));
    }

    function mkProcess(L, px, body, id) {
        var li = document.createElement('li');
        li.id = id;
        li.innerHTML =
            '<p class="process">' + body + '</p>' +
            '<a href="./chart.html">document:none</a>' +
            '<div class="modal none">' +
            '<input type="text" class="filename" placeholder="file name">' +
            '<input type="text" class="url" placeholder="url">' +
            '<br></div>';
        place(li, L, px);
        li.addEventListener('click', makeHandler(id));
        connectToPrev(L, id);
    }

    // Where to put a file attached with "<- file(...)". Normally straight above the
    // node; but when the node is entered from the top (first node of a downward
    // branch) that spot is on the incoming line, so shift it beside the line.
    function attachedFileSpot(colX) {
        var fromTop = pendingBranch && pendingBranch.toSide === 'top';
        if (!fromTop) return { x: colX, up: 180, fromSide: 'bottom', toSide: 'top' };
        // The node's top is taken by the incoming line, so the file goes below
        // the node, where no flow line runs.
        return { x: colX, up: -180, fromSide: 'top', toSide: 'bottom', below: true };
    }

    function mkProcFile(L, px, label, id, skipConn, overrideY) {
        var li = document.createElement('li');
        li.id = id;
        li.innerHTML = '<div class="proc-file"><span class="proc-file-label">' + (label || '') + '</span></div>';
        li.style.position = 'absolute';
        li.style.left = px + 'px';
        li.style.top = (overrideY !== undefined ? overrideY : gy(L)) + 'px';
        mainUL.appendChild(li);
        if (overrideY === undefined) maxPlacedY = Math.max(maxPlacedY, gy(L));
        if (!skipConn) connectToPrev(L, id);
    }

    function mkProcDb(L, px, label, id) {
        var li = document.createElement('li');
        li.id = id;
        li.innerHTML = '<div class="proc-db"><span class="proc-db-label">' + (label || '') + '</span></div>';
        place(li, L, px);
        connectToPrev(L, id);
    }

    function mkProcDoc(L, px, label, url, id) {
        var li = document.createElement('li');
        li.id = id;
        li.innerHTML =
            '<div class="proc-doc">' +
            '<span class="proc-doc-label">' + label + '</span>' +
            '<input type="text" class="proc-doc-url" placeholder="none">' +
            '</div>';
        place(li, L, px);
        var urlInput = li.querySelector('.proc-doc-url');
        if (url) urlInput.value = url;
        urlInput.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' && this.value.trim()) window.open(this.value.trim(), '_blank');
        });
        connectToPrev(L, id);
    }

    function mkDiamond(L, px, body, id, extraClass) {
        var li = document.createElement('li');
        li.id = id;
        li.className = extraClass ? 'd ' + extraClass : 'd';
        li.innerHTML =
            '<div class="diamond"><p class="d-body">' + body + '</p></div>' +
            '<span class="y">yes</span><span class="n">no</span>';
        place(li, L, px);
        connectToPrev(L, id);
        lastDiamondId[L] = id;
    }

    function mkEndflow(L, px, id, label) {
        var li = document.createElement('li');
        li.id = id;
        li.className = 'half ef';
        li.innerHTML = '<div class="endflow"></div><input type="text" class="endflow-label">';
        if (label) li.querySelector('.endflow-label').value = label;
        place(li, L, px);
        connectToPrev(L, id);
        lastNodeId[L] = undefined;
    }

    function makeHandler(id) {
        return function () {
            var modal  = document.querySelector('[id="' + id + '"] .modal');
            var a      = document.querySelector('[id="' + id + '"] a');
            var urlEl  = document.querySelector('[id="' + id + '"] .url');
            var nameEl = document.querySelector('[id="' + id + '"] .filename');
            if (modal)  modal.classList.remove('none');
            if (urlEl  && a) a.href      = urlEl.value;
            if (nameEl && a) a.innerHTML = nameEl.value || 'document:none';
        };
    }

    // Excel-like sheet tabs; each tab reloads the chart with ?page=N.
    function buildSheetTabs(names, active) {
        var nav = document.createElement('nav');
        nav.className = 'sheet-tabs';
        names.forEach(function (name, k) {
            var b = document.createElement('button');
            b.type = 'button';
            b.className = 'sheet-tab' + (k === active ? ' active' : '');
            b.textContent = name;
            b.addEventListener('click', function () {
                if (k === active) return;
                var u = new URL(window.location.href);
                u.searchParams.set('page', k + 1);
                window.location.href = u.toString();
            });
            nav.appendChild(b);
        });
        document.body.appendChild(nav);
        document.body.classList.add('has-sheet-tabs');
    }

    document.addEventListener('click', function (e) {
        if (!e.target.closest('.process') && !e.target.closest('.url') && !e.target.closest('.filename')) {
            document.querySelectorAll('.modal').forEach(function (m) { m.classList.add('none'); });
        }
    });
});
