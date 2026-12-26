#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { render, FORMATS } from '../lib/render.js';
import { toMarkdown, extractScript, extractStyle, pageFile } from '../lib/markdown.js';

const USAGE = `Usage: freeflowchart [input.flowscript | input.txt | input.md | -] -o <out.png|out.pdf|out.md> [options]
       freeflowchart mcp        Run as an MCP server (stdio) for AI agents

Renders a FlowScript file to PNG or PDF. Reads stdin when input is "-" or omitted.
An input .md file (from a previous md export) is read from its flowscript code block
(and its flowstyle block, if any). For input name.flowscript (or name.txt), a
name.flowstyle file next to it is used as the style unless --style is given.

Options:
  -o, --output <file>   Output file. Format comes from the extension unless --format is set.
                        Omit to write to stdout (only when stdout is not a terminal).
  -e, --eval <script>   Use this script text instead of a file.
  -f, --format <fmt>    png | pdf | md (default: from --output extension, else png)
                        md writes a Markdown file (image, step outline, FlowScript
                        source) plus the PNG next to it.
  -s, --scale <n>       Pixel ratio, 1-4 (default 2)
  -p, --page <n>        Render only page n of a multi-page script (pagebreak lines).
                        Otherwise every page is rendered: PNG pages are written as
                        out-1.png, out-2.png, …; PDF gets one page per chart page.
  -t, --title <text>    Heading for md output (default: the file name)
      --style <file>    .flowstyle file: positions, colours and extra connections
                        (a CSS subset; see --syntax). "none" to ignore a sibling file.
  -l, --layout <file>   Also write the layout as JSON: node boxes (with source line
                        numbers), edges and detected issues. Use "-" for stdout.
      --syntax          Print the FlowScript language reference and exit.
  -h, --help            Show this help.`;

function parseArgs(argv) {
    const opts = { input: null, output: null, script: null, format: null, scale: 2, layout: null };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        const val = () => {
            if (i + 1 >= argv.length) fail(`Missing value for ${a}`);
            return argv[++i];
        };
        switch (a) {
            case '-o': case '--output': opts.output = val(); break;
            case '-e': case '--eval': opts.script = val(); break;
            case '-f': case '--format': opts.format = val().toLowerCase(); break;
            case '-s': case '--scale': opts.scale = Number(val()); break;
            case '-l': case '--layout': opts.layout = val(); break;
            case '-t': case '--title': opts.title = val(); break;
            case '-p': case '--page': opts.page = Number(val()); break;
            case '--style': opts.style = val(); break;
            case '--syntax': opts.syntax = true; break;
            case '-h': case '--help': opts.help = true; break;
            default:
                if (a.startsWith('-') && a !== '-') fail(`Unknown option ${a}`);
                if (opts.input) fail('Only one input file is allowed');
                opts.input = a;
        }
    }
    return opts;
}

function fail(msg) {
    process.stderr.write(`freeflowchart: ${msg}\n\n${USAGE}\n`);
    process.exit(2);
}

async function readStdin() {
    const chunks = [];
    for await (const c of process.stdin) chunks.push(c);
    return Buffer.concat(chunks).toString('utf8');
}

