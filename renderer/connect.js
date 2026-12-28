(function () {
    var svg, connections = [], pendingFrom = null;
    var mouseX = 0, mouseY = 0, tempPath = null;

    window.addEventListener('DOMContentLoaded', function () {
        setupSVG();
        setupNodes();
        drawAutoConns();
        requestAnimationFrame(tick);
    });

    function setupSVG() {
        svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.id = 'conn-svg';
        svg.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:500;overflow:visible;';

        var defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
        defs.appendChild(makeMarker('arr', '#aaa'));
        defs.appendChild(makeMarker('arr-temp', '#888'));
        svg.appendChild(defs);
        document.body.appendChild(svg);

        document.addEventListener('mousemove', function (e) {
            mouseX = e.clientX;
            mouseY = e.clientY;
        });

        document.addEventListener('click', function (e) {
            if (pendingFrom && !e.target.classList.contains('conn-dot')) {
                clearPending();
            }
        });
    }

    function makeMarker(id, color) {
        var marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
        marker.setAttribute('id', id);
        marker.setAttribute('markerWidth', '8');
        marker.setAttribute('markerHeight', '6');
        marker.setAttribute('refX', '8');
        marker.setAttribute('refY', '3');
        marker.setAttribute('orient', 'auto');
        var poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        poly.setAttribute('points', '0 0, 8 3, 0 6');
        poly.setAttribute('fill', color);
        marker.appendChild(poly);
        return marker;
    }

    function setupNodes() {
        document.querySelectorAll('p.process').forEach(addDots);
        document.querySelectorAll('li.d').forEach(addDots);
        document.querySelectorAll('div.endflow').forEach(addDots);
        document.querySelectorAll('.proc-doc').forEach(addDots);
        document.querySelectorAll('.proc-file').forEach(addDots);
        document.querySelectorAll('.proc-db').forEach(addDots);
    }

    function getConnEl(id) {
        var li = document.getElementById(String(id));
        if (!li) return null;
        if (li.classList.contains('d')) return li;
        var proc = li.querySelector('p.process');
        if (proc) return proc;
        var ef = li.querySelector('div.endflow');
        if (ef) return ef;
        var pd = li.querySelector('.proc-doc');
        if (pd) return pd;
        var pf = li.querySelector('.proc-file');
        if (pf) return pf;
        var pdb = li.querySelector('.proc-db');
        if (pdb) return pdb;
        return li;
    }

    function drawAutoConns() {
        var list = window._autoConns || [];
        function els(ids) { return ids && ids.map(getConnEl); }
        list.forEach(function (c) {
            var fromEl = getConnEl(c.fromId);
            var toEl   = getConnEl(c.toId);
            if (!fromEl || !toEl) return;
            var path = makePath(false);
            svg.appendChild(path);
            connections.push({ from: fromEl, fromSide: c.fromSide, to: toEl, toSide: c.toSide, path: path,
                               file: /^__f/.test(String(c.fromId)), loop: c.loop, drop: c.drop,
                               around: els(c.around), under: els(c.under) });
        });
    }

    function addDots(el) {
        if (el.dataset.hasConn) return;
        el.dataset.hasConn = 'true';

        ['top', 'right', 'bottom', 'left'].forEach(function (side) {
            var dot = document.createElement('div');
            dot.className = 'conn-dot conn-dot-' + side;
            dot.dataset.side = side;
            el.appendChild(dot);

            dot.addEventListener('click', function (e) {
                e.stopPropagation();
                handleDotClick(el, side, dot);
            });
        });
    }

    function handleDotClick(el, side, dot) {
        if (!pendingFrom) {
            pendingFrom = { el: el, side: side, dot: dot };
            dot.style.opacity = '1';
            dot.style.background = '#ff6b35';
            dot.style.boxShadow = '0 0 6px rgba(255,107,53,0.6)';
            tempPath = makePath(true);
            svg.appendChild(tempPath);
        } else {
            if (pendingFrom.el === el) { clearPending(); return; }
            addManual(pendingFrom.el, pendingFrom.side, el, side);
            clearPending();
            fireChange();
        }
    }

    // A connection the user drew (or one loaded from a .flowstyle file).
    // Saved by flowstyle.js; right-click deletes it.
    function addManual(fromEl, fromSide, toEl, toSide) {
        var path = makePath(false);
        svg.appendChild(path);
        connections.push({ from: fromEl, fromSide: fromSide, to: toEl, toSide: toSide, path: path, manual: true });

        path.style.pointerEvents = 'stroke';
        path.addEventListener('contextmenu', function (e) {
            e.preventDefault();
            svg.removeChild(path);
            connections = connections.filter(function (c) { return c.path !== path; });
            fireChange();
        });
    }

    function fireChange() {
        document.dispatchEvent(new CustomEvent('fs:change', { detail: { kind: 'connect' } }));
    }

    function clearPending() {
        if (pendingFrom) {
            pendingFrom.dot.style.opacity = '';
            pendingFrom.dot.style.background = '';
            pendingFrom.dot.style.boxShadow = '';
            pendingFrom = null;
        }
        if (tempPath) { svg.removeChild(tempPath); tempPath = null; }
    }

    function makePath(dashed) {
        var path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', dashed ? '#888' : '#aaa');
        path.setAttribute('stroke-width', '1.5');
        if (dashed) path.setAttribute('stroke-dasharray', '5,4');
        path.setAttribute('marker-end', dashed ? 'url(#arr-temp)' : 'url(#arr)');
        return path;
    }

    function isHoriz(s) { return s === 'left' || s === 'right'; }

    // True when the plain route works: the target lies in the direction the
    // line leaves p1 and enters p2, so no detour around the boxes is needed.
    function isForward(x1, y1, s1, x2, y2, s2) {
        var okX1 = s1 === 'right' ? x2 >= x1 : s1 === 'left' ? x2 <= x1 : true;
        var okY1 = s1 === 'bottom' ? y2 >= y1 : s1 === 'top' ? y2 <= y1 : true;
        var okX2 = s2 === 'left' ? x1 <= x2 : s2 === 'right' ? x1 >= x2 : true;
        var okY2 = s2 === 'top' ? y1 <= y2 : s2 === 'bottom' ? y1 >= y2 : true;
        return okX1 && okY1 && okX2 && okY2;
    }

    // Connection lines are straight horizontal/vertical segments between side
    // midpoints. export.js draws the same path data and takes the arrow
    // direction from the last segment.
    function orthoD(x1, y1, s1, x2, y2, s2, yb, drop, stub) {
        var sc = window._chartScale || 1, st = 20 * sc, gap = 60 * sc;
        // Less than 2px apart (rounding): one straight line, no kink
        if (!isHoriz(s1) && !isHoriz(s2) && s1 !== s2 && Math.abs(x1 - x2) < 2) x2 = x1;
        if (isHoriz(s1) && isHoriz(s2) && s1 !== s2 && Math.abs(y1 - y2) < 2) y2 = y1;
        var pts = [[x1, y1]];
        var fwd = isForward(x1, y1, s1, x2, y2, s2);
        if (s1 === 'bottom' && s2 === 'bottom') {
            // a diamond's "no" path skipping ahead; yb is shared in tick()
            if (yb === undefined) yb = Math.max(y1, y2) + gap;
            pts.push([x1, yb], [x2, yb]);
        } else if (s1 === 'top' && s2 === 'top') {
            var yt = Math.min(y1, y2) - gap;
            pts.push([x1, yt], [x2, yt]);
        } else if (isHoriz(s1) && isHoriz(s2)) {
            if (fwd) {
                var mx = stub ? x2 - stub : (x1 + x2) / 2;
                pts.push([mx, y1], [mx, y2]);
            } else {
                var ax = x1 + (s1 === 'right' ? st : -st), bx = x2 + (s2 === 'right' ? st : -st), my = (y1 + y2) / 2;
                pts.push([ax, y1], [ax, my], [bx, my], [bx, y2]);
            }
        } else if (!isHoriz(s1) && !isHoriz(s2)) {
            if (fwd) {
                var my2 = (y1 + y2) / 2;
                pts.push([x1, my2], [x2, my2]);
            } else {
                var ay = y1 + (s1 === 'bottom' ? st : -st), by = y2 + (s2 === 'bottom' ? st : -st), mx2 = (x1 + x2) / 2;
                pts.push([x1, ay], [mx2, ay], [mx2, by], [x2, by]);
            }
        } else if (isHoriz(s1)) {
            if (fwd) pts.push([x2, y1]);
            else {
                var ax2 = x1 + (s1 === 'right' ? st : -st), by2 = y2 + (s2 === 'bottom' ? st : -st);
                pts.push([ax2, y1], [ax2, by2], [x2, by2]);
            }
        } else {
            if (fwd) pts.push([x1, y2]);
            else {
                var ay2 = y1 + (s1 === 'bottom' ? drop || st : -st), bx2 = x2 + (s2 === 'right' ? st : -(stub || st));
                pts.push([x1, ay2], [bx2, ay2], [bx2, y2]);
            }
        }
        pts.push([x2, y2]);
        return pathD(pts);
    }

    // The way back to a loop's check: right, past the loop's last node, then up
    // and over the row into the check. c.loop is the line's own track (0 = innermost).
    function loopD(c, p1, p2, yb) {
        var sc = window._chartScale || 1;
        var top = Math.min(rowTop(c.to), rowTop(c.from)), right = p1[0];
        c.around.forEach(function (el) {
            right = Math.max(right, edgePt(el, 'right')[0]);
            top = Math.min(top, rowTop(el));   // e.g. a file above a node
        });
        top -= (60 + 14 * c.loop) * sc;
        right += (60 + 12 * c.loop) * sc;   // chart.js leaves this much room after the loop
        var pts = [p1];
        if (c.fromSide === 'bottom') pts.push([p1[0], yb], [right, yb]);
        else pts.push([right, p1[1]]);
        pts.push([right, top], [p2[0], top], p2);
        return chevrons(pts) + pathD(pts);
    }

    // Small open arrows halfway along the long parts of a line, since its real
    // arrowhead may be far away. They come first in the path data, so the
    // arrowhead (here and in export.js) still goes on the line's end.
    function chevrons(pts) {
        var sc = window._chartScale || 1, a = 5 * sc, d = '';
        for (var i = 1; i < pts.length - 1; i++) {
            var p = pts[i - 1], q = pts[i], dx = Math.sign(q[0] - p[0]), dy = Math.sign(q[1] - p[1]);
            if (Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) < 150 * sc) continue;
            var x = (p[0] + q[0]) / 2, y = (p[1] + q[1]) / 2;
            d += 'M ' + (x - a * (dx + dy)) + ',' + (y - a * (dy + dx)) + ' L ' + x + ',' + y +
                 ' L ' + (x - a * (dx - dy)) + ',' + (y - a * (dy - dx)) + ' ';
        }
        return d;
    }

    // Several branches that merge into one node keep their own lines up to it:
    // side by side into its bottom, or one after the other before a left tip.
    // The deeper a line runs, the further right it goes up, so they don't cross.
    function spreadMerges(pts) {
        var sc = window._chartScale || 1, groups = [];
        connections.forEach(function (c, k) {
            var q = pts[k];
            if (c.manual || c.file || c.loop !== undefined || (q.s2 !== 'bottom' && q.s2 !== 'left')) return;
            q.run = q.bb ? q.yb : q.s1 === 'bottom' ? belowY(c, q.p1[1]) : q.p1[1];
            if (q.s2 === 'left' && q.run <= q.p2[1] + 2 * sc) return;
            var g = groups.filter(function (g) { return g.to === c.to && g.side === q.s2; })[0];
            if (!g) groups.push(g = { to: c.to, side: q.s2, list: [] });
            g.list.push(q);
        });
        groups.forEach(function (g) {
            g.list.sort(function (a, b) { return a.run - b.run; });
            g.list.forEach(function (q, k) {
                var n = g.list.length;
                if (g.side === 'bottom') q.p2 = [q.p2[0] + (k - (n - 1) / 2) * Math.min(12, 48 / n) * sc, q.p2[1]];
                else q.stub = (20 + (n - 1 - k) * Math.min(9, 45 / n)) * sc;
            });
        });
    }

    // Height of a "no" line that skips ahead: below its row, or below all the
    // nodes it skips when they take up several rows (c.under).
    function belowY(c, y) {
        var sc = window._chartScale || 1;
        (c.under || []).forEach(function (el) {
            y = Math.max(y, edgePt(el, 'bottom')[1] - (el.classList.contains('d') ? 0 : 4 * sc));
        });
        return y + (60 + 20 * (c.drop || 0)) * sc;
    }

    // Top of the boxes in an element's row; a diamond's tip is 5px below it.
    function rowTop(el) {
        return edgePt(el, 'top')[1] - (el.classList.contains('d') ? 5 * (window._chartScale || 1) : 0);
    }

    function pathD(pts) {
        var d = '';
        pts.forEach(function (p, i) {
            if (i > 0 && p[0] === pts[i - 1][0] && p[1] === pts[i - 1][1]) return;
            d += (d ? ' L ' : 'M ') + p[0] + ',' + p[1];
        });
        return d;
    }

    // An attached file isn't a flow step, so after it is dragged its line
    // leaves from whichever side faces the node.
    function fileSides(c) {
        var p1 = edgePt(c.from, c.fromSide), p2 = edgePt(c.to, c.toSide);
        if (isForward(p1[0], p1[1], c.fromSide, p2[0], p2[1], c.toSide)) return [c.fromSide, c.toSide];
        var f = c.from.getBoundingClientRect(), t = c.to.getBoundingClientRect();
        var hgap = Math.max(t.left - f.right, f.left - t.right);
        var vgap = Math.max(t.top - f.bottom, f.top - t.bottom);
        var dx = (t.left + t.right - f.left - f.right) / 2, dy = (t.top + t.bottom - f.top - f.bottom) / 2;
        if (vgap >= hgap) return dy > 0 ? ['bottom', 'top'] : ['top', 'bottom'];
        return dx > 0 ? ['right', 'left'] : ['left', 'right'];
    }

    // Only for the temporary line that follows the mouse while connecting.
    function bezierD(x1, y1, side1, x2, y2, side2) {
        var dist = Math.sqrt((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1));
        var cp = Math.min(dist / 2, Math.max(20, dist * 0.4));

        var cx1 = x1, cy1 = y1, cx2 = x2, cy2 = y2;
        if (side1 === 'right')  cx1 = x1 + cp;
        if (side1 === 'left')   cx1 = x1 - cp;
        if (side1 === 'bottom') cy1 = y1 + cp;
        if (side1 === 'top')    cy1 = y1 - cp;

        if (side2 === 'left')   cx2 = x2 - cp;
        if (side2 === 'right')  cx2 = x2 + cp;
        if (side2 === 'top')    cy2 = y2 - cp;
        if (side2 === 'bottom') cy2 = y2 + cp;

        return 'M ' + x1 + ',' + y1 + ' C ' + cx1 + ',' + cy1 + ' ' + cx2 + ',' + cy2 + ' ' + x2 + ',' + y2;
    }

    function edgePt(el, side) {
        var r = el.getBoundingClientRect();
        if (el.classList && el.classList.contains('d')) {
            var sc = r.height / 320;
            if (side === 'top')    return [r.left + r.width / 2, r.top + 85  * sc];
            if (side === 'bottom') return [r.left + r.width / 2, r.top + 216 * sc];
            if (side === 'left')   return [r.left,  r.top + 150 * sc];
            if (side === 'right')  return [r.right, r.top + 150 * sc];
        }
        if (side === 'top')    return [r.left + r.width / 2,  r.top];
        if (side === 'bottom') return [r.left + r.width / 2,  r.bottom];
        if (side === 'left')   return [r.left,                r.top + r.height / 2];
        if (side === 'right')  return [r.right,               r.top + r.height / 2];
    }

    function tick() {
        var sw = 1.5 * (window._chartScale || 1);
        var pts = connections.map(function (c) {
            var sides = c.file ? fileSides(c) : [c.fromSide, c.toSide];
            var p1 = edgePt(c.from, sides[0]), p2 = edgePt(c.to, sides[1]);
            var bb = sides[0] === 'bottom' && sides[1] === 'bottom';
            return { p1: p1, p2: p2, s1: sides[0], s2: sides[1], bb: bb, yb: bb ? belowY(c, Math.max(p1[1], p2[1])) : undefined };
        });
        // Bottom-to-bottom lines that share a node (chained ifs) run at one
        // depth, so they form one straight line instead of small steps.
        for (var pass = 0, changed = true; changed && pass < connections.length; pass++) {
            changed = false;
            for (var a = 0; a < connections.length; a++) {
                if (!pts[a].bb) continue;
                for (var b = a + 1; b < connections.length; b++) {
                    if (!pts[b].bb) continue;
                    var A = connections[a], B = connections[b];
                    if (A.drop !== undefined || B.drop !== undefined) continue;   // nested: own depth
                    if (A.from !== B.to && A.to !== B.from) continue;
                    var m = Math.max(pts[a].yb, pts[b].yb);
                    if (pts[a].yb !== m || pts[b].yb !== m) { pts[a].yb = pts[b].yb = m; changed = true; }
                }
            }
        }
        spreadMerges(pts);
        connections.forEach(function (c, k) {
            var q = pts[k];
            c.path.setAttribute('d', c.loop !== undefined ? loopD(c, q.p1, q.p2, belowY(c, q.p1[1]))
                : orthoD(q.p1[0], q.p1[1], q.s1, q.p2[0], q.p2[1], q.s2, q.yb, c.manual || c.file ? 0 : belowY(c, q.p1[1]) - q.p1[1], q.stub));
            c.path.setAttribute('stroke-width', sw);
        });
        if (pendingFrom && tempPath) {
            var p1 = edgePt(pendingFrom.el, pendingFrom.side);
            tempPath.setAttribute('d', bezierD(p1[0], p1[1], pendingFrom.side, mouseX, mouseY, null));
            tempPath.setAttribute('stroke-width', sw);
        }
        requestAnimationFrame(tick);
    }

    window._addConnNode = addDots;
    window._addManualConnection = addManual;
    window._connElFor = function (li) { return getConnEl(li.id); };
    window._removeManualConns = function () {
        connections = connections.filter(function (c) {
            if (!c.manual) return true;
            if (c.path.parentNode) svg.removeChild(c.path);
            return false;
        });
    };
    window._getConnections = function () { return connections.slice(); };

    window._removeConnsFor = function (el) {
        connections = connections.filter(function (c) {
            if (c.from === el || c.to === el) {
                if (c.path.parentNode) svg.removeChild(c.path);
                return false;
            }
            return true;
        });
    };
})();
