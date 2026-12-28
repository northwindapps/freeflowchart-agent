# FlowScript language reference

FlowScript is a line-based text format that renders to a left-to-right flowchart.

## Rules

- **One statement per line.** Indentation and blank lines are ignored; indent only for readability.
- A line is either a **keyword line** or a **process line** (any other text becomes a box).
- Keywords are lowercase and must be the **first word** on the line.
- **Gotcha:** a process label must not start with a keyword word. `none of the above` is read as
  the `none` keyword followed by a box labelled `of the above`. Reword it (`No match`) or
  capitalize it (`None of the above`), since keywords are case-sensitive.
- Every `if`/`if2` needs a `then … endthen` block and a closing `endif`.
  `if` may also have one `else … endelse` block between `endthen` and `endif`.
- Every `while` needs a closing `endwhile`.

## Keywords

| Line | Renders |
|---|---|
| `<text>` | Process box labelled `<text>` |
| `<text> (<url>)` | Process box with `<url>` shown in its footer |
| `<text> <- file(<name>)` | Process box with a document node `<name>` above it, connected down to it |
| `if <question>` | Decision diamond. Use with `then`/`endthen`, optional `else`/`endelse`, then `endif` |
| `if2 <question>` | Decision diamond with no `else`; the "no" path continues to the next node after `endif` |
| `then` / `endthen` | Start / end the "yes" branch (drawn downward) |
| `else` / `endelse` | Start / end the "no" branch |
| `endif` | Close the if block; the flow continues to the right |
| `while <question>` / `endwhile` | Loop: a decision diamond; the lines in between are the "yes" path and lead back to it. "no" continues to the next node after `endwhile` |
| `endflow` | Terminator circle |
| `endflow <text>` | Terminator circle with `<text>` beneath it |
| `db <name>` | Database cylinder |
| `db <name> <- file(<source>)` | Database cylinder with a document node `<source>` above it |
| `file <name>` | Standalone document node |
| `none` | Spacer: no node. Use it to leave a branch empty |
| `endprocess` | No-op marker (accepted for compatibility) |
| `pagebreak <name>` | Start a new, independent page (sheet). Name optional (default "Page N") |

## Loops

- Put the loop's steps between `while` and `endwhile`; the line back to the check is drawn
  automatically (don't add it in the style). Loops can be nested and can contain `if` blocks.
- `endflow` inside a loop ends the whole flow there.
- **When a loop ends with an `if/else`, the last box of the `else` branch is a dead end:** only the
  `then` side goes back to the check (the `else` side does only if there is no other way back).
  To send both sides back, add a step after `endif`.
- There is no `break`: to leave a loop early for a later step, add a connection in the style.

## Multiple flows in one chart

When every branch of an `if/else` ends in `endflow`, the next top-level line starts a new
flow below the previous one. A plain text line before it works as that flow's title box.

## Pages

A top-level `pagebreak <name>` line starts a new, independent page, like a sheet in a
spreadsheet: use it for alternatives (Plan A / Plan B) or to split a long flow so each
image stays readable. Each page renders as its own image (PDF: one page each). A
`pagebreak` inside an `if` or `while` block is ignored. Pages are not connected automatically; to
show a flow continues, end it with e.g. `endflow continues on Payment`.

## Naming nodes: `#id` and `.class`

A node line may end with selectors, like HTML/CSS:

```
charge card #charge
retry .error
endflow payment failed #failed .error
if card valid? #check
```

- `#name` gives the node an **ID** (one per node, unique in the whole script). `.name` adds a
  **class** (any number). Names: a letter, then letters, digits, `-` or `_`.
- Selectors must be the **last words** of the line, each after a space. They are removed from
  the label: `charge card #charge` draws a box labelled `charge card`.
- Words that don't fit the pattern stay in the label: `fix issue #5` (digit), `release v1.2`
  (no space before the dot), `see #notes here` (not at the end).
- Selectors work on process, `db`, `file`, `if`/`if2`, `while` and `endflow` lines (`endflow #done` is an
  unlabelled end with ID `done`). A file attached with `<- file(...)` gets the ID `<id>-file`.
- By themselves they change nothing. They name nodes for a style (below) and appear in the
  layout as `ref` (`"#charge"`) and `classes`.

## Style (`.flowstyle`)

A style is a small subset of CSS, kept next to the script as `name.flowstyle` (pass it as
`style` to the MCP tool, `--style` to the CLI, or the CLI picks up `name.flowstyle` next to
`name.flowscript` by itself). It never changes the flow; it decorates and positions it.

```css
/* positions, in CSS px from the chart origin */
#check  { x: 400; y: 40 }

/* colours */
.error  { fill: #fdecea; border: #d33333; text: #c00000 }
diamond { fill: lightyellow }
#charge { border-width: 3; font-weight: bold }

/* extra connection (side: top, right, bottom, left) */
#charge:right -> #failed:left
```

- **Selectors:** `#id`, `.class`, or a node type: `process`, `db`, `file`, `diamond`, `endflow`.
  Comma lists work (`.a, .b { ... }`). Priority as in CSS: `#id` > `.class` > type; among equals
  the later rule wins. Combined selectors (`.a.b`, `diamond .x`) are not supported.
- **Properties:** `fill`, `border`, `text` (colours: `#rgb`, `#rrggbb` or a CSS colour name),
  `border-width` (0–10), `border-style` (`solid`, `dashed`, `dotted`), `font-weight`
  (`normal`, `bold`). On a diamond only `fill`, `text` and `font-weight` apply. Anything else is
  ignored and reported as a renderer warning.
- **Positions:** `x` / `y` move a node; they only work in a rule for exactly one `#id`. Use the
  layout's node boxes to pick coordinates. Usually leave positions out: the automatic layout is
  the right default, and the web app writes positions when a person drags nodes.
- **Connections:** `#a:side -> #b:side` adds a line between two nodes with IDs, e.g. a loop back.
  Automatic connections are always drawn; don't repeat them here.
- `/* comments */` are allowed. One statement per line keeps diffs clean.

The same pair of files opens in the web app (https://flowscript-fe2b2.web.app), where people
can drag nodes, colour them from the toolbar and save both files back.

## Examples

Linear:
```
start
db Product Catalog <- file(products.xlsx)
select item
checkout
endflow done
```

If / else:
```
if member?
  then
    apply discount
    endflow discount applied
  endthen
else
    regular price
    endflow no discount
  endelse
endif
```

Chained `if2` (no else):
```
if2 member?
  then
    apply discount
  endthen
endif
if2 coupon?
  then
    apply coupon
  endthen
endif
process payment
endflow
```

Loop:
```
open order list
while orders left?
  take next order
  if in stock?
    then
      ship order
    endthen
  else
      notify customer
    endelse
  endif
endwhile
send daily report
endflow done
```

Two flows in one chart:
```
Order Flow
if member?
  then
    apply discount
    endflow discount applied
  endthen
else
    regular price
    endflow no discount
  endelse
endif
Payment Flow
charge card
endflow payment done
```

Pages:
```
pagebreak Plan A
build in-house
endflow
pagebreak Plan B
buy SaaS
configure
endflow live
```

Named and styled (script, then style):
```
start
if card valid? #check
  then
    charge card #charge
    endflow paid
  endthen
else
    retry .error
    endflow payment failed .error
  endelse
endif
```
```css
diamond { fill: #fff2cc }
.error  { fill: #fdecea; text: #c00000 }
#charge { font-weight: bold }
```
