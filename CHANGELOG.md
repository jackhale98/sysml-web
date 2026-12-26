# Changelog

What changed in each release of Tessera. Versions are `MAJOR.MINOR.PATCH`
(`package.json`); while the major version is 0, a minor version adds or
changes features and a patch only fixes. Each release is a git tag `vX.Y.Z`
made by the Release workflow ([CONTRIBUTING.md](CONTRIBUTING.md#releases)),
from 0.2.0 on. Settings → About shows the version, the commit and the build
date of the copy you are running.

## Unreleased

- **Get latest** and **Save to folder** merge element by element: what you and
  someone else changed in one file combines, and you are asked only about an
  element you both changed, with the two versions side by side. Before, you
  chose between whole files when the changes were close together.

### Fixes

- Changing the declaration of an element with a `//* … */` note of several
  lines in it no longer changes the note instead.

## 0.2.0

- Fairtide is now **Tessera**: a new name, logo, loader and app icons.

### Building models

- **Add anything from anywhere**, on a computer or a phone: the explorer's
  **New**, an element's menu, its details, the search box, a requirements
  table or a diagram with nothing selected. A new element opens, selected.
- A new requirement asks for its title and statement; the next free ID is
  filled in, and **Add another** keeps going.
- Pick a type from the project or the standard library, and its import is
  written with it, in the package that needs it.
- **Add** also takes what the project already has: find a definition, a part or
  a requirement by name, then add a part of that type, refer to it, perform,
  exhibit or satisfy it, or show it on the diagram. **Use in** starts from the
  part instead, and asks which assembly it goes into. The form says whether one
  part gets it or every part of that type.
- **Sequence diagrams can be edited**: add who takes part, drag from one
  lifeline to another to draw a message, and change, reorder or delete it, on a
  computer or a phone. Before, they could only be read.
- **Action flows draw every kind of step**: `if` with its branches, loops, and
  steps that send, wait or set a value, each showing what it does. Add them
  and change them on the diagram. Steps inside an `else` or a loop are now in
  the explorer and in search too.
- **The model as a document**: **Read as a document** on the home page shows the
  whole model as text, package by package, on a phone too. **Edit** changes the
  text, requirement attributes and values where they are read, in the SysML.
  A report also shows a general view with any `filter` on kinds of element.
- **Diagrams in documents**: the whole-model document shows each saved diagram
  beside what it is of, as you arranged it. Any diagram can be a chapter:
  choose it at the end of a saved document while editing, or write a view with
  `render asDocument;` and the chapters as views inside it. Wide ones print on
  a page on its side.
- **Fault trees in documents**: beside their top event, or as a chapter, with
  the probability worked out. A fault tree also has **Export**, as SVG or PNG.
- **Dependency matrices in documents**: DSMs and N² charts appear beside what
  they compare, or as a chapter, and as tables in the Markdown.
- **Swimlanes**: an action flow can show a lane for each part, from the model's
  `allocate` and `perform`. Drag a step to another lane, or use **Who does it**
  in its menu, to give it to another part.
- **Move to** another package, part or file, and **Move up** or **down**;
  references follow.

### Organising and reviewing

- A requirement typed by one of SysML's own kinds (`FunctionalRequirementCheck`
  and the like) shows that kind in the overview and the specification too, as
  in tables. The demo and the requirements starter use SysML's own list of
  verification methods.
- **Sort and group any table** by its columns: requirements by package, kind,
  status or priority, a parts list by type. Groups fold, a table keeps its
  sort and filters while you look elsewhere, and a filtered or sorted table
  can be saved as a view.
- Requirement tables say which **package** and **subject** each requirement
  belongs to, and read the kinds SysML's own library defines
  (`FunctionalRequirementCheck`, `PerformanceRequirementCheck`, …).
- **Views in plain SysML open as they say**: `render asElementTable;` is a
  table with no annotation of ours, a `render` on the view definition counts,
  and `filter` and `expose X::**[…]` conditions are read as the standard
  writes them. A table narrowed to packages is saved as a plain `expose`.
- The overview starts with how far the requirements are met and tested, the
  gaps and the problems.
- The explorer keeps the model in sight below the views, which fold away.
- On a tablet the details panel sits under the view; on a phone requirements
  are short cards that open.
- The projects page lists your projects first, with search, sorting, rename
  and duplicate. Forms, settings and messages say less.
- The landing page shows the app at work in the demo: text beside its diagram,
  requirements, a simulation, a fault tree and documents on a phone, each with
  a link that opens it. `#view=name` after a project's address opens a view.

### Standard

- Diagrams draw lines, ports and compartments as the SysML v2 notation has
  them.
- Problems now report what other SysML tools reject and the engine accepts: a
  connection that connects nothing, `render` of something that is no
  rendering, `not @X` without parentheses.
- Valid text no longer gets an error for `X meta T`, `X @@ T` or a connection
  typed by a library association, and a misspelt name is reported once.
- `include` is a step of a use case's flow, and an arrow on the use case
  diagram, however it is written; `verify requirement : R;` counts for R.
- `part drone { satisfy R; }` counts as the drone satisfying R and is checked
  against its values, as `satisfy R by drone;` always was; `not satisfy` no
  longer counts as satisfied.

### Modelling

- **Variants and configurations**: product lines with `variation` points and
  their `variant`s in standard SysML; choose a configuration to see that
  product's bill of materials, budgets, checks and diagrams; a variability
  matrix; Problems flag a point left open, chosen twice, or chosen from
  outside its variants.
- **Use case diagrams**: use cases as ellipses inside their subject's
  boundary, actors outside, `include` arrows; add, connect and delete on the
  canvas (`UseCaseView`, a general view in `ModelViews`).
- **Action flows run** step by step, like state machines: successions,
  decisions with guards, fork, join, merge, loops, `perform`, `accept` and
  `send`, item flows; shown on the action flow diagram.
- **State machines run together**: a part whose parts have state machines
  runs them side by side on one clock, with signals sent through ports and
  along the connections between them; conditions that read the clock; values
  for a signal sent from its event button.

### Analysis

- **Uncertainty**: a value can carry a tolerance or a distribution (normal,
  uniform, triangular), written with the `Uncertainty` library; budgets show a
  likely range and how often the limit is kept, checks say how often they are
  met (Monte Carlo, with first-order and worst-case results alongside).
- **Fault tree analysis**: a `FaultTreeAnalysis` library in plain SysML (top,
  intermediate and basic events, AND, OR, k-out-of-n and inhibit gates), the
  fault tree diagram, minimal cut sets, the exact top event probability and
  importance measures; a top event above its tolerable probability is a
  problem.
- **Reliability budget**: failure rates (FIT) rolled up over the parts to the
  system's failure rate and MTBF, against a reliability requirement.
- **Baselines**: mark a version as a named baseline (PDR, CDR…), kept as a git
  tag on GitHub or a copy in this browser; compare the model with it in one
  click; reports say which baseline they are, or that the model changed since.

### Exchange

- **ReqIF import and export** (`.reqif`, `.reqifz`) for DOORS, Polarion, Jama
  and other requirements tools: attributes, types and relations matched, a
  preview before anything changes, and re-imports that update requirements in
  place rather than adding them again.

### Fixes

- Closing a menu, a question or a rename on a sequence diagram puts the keyboard
  back where it was.
- Screen readers hear one page banner, also with a dialog open.
- On a phone, going to a place in a document no longer hides the bar above it
  and leaves an empty strip below.
- Names in a document's tables are no longer split in the middle of a word.
- A chapter of a document shows only what its own `expose` names, when it has
  one, and is called what its view is.
- Adding states or steps quickly: the machine starts where you said, not at the
  one added next.
- A fault tree's boxes show the whole two lines of what an event is, and on a
  phone it opens at its top event, clear of the result.
- On a phone, a diagram too large to read whole opens at its first box, not at an
  empty corner.
- Editing a document: a value opened while the text before it is being saved
  stays open.
- A transition from a state to itself is drawn as a loop with its label beside
  it, on the canvas and in exports, and keeps it when the state is moved.
- A project with two saved views of the same name opens again (it stayed blank),
  and each view opens as itself. The chapters of a report definition are no
  longer listed as views when the view library is not under `libraries/`.
- Text typed right after opening a file is checked in a second or two. Every
  key used to ask for a new diagram and new details first, and the check
  waited behind them.
- A new project opens at once instead of after several seconds.
- A diagram keeps its zoom when an edit opens the details beside it, and the
  search opens when asked for right after another window closes.
- Search puts a name typed in full first, commands included.
- Removing a satisfy, verify, allocation, connection, part or specialization
  removes exactly that one, also when other elements have the same name.
- An edit made right after typing waits for the model to be read, or asks you
  to try again, instead of writing in the wrong place.
- **Undo** takes back only the edit it names, never what was typed meanwhile;
  an edit that fails half way leaves nothing behind.
- A step that crashes the engine fails alone, and when one part of the model
  can't be read the rest still shows, with what couldn't run in Problems.
- Saving in the browser recovers when its storage connection is lost, a save
  to GitHub can't be started twice, and leaving the page waits for a save.
- A diagram layout file that is damaged or from a newer version is not
  overwritten.
- Problem marks stay on their text while you type.
- Requirements that share a name keep their own priority, kind and status, and
  the overview, reports and tables agree on what is covered through derived
  requirements.
- Checks read names in quotes, and say what they assume about °C and °F.
- Diagrams open below their toolbar, not under it.
- The simulator's panel no longer scrolls away from the variables, and Step
  says what it is waiting for.
- Lines on an interconnection view run to the ports they connect, not to the
  middle of a box's side.
- On a phone a large diagram opens at a readable size, and the state machine
  emulator keeps most of the screen for the machine while it runs.
- An edit no longer redraws a view's diagram afresh, losing its zoom and pan;
  a diagram is placed before it is shown rather than sliding into place.
- A report links the view definition its chapters come from, and each chapter
  the view it is drawn from.
- Every save asks the browser to keep the site's storage for good.
- The diagram toolbar wraps rather than growing wider than its canvas.

## 0.1.0

The first version: everything built from 2026-10-21 to 2026-10-26, summarised
from the git history. It was never tagged.

### Modelling

- SysML v2 text editor with completion, hover explanations, go to definition,
  references, rename, formatting and code actions; a plain-language
  explanation of every element.
- Diagrams drawn from the text and editable on the canvas: general,
  interconnection, state, action flow and sequence views; add connected
  elements, hide and show, "view as" another kind, split view with the text;
  export as SVG, PNG or to the clipboard.
- Guided forms that write the SysML: new view, roll-up, limit, trade study,
  FMEA, hazard, dependency matrix, state machines and action flows.
- Explorer, inspector (values editable in place, related elements both ways,
  satisfy and verify pickers), command palette, undo that takes back only its
  own edit.
- Starting points (blank, requirements first, a small system) and the
  delivery-drone demo with its tour. The demo separates requirements on the
  drone from requirements on a component, and has views for the safety
  requirements and for the requirements by component.

### Analysis

- Requirements tables, trace and verification matrices, gaps; requirement IDs
  kept through renames, moves and merges; shared IDs warned about.
- Constraint checks with units, budgets that add up values over parts, trade
  studies that rank alternatives with their units.
- State machine simulator with a simulated clock and `do` actions.
- Risk analysis: design, process and use FMEAs, hazards and a hazard log, a
  risk matrix coloured by the project's risk policy, RPN bands, controls and
  mitigations.
- Dependency matrices (DSM and N² charts) with suggested modules and change
  impact.
- Reports: a requirements specification and an interface control document.

### Files and exchange

- Projects kept in the browser with autosave, working offline once visited
  (installable as an app).
- GitHub: sign in or use a token, several accounts, open and save
  repositories, propose changes as pull requests, review what changed in
  plain language, merges that never overwrite.
- Open a folder and save back to it without overwriting files changed on disk.
- `.kpar` archives, SysML v2 JSON, Systems Modeling API servers (with merge on
  save), Excel and CSV import and export.

### Engine and quality

- The Open-MBEE sysml-toolkit (pinned in `toolkit.json`) in a Web Worker;
  restarted once if it crashes; large models measured to 100k lines
  (`docs/performance.md`).
- The robustness and MBSE assessment (`docs/assessment/`), with its fixes.
- Deploys only commits that passed CI; a shipped-dependency audit in CI;
  a Content-Security-Policy; a time limit on engine calls and a warning when
  the engine's memory nears its ceiling; versioned storage formats; the
  commit and build date in Settings → About.
