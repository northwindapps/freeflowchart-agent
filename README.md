# freeflowchart

[![npm](https://img.shields.io/npm/v/freeflowchart)](https://www.npmjs.com/package/freeflowchart)
[![MCP Registry](https://img.shields.io/badge/MCP%20Registry-io.github.northwindapps%2Ffreeflowchart-blue)](https://registry.modelcontextprotocol.io/v0/servers?search=freeflowchart)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**Let your AI agent draw flowcharts.** freeflowchart turns a few lines of plain text into
a clean flowchart PNG, PDF or Markdown doc. It runs as an MCP server for Claude Code,
Claude Desktop, Cursor and other clients, and as a CLI. Everything renders locally in
headless Chrome: no account, no API key, and rendering makes no network calls.

![A checkout flowchart rendered by freeflowchart](https://raw.githubusercontent.com/northwindapps/freeflowchart-agent/main/docs/example.png)

<details>
<summary>The text behind this chart</summary>

```
receive order
if in stock? #stock
  then
    charge card #charge
  endthen
else
    notify customer .warn
    endflow backordered
  endelse
endif
if2 payment declined?
  then
    endflow payment failed .error
  endthen
endif
db save order
endflow shipped #done
```

Optional colours, in a `.flowstyle` file next to it:

```css
diamond { fill: #fff2cc }
.error  { fill: #fdecea; text: #c00000 }
.warn   { fill: #fff4e5 }
#charge { font-weight: bold }
#done   { fill: #e6f4ea }
```

</details>

## Why

- **Made for agents.** The language reference is in the tool description, so the agent
  writes valid charts with no setup. PNGs come back as images it can look at, plus a JSON
  layout that flags overlapping nodes and crossing lines, so it can check and fix its own work.
- **Text in, diagram out.** Charts live as small text files you can diff, review and keep in
  a repo. Markdown export adds a step list and keeps the source, so the doc stays editable.
- **Local and private.** No server, no upload. Your flows never leave your machine.
- **Editable by hand.** Open the same files in the free [web editor](https://flowscript-fe2b2.web.app)
  to drag nodes, recolour them and save the changes back.

## Quick start (MCP)

Claude Code:

```sh
claude mcp add freeflowchart -- npx -y freeflowchart mcp
```

Claude Desktop, Cursor and other clients (`mcpServers` config):

```json
{
  "mcpServers": {
    "freeflowchart": {
      "command": "npx",
      "args": ["-y", "freeflowchart", "mcp"]
    }
  }
}
```

Then just ask, for example:

> Draw a flowchart of our signup process and save it as docs/signup.md

### Requirements

Node.js 18 or later and Chrome. An installed Google Chrome is used when present.
Otherwise a headless Chrome is downloaded once on first use into
`~/.cache/freeflowchart` (override with `FREEFLOWCHART_CACHE_DIR`). To use a
specific browser, set `PUPPETEER_EXECUTABLE_PATH`.

## Command line

```sh
npx freeflowchart chart.txt -o chart.png          # format from extension
npx freeflowchart chart.txt -o chart.pdf
cat chart.txt | npx freeflowchart -o chart.png    # stdin
npx freeflowchart -e "start
endflow" -o out.png                               # inline script
npx freeflowchart chart.txt -o chart.md -t "Checkout"  # Markdown doc + chart.png
npx freeflowchart chart.md -o chart.png           # re-render from an exported .md
npx freeflowchart --syntax                        # print the language reference
```

Options: `-f png|pdf|md`, `-t <title>` (heading for md output), `-p <n>` (only page n), `-s <scale 1-4>` (pixel ratio, default 2),
`-l <file.json|->` (also write the layout, see below). Without `-o`,
the image is written to stdout when stdout is piped.

## MCP tool

The server exposes one tool, `render_flowchart`:

| Argument | Type | Default | Notes |
|---|---|---|---|
| `script` | string | (required) | FlowScript source |
| `format` | `png` \| `pdf` | `png` | |
| `output_path` | string | none | Absolute path to save the file |
| `scale` | 1–4 | 2 | Resolution multiplier |
| `include_layout` | boolean | `true` | Include the JSON layout (see below) |
| `markdown_path` | string | none | Absolute path of a `.md` file to also write (see below) |
| `title` | string | file name | Heading for the Markdown file |
| `style` | string | none | `.flowstyle` text: positions, colours, extra connections (see below) |

**Safe file writes.** Paths may come from an agent acting on untrusted content, so the
MCP server only writes chart files: the name must end in `.png`, `.pdf` or `.md` to match
the format, hidden (`.`-prefixed) and system folders are refused (symlinks included),
and an existing file is only replaced if freeflowchart created it. Any ordinary folder
works. The CLI writes where you tell it.

PNG results come back as an image the agent can look at. PDFs are saved to
`output_path`, or to a temp file whose path is returned. The full language
reference (`npx freeflowchart --syntax`) is in the tool description, so agents can write
valid scripts without extra setup.

## Styles: `#id`, `.class` and `.flowstyle`

End a script line with `#id` or `.class` to name the node (they're removed from the
label), then decorate it with a `.flowstyle` file, a small subset of CSS:

```
charge card #charge
retry .error
```
```css
.error  { fill: #fdecea; text: #c00000 }
diamond { fill: #fff2cc }
#charge { font-weight: bold }
#check  { x: 400; y: 40 }          /* position, CSS px */
#failed:top -> #start:bottom       /* extra connection */
```

- CLI: `name.flowstyle` next to `name.flowscript` is used by itself, or pass `--style <file>`
  (`--style none` to skip it). MCP: pass the text as `style`.
- Properties: `fill`, `border`, `text`, `border-width`, `border-style`, `font-weight`, and
  `x` / `y` in a rule for one `#id`. Unknown properties and bad values are reported as warnings.
- Markdown exports keep the style in a `flowstyle` code block, so they re-render the same.
- The same files open in the [web app](https://flowscript-fe2b2.web.app), where you can drag
  nodes, colour them from the toolbar and save both files back.

Full reference: `npx freeflowchart --syntax`.

## Pages

A top-level `pagebreak <name>` line starts a new, independent page (like spreadsheet
sheets), e.g. Plan A / Plan B / Plan C, or a long flow split into readable parts:

- PNG: one image per page, saved as `chart-1.png`, `chart-2.png`, … (the MCP tool returns
  each page as its own image)
- PDF: one file, one page per chart page, each sized to its chart
- Markdown: one section per page with its image and steps
- `--page <n>` (CLI) renders only page n

## Markdown export

`-o chart.md` (CLI) or `markdown_path` (MCP) writes a Markdown document next to
the PNG, ready to drop into a repo or docs folder:

````markdown
# Checkout flow

![Checkout flow](checkout.png)

## Steps

1. start
2. **Decision:** member?
   - **Yes:**
     1. apply discount
   - **No:**
     1. regular price
3. End: done

## FlowScript source

```flowscript
start
if member?
...
```
````

The step list is generated from the script's structure, so it always matches the
chart. The FlowScript block keeps the chart editable: you or an agent can change it
and re-render with `npx freeflowchart chart.md -o chart.png`.

## Layout output

Every render also produces a layout. The MCP tool returns it alongside the
image, and the CLI writes it with `--layout`:

```json
{
  "width": 880, "height": 940, "units": "css-px",
  "nodes": [
    { "id": "0", "type": "decision", "label": "member?", "x": 100, "y": 35, "width": 220, "height": 131, "line": 1 },
    { "id": "3", "type": "process", "label": "apply discount", "x": 100, "y": 350, "width": 220, "height": 140, "line": 3 },
    { "id": "__f7", "type": "file", "label": "orders.csv", "x": 420, "y": 590, "width": 220, "height": 140, "line": 7, "attachedTo": "7" }
  ],
  "edges": [ { "from": "0", "to": "3", "fromSide": "bottom", "toSide": "top" } ],
  "issues": [
    { "type": "edge_crosses_node", "edge": { "from": "0", "to": "6" }, "node": "3", "lines": [1, 6, 3] }
  ]
}
```

- Coordinates are CSS px from the image's top-left. Multiply by `scale` to get image pixels.
- `type` is one of `process`, `decision`, `end`, `database` or `file`.
- `line` is the 1-based script line that produced the node, so an agent knows which line to edit.
- `ref` (`"#charge"`) and `classes` (`["error"]`) appear when the line names the node.
- `issues` lists detected problems: `overlap` (two node boxes intersect) and
  `edge_crosses_node` (a connection line passes through a node it doesn't connect).

## Library

```js
import { render, createRenderer } from 'freeflowchart';

const { buffer, width, height } = await render(script, { format: 'png', scale: 2 });

// Many renders: reuse one Chrome
const r = createRenderer();
await r.render(a); await r.render(b);
await r.close();
```

## Development (from source)

### Updating the renderer

`renderer/` is a copy of `flowscript.js`, `chart.js`, `connect.js`, `flowstyle.js`
and `style.css` from the freeflowchart web app. `renderer/SOURCE_COMMIT` records which commit it came from.
After changing the web app, run:

```sh
npm run sync-renderer            # expects ../freeflowchart; or pass a path
npm test
```

`lib/tokenize.js` is a port of `tokenize()` and `splitSelectors()` in the web app's
`flowscript.js`. The tests check that it matches the original whenever
`../freeflowchart` is present.

### Tests

```sh
npm test
```