async function main() {
    // "freeflowchart mcp" runs the MCP server (stdio), so one package covers both.
    if (process.argv[2] === 'mcp') {
        await import('./mcp.js');
        return;
    }
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) { process.stdout.write(USAGE + '\n'); return; }
    if (opts.syntax) {
        const spec = new URL('../SPEC.md', import.meta.url);
        process.stdout.write(fs.readFileSync(spec, 'utf8'));
        return;
    }

    let script = opts.script, style = '';
    if (script == null) {
        if (opts.input && opts.input !== '-') {
            script = fs.readFileSync(opts.input, 'utf8');
            if (/\.(md|markdown)$/i.test(opts.input)) {
                style = extractStyle(script);
                try { script = extractScript(script); } catch (err) { fail(`${opts.input}: ${err.message}`); }
            } else if (opts.style === undefined) {
                const sibling = opts.input.replace(/\.[^./\\]*$/, '') + '.flowstyle';
                if (sibling !== opts.input && fs.existsSync(sibling)) {
                    style = fs.readFileSync(sibling, 'utf8');
                    process.stderr.write(`Using style ${sibling}\n`);
                }
            }
        }
        else if (process.stdin.isTTY) fail('No input: pass a file, "-" for stdin, or -e "<script>"');
        else script = await readStdin();
    }

    if (opts.style === 'none') style = '';
    else if (opts.style !== undefined) style = fs.readFileSync(opts.style, 'utf8');

    let format = opts.format;
    if (!format && opts.output) format = path.extname(opts.output).slice(1).toLowerCase() || null;
    format = format || 'png';
    if (format === 'markdown') format = 'md';
    if (format === 'md') {
        if (!opts.output || path.extname(opts.output).toLowerCase() !== '.md') fail('md output needs -o <file.md>');
        if (opts.layout === '-') fail('--layout - cannot be combined with md output');
    } else if (!FORMATS.includes(format)) fail(`Unsupported format "${format}" (use png, pdf or md)`);
    if (!(opts.scale >= 1 && opts.scale <= 4)) fail('--scale must be between 1 and 4');
    if (opts.page !== undefined && !(Number.isInteger(opts.page) && opts.page >= 1)) fail('--page must be 1 or more');
    if (!opts.output && opts.layout === '-') fail('--layout - needs -o <file> for the image');
    if (!opts.output && process.stdout.isTTY) fail('Refusing to write binary to a terminal; pass -o <file>');

    const result = await render(script, { format: format === 'md' ? 'png' : format, scale: opts.scale, page: opts.page, style });
    if (opts.page && opts.page > result.pageCount) fail(`--page ${opts.page}: the script has ${result.pageCount} page(s)`);
    const pages = result.pages;
    const n = pages.length;
    for (const pg of pages) for (const w of pg.warnings) process.stderr.write(`warning: renderer error (page ${pg.page}): ${w}\n`);
    const size = (pg) => `${pg.width}x${pg.height}`;
    const writePngs = (base) => pages.map((pg, i) => {
        const file = pageFile(base, i + 1, n);
        fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
        fs.writeFileSync(file, pg.buffer);
        process.stderr.write(`Wrote ${file} (${size(pg)}${n > 1 ? `, page ${pg.page}: ${pg.name}` : ''})\n`);
        return file;
    });

    if (format === 'md') {
        const mdFile = opts.output;
        const pngFiles = writePngs(mdFile.replace(/\.md$/i, '.png'));
        fs.writeFileSync(mdFile, toMarkdown(script, {
            title: opts.title || path.basename(mdFile, path.extname(mdFile)),
            imagePaths: pngFiles.map((f) => path.relative(path.dirname(path.resolve(mdFile)), path.resolve(f))),
            style,
        }));
        process.stderr.write(`Wrote ${mdFile}\n`);
    } else if (opts.output && format === 'png') {
        writePngs(opts.output);
    } else if (opts.output) {
        fs.mkdirSync(path.dirname(path.resolve(opts.output)), { recursive: true });
        fs.writeFileSync(opts.output, result.buffer);
        process.stderr.write(`Wrote ${opts.output} (${n} page${n > 1 ? 's' : ''}, pdf)\n`);
    } else {
        if (format === 'png' && n > 1) fail(`The script has ${n} pages: pass -o <file.png> or --page <n>`);
        process.stdout.write(result.buffer);
    }

    if (opts.layout) {
        const layout = n > 1
            ? { pages: pages.map((pg) => ({ page: pg.page, name: pg.name, ...pg.layout })) }
            : result.layout;
        const json = JSON.stringify(layout, null, 2) + '\n';
        if (opts.layout === '-') process.stdout.write(json);
        else {
            fs.writeFileSync(opts.layout, json);
            const nodes = pages.reduce((a, pg) => a + pg.layout.nodes.length, 0);
            const issues = pages.reduce((a, pg) => a + pg.layout.issues.length, 0);
            process.stderr.write(`Wrote ${opts.layout} (${nodes} nodes, ${issues} issues)\n`);
        }
    }
}

main().catch((err) => {
    process.stderr.write(`freeflowchart: ${err.message}\n`);
    process.exit(1);
});
