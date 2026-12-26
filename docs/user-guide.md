# Tessera user guide

<!-- Made from src/lib/help/content.ts, the help in the app: change it there, then run
     UPDATE_USER_GUIDE=1 npx vitest run src/lib/help -->

Tessera is a workbench for SysML v2 models, in the browser, on a phone or a computer. This is
the help that comes with it: open it in the app with **Help** in the project menu, by pressing
<kbd>?</kbd>, or by typing `?` in search.

## Contents

- [Getting started](#getting-started)
- [Ideas in plain words](#ideas-in-plain-words)
- [How do I…](#how-do-i)
- [Keyboard shortcuts](#keyboard-shortcuts)
- [Where’s my data?](#wheres-my-data)

## Getting started

What a project is, what is in it, and the three ways of looking at it.

### A project

A project is one system model: the text files that describe it, the views saved with it and a short tour. Make one from **Your projects**: give it a name and choose where to start. **Open from GitHub**, **Open folder** and **Import file** open models you already have.

- **Blank**: one requirement, one part and three views.
- **Requirements first**: for importing a spreadsheet. The usual columns, a trace and a report.
- **Small system**: a flashlight with parts, a wire between them, a mass budget and its on/off states. Good for learning.

A new project opens on its **Overview**, with **Next steps** that tick themselves as you do them, and **Start the tour** for a walk through what is there.

In the app: **New project**.

### Its files

A project is a folder of plain text files, the same as any SysML v2 tool reads:

- `.sysml` files (in `model/`, or in folders such as `requirements/` and `design/`): the model itself: requirements, parts, how they connect, what they do.
- `views/Views.sysml`: the saved views: tables, diagrams, budgets and reports.
- `libraries/`: the definitions the tables and reports use. You rarely need to open these.
- `layout/diagrams.json`: where you put the boxes on each diagram, and what each one hides.
- `TOUR.md`: the project’s tour, in Markdown. Write your own for the next reader.

Open **Files** in the explorer to see them all, or find any file, element or view with search (Ctrl K, or ⌘K on a Mac).

**New file** (in **Files**, or from search) starts another `.sysml` file. Each file’s **⋯** button (**More actions**) can **Rename…** it, **Move to folder…** or **Delete…** it; before a delete, it says what else uses the file. Undo takes any of them back.

### Text, diagrams and tables

The **text** is the model. Every **diagram** and **table** is drawn from it, so they never disagree: add a part in a diagram and the line appears in the text; change a cell in a table and the text changes too.

Open a model file to see its text and its diagram side by side (**Split**), or choose **Text** or **Diagram** at the top right. On a phone, a file opens as its diagram; **Text** is one tap away, for reading: **Edit text** (bottom right) turns typing on, and **Done** puts the keyboard away.

You don’t have to write SysML. **Add** in a diagram, the forms in the details panel and **New view** write it for you and show the text they write.

### Change what a diagram shows

Right-click a box (long-press on a phone) to see its actions. Two of them look alike but do very different things:

- **Remove from diagram** takes the box off this diagram only. The element stays in the model, in the text and in every other diagram and table. Undo puts it back.
- **Delete from model** takes the element out of the text, so it leaves every diagram and table. Before you confirm, it says what else uses it: those places show as problems until you change them.

In a saved view, removing an element its `expose` line names removes that line (the view’s own record of what it shows). Anything else is hidden on that diagram, and the layout remembers it beside the positions.

Hidden elements are listed at the foot of the diagram (“2 hidden · Show all”): open the list to show one again, or show them all. Other diagrams are not affected.

**Duplicate** (Ctrl D, ⌘ D on a Mac, or in a box’s actions, an element’s menu in the explorer, the details panel and search) copies the element right after it in the text, with everything inside it, under a free name (`battery2`), and selects the copy.

**Add connected elements** (in a box’s actions, on structure diagrams) puts on the diagram what the element refers to (**Outgoing**: its type, what it specializes, satisfies or is connected to), what refers to it (**Incoming**), or both, in one step. A saved view gets an `expose` line for each; its filter may still leave some out, and it says so.

On an **interconnection** diagram, which draws one element’s parts and how they are wired, **Add connected elements** shows again the parts beside it that a connection, flow or binding joins it to, if you removed them from the diagram. State, action and sequence diagrams draw one machine, process or interaction, so it isn’t offered there.

**View as** (in a saved view’s toolbar) shows the same view as another kind of diagram that fits what it shows: a part’s general view as its interconnection view, an action’s as its action flow, and back. Only the view’s type changes (`view v : GeneralView` becomes `view v : InterconnectionView`); its positions and hidden elements come along.

### The overview and the details panel

The **Overview** shows how many requirements are met and tested, any problems, and what the model has.

Select anything (in a diagram, a table, the text or the explorer) and the **details panel** shows its values and links; its **?** says what that kind of element is. On a phone, the details slide up from the bottom.

In the explorer’s model tree, each element has a menu: its **⋯** button, a right-click, or a long press on a phone. It can **Add inside** the element, **Use in** another (put a part into an assembly), **Duplicate** or **Rename** it, **Move to** another package, part or file, **Move up** or **down** (Alt ↑, Alt ↓), **Show in text**, or **Delete from model** (after saying what else uses it). References follow a rename or a move.

**Add** has two tabs. **New** makes something new; **Existing** finds what the project already has, and adds a part of that type, refers to it, or shows it on the open diagram.

Its **Related elements** say what it refers to (its type, what it specializes, satisfies or is connected to), what refers to it, and where it is. Choose one to go to it: a quick answer to “what uses this?”.

Give a value with its unit, such as `2 [kg]`, here or in a table. If the package doesn’t know that unit yet, its import (`private import SI::*;`) is added with the value, and one **Undo** takes both back.

**Problems** (bottom of the screen, or in **More** on a phone) lists anything the model gets wrong, such as a name that refers to nothing. Click one to go to it.

In the app: **Show problems**.

## Ideas in plain words

SysML’s own words for things engineers already know.

### Definition and usage

Almost everything comes in two forms. A **definition** (written with `def`) describes a kind of thing once, like a datasheet or a catalogue entry. A **usage** is SysML’s word for one of them used in a place, in a role: the battery in this flashlight.

So `part def Battery` says what every battery of that kind is like, and `part battery : Battery` puts one in the design. The `:` reads “is a”.

> **Part definition**: A part definition describes a kind of component once, with its properties, ports and inner parts, so it can be reused.
>
> _Like a part number in a catalog: it says what every 'Battery 6S-5000' is like, not which one sits in which drone._

> **Part usage**: A part usage is a component in a specific place and role, such as the battery inside this drone.
>
> _Like a line in a bill of materials or a reference designator on a drawing ('B1: battery')._

```sysml
part def Drone {
    part battery : Battery;
    part rotors : Rotor[4];
}
part prototype : Drone;
```

### Part

A part is a piece of the system: hardware, software, a person or a facility. Parts contain parts, which makes the system’s breakdown, like a bill of materials.

> **Part usage**: A part usage is a component in a specific place and role, such as the battery inside this drone.
>
> _Like a line in a bill of materials or a reference designator on a drawing ('B1: battery')._

Give a part numbers with **attributes**: `attribute mass :> ISQ::mass = 48 [g];` says it has a mass, measured as a mass, of 48 grams.

> **Attribute usage**: An attribute is a property of something, like the mass of a battery or the voltage at a port.

In the app: **Add a part**.

### Port

A port is where something goes in or out of a part: power, data, fluid, force. A **port def** is the kind of connection point, like a connector standard; `~` in front of it (`~PowerPort`) is its mirror image, for the side that receives.

> **Port usage**: A port is a connection point on a part, where things like power, data or fluid go in or out.
>
> _Like a physical connector or pin on a board: the place where you plug something in._

> **Port definition**: A port definition describes a kind of connection point and what can pass through it, like a connector standard.
>
> _Like a connector specification (USB-C, M12): the pinout is defined once and reused on many devices._

### Interface

An interface joins two ports and says what crosses between them. An **interface def** is the agreement, written once; each interface uses it to join two particular ports.

> **Interface definition**: An interface definition describes an agreed port-to-port link and what crosses it, like an interface control document.
>
> _Like an ICD: both teams design to it, and it is reviewed and changed as one thing._

> **Interface usage**: An interface is a specific port-to-port link between two parts, following an agreed interface definition.

```sysml
part def Drone {
    part battery : Battery;
    part motor : Motor;
    interface power : PowerInterface
        connect battery.powerOut to motor.powerIn;
}
```

### Requirement

A requirement is a “shall” statement with an ID, like a row of a requirements spreadsheet. Its statement is its `doc` text. When it can be checked by a number, a `require constraint` states the check, with units, and the app checks it against the design. The ID (`<'REQ-12'>`) stays the same when the title changes or the requirement moves: Problems warns when two requirements share one, and the editor marks a requirement without one and suggests the next free ID.

> **Requirement usage**: A requirement is a specific 'shall' statement in your model, like 'the drone shall weigh at most 25 kg'.
>
> _Like a numbered line in a requirements specification, but linked to the design and the tests._

> **Requirement definition**: A requirement definition is a reusable template for a 'shall' statement, with a subject and a checkable condition.
>
> _Like a requirement template in a spec, with blanks for the limits that each use fills in._

```sysml
requirement <'REQ-12'> droneMass : MassRequirement {
    doc /* The drone shall weigh at most 25 kg. */
    attribute :>> massLimit = 25 [SI::kg];
}
satisfy droneMass by prototype;
```

In the app: **Add a requirement**.

### Satisfy and verify

**Satisfy** says which part of the design meets a requirement. **Verify** says which test checks it. Together they make the trace: a requirement with neither is a gap. Add them from the requirement’s details: **Add what satisfies it** and **Add a test that verifies it**.

> **Satisfy**: Claims that a design element meets a requirement; the element is bound to the requirement as its subject.

> **Verify**: Declares, inside a verification case's objective, which requirement the test checks; the case's verdict says whether it passed.

```sysml
satisfy 'Maximum mass' by flashlight;
```

In the app: **Link a part to a requirement**.

### View

A view is a saved table, diagram or report. It is part of the model, so it is shared and reviewed like the rest. `expose` says which part of the model it shows; the view’s kind says how.

- **Diagrams**: general, interconnection, state, action flow, sequence and use case diagrams.
- **Tables**: requirements, requirement gaps, bill of materials, interfaces, trace and verification matrices, budgets and design checks, and the tables of trade studies and risk.
- **Documents**: a specification of the requirements, and an interface control document.
- **Matrices**: dependency matrices and N² charts (see **See what depends on what**).

> **View usage**: A view is a specific diagram or report generated from the model, like the parts tree of the drone.

In the app: **New view**.

### Constraint

A constraint is a rule that is true or false, such as “the mass is at most 150 g”. A requirement uses one as its check (`require constraint`); the app works out the values and says whether each holds.

A definition can **assert** one for all its parts (`assert constraint { mass <= 60 [g] }`): it is checked for the definition’s own values, and again for each part or specialization that changes them, where the change is written. **Design checks** shows each check’s values and what they are worked out from; a check that breaks shows under **Problems**, as does one that can’t be decided (a warning for a division by zero, a note when a value or a `satisfy` is still missing).

> **Constraint usage**: A constraint is a rule applied in a specific place, like 'total mass at most 25 kg' for this drone.

> **Constraint definition**: A constraint definition is a reusable rule or equation, like Ohm's law, that is either true or false.

In the app: **Set a limit**.

### State machine

A state machine lists the modes something can be in (off, on, low battery) and what makes it switch between them. A **transition** leaves one state (`first`), on an event (`accept`), maybe only if a condition holds (`if`), for another (`then`).

> **State definition**: A state definition describes the modes something can be in, like off, idle and flying, and how it switches between them.
>
> _Like a mode diagram or a state machine in embedded software._

> **Transition**: A transition is a change from one state to another, triggered by an event and optionally guarded by a condition.

Run any state machine from **Simulations** in the explorer: send it events and watch it move. **Step** takes what happens without an event: a transition with no trigger, an `accept when …` whose condition is true, or a timer that is due; if nothing is ready, time passes to the next timer. **Wait** lets time pass by an amount, and everything due on the way happens in order.

Time is simulated: the clock starts at 0 and moves only when you Step or Wait. `accept after 5 [SI::min]` fires 5 minutes after its state was entered, counting again each time the state is entered; `accept at 2 [SI::h]` fires 2 hours after the start. The **Timeline** shows when each step happened.

Something that changes over time, like a battery running down, is a timed transition that changes a value: `accept after 5 [SI::min] do assign charge := charge - 0.1`. A state’s `do` action starts once the state is entered and stops when it is left.

Actions run step by step: `assign`, `if … { } else { }`, loops (`while`, `for`, `loop … until`), `perform` of another action, `then` and `first a then b` to order steps, and signals a machine sends itself (`send new Ping() to self`), which the next **Step** takes. A state’s action runs within one step, so an `accept` in it does not wait: the simulator says so. A transition to `terminate` ends the run.

Machines that talk to each other run together: a part with two or more parts that have a state machine is listed in **Simulations** as “machines together”. Each machine is drawn (side by side, or one at a time on a phone) on one clock. `send new ArmCommand() via commandLink` goes along the connection from that port to the part at the other end, which takes it on the next **Step**; the **Timeline** says which part sent what to whom, and when a signal reached nobody.

A condition can read the clock: `accept when localClock.currentTime >= 30 [SI::s]` fires at 30 s. To send an event with values of your own (a reading of 7 instead of its default), press the sliders button beside it.

Before a run, the simulator lists states that no transition can reach and transitions that can never fire. The **Timeline** says why each step happened (the event, the condition, the timer) and what its guard read; save it as CSV or JSON to keep the run with your evidence.

In the app: **Draw a state machine**.

### Action flow

An action flow is a process, step by step: `then` for the next step, `fork` and `join` for steps at the same time, `decide` and `merge` for a choice.

> **Action definition**: An action definition describes a kind of task or function, with what goes in and what comes out.
>
> _Like a block in a functional flow diagram or a function signature in code._

> **Action usage**: An action is a specific step in a behavior, like 'take off' within a delivery mission.

> **Succession**: A succession says one step must finish before the next one starts.

**Add** on its diagram also makes steps that say what they do: **Send** and **Accept** (wait for something to arrive, to become true, or for time to pass), **Assign** a value, **If** and **Loop**. Select an `if` or a loop and the next step can go inside it. **What it does…** in a step’s menu changes it.

Say which part does a step with **Who does it…** in its menu: it writes `allocate step to part;`. **Lanes** then draws a lane for each part, with its steps in it, and dragging a step to another lane gives it to that part.

Run an action flow from **Simulations** in the explorer, or with **Run** on its diagram. Each **Step** ends the steps that are running and starts the ones that follow: the diagram shows what runs, what is done and what waits. A `fork` starts its branches together and a `join` waits for all of them; a `decide` takes the branch whose condition holds, `else` when none does. When none holds, or several do, the run stops at the decision and says so, rather than choosing for you: set a value under **Values**, or choose the branch.

A step that waits for a signal (`accept TakeOffCommand`) waits until you send it with the button that appears; `accept after 5 [s]` waits for the time, which a Step lets pass. A `perform` runs the action it names, step by step, and the diagram follows it inside. Loops, `assign`, `if` and values passed along `flow`s run too; what the run cannot do is listed before it starts.

In the app: **Draw an action flow**.

### Use case

A use case is something the system does for the people or other systems around it, such as delivering a parcel. Its **subject** is the system (`subject drone : DeliveryDrone`), its **actors** are who take part (`actor operator : Operator`, each typed by a part def), and its **objective** says what success means. `include use case` makes one use case part of another, every time it happens.

> **Use case definition**: A use case definition describes a goal-driven interaction between the system and its users, like 'deliver a parcel'.

> **Actor**: An actor is someone or something outside the system that interacts with it, like an operator or a ground station.

A **use case diagram** draws them: each use case with its objective, inside a box named after its subject; the actors as stick figures outside the box, one per part def, with a line to each use case they take part in. An actor who starts most of its use cases stands on the left, the others on the right. An «include» arrow runs to an included use case, and a hollow triangle means one use case (or actor) specializes another.

On the diagram, **Add** writes a new use case beside the others, with the same subject, or an actor of one of the use cases (with a part def for it, if there is none of that name). **Connect** from an actor to a use case adds the actor to it; from one use case to another, it includes the other. Deleting a line takes that actor or include out of the text.

SysML v2 has no use case view of its own: a use case diagram is a general view that keeps the use cases, written `view myUseCases : UseCaseView { expose MyUseCases::*; }` with `UseCaseView` from the project’s `ModelViews` library. Other SysML v2 tools read it as the general view it specializes. `extend` is not part of SysML v2, so there is no «extend».

In the app: **New view**.

### Package

> **Package**: A package is a named folder that groups related model elements and keeps their names apart.
>
> _Like a folder in a PDM vault: it organizes the drawings, it is not part of the product._

## How do I…

Each with a button that starts it.

### Add a part

1. Open a diagram (such as **Structure**) and choose **Add**, or select a part and use **Add inside** in the details panel.
2. Choose **Part**, give it a name (`battery`) and, if you like, a type (`Battery`).
3. It appears in the diagram and as a line in the text.

On a phone, use the **+** button.

In the app: **Add a part**.

### Connect ports

1. Give the parts ports (**Add** › **Port**).
2. Open an **Interconnection diagram** of the part that holds them (**New view** makes one).
3. Select a port, choose **Connect** (or press C) and pick the port at the other end.

In text: `interface wire : Wire connect battery.powerOut to led.powerIn;`

In the app: **New interconnection diagram**.

### Write a requirement

1. Choose **Add** › **Requirement**, or **Add requirement** above a requirements table.
2. Give it a title and a “shall” statement. The next free ID is filled in.
3. To make it checkable, select it and choose **Set a limit**: “mass at most 150 g”.

In the app: **Add a requirement**.

### Link a requirement to the design

1. Select the requirement (in the requirements table, a diagram or the explorer).
2. In its details, under **Satisfied by**, choose **Add what satisfies it** and pick the part that meets it.
3. Under **Verified by**, choose **Add a test that verifies it**: pick a test, or type a name to make a new one.

Each pick writes a `satisfy` or `verify` line, and the requirement leaves the **Gaps** list once both are there. In a diagram, **Connect** from a part to a requirement does the same.

Coverage follows one rule everywhere (the home page, the tables and reports): a requirement counts as satisfied when something in the design satisfies it, or when every requirement derived from it is satisfied; verified and tests passed count the same way. So a stakeholder need is covered once all the requirements derived from it are. A requirement derived, through others, from itself is flagged under **Problems**.

In the app: **Link a requirement**.

### Record a test result

1. Select the verification case (the test), for example from **Verified by** in a requirement’s details.
2. Under **Result**, choose **Record a result**.
3. Choose the verdict (passed, failed, inconclusive or error), the date and who ran it, and say where the evidence is: a link to the test report, or where it is kept.
4. Check the commit: it is the version of the model on GitHub the test was run against, filled in when the project is saved there. Choose **Record**.

The result is written in the model, on the case, as SysML’s own `@VerificationResult` (the first one adds `libraries/VerificationResults.sysml` to the project), so it is reviewed, saved and shared like the rest, and other tools can read it. A new result replaces the case’s last one; the earlier ones stay in the history.

The requirements table’s **Result** column, the verification matrix, a requirement’s details, **Tests passed** on the Overview and the specification report show how each requirement’s tests went: passed, failed, inconclusive or not run yet. A result run against an earlier version of the model is **out of date** once the model has changed since (results recorded since don’t count as changes). In a project not connected to GitHub the commit can’t be compared, and the result says **commit unknown**.

In the app: **Open the requirements table**.

### Check a budget

1. Give the parts a value, such as `mass`.
2. Select the part they belong to, and next to its value choose **Add up**: it sums the value over its parts and can make a budget table.
3. Choose **Set a limit** next to the total to write a requirement that checks it. The budget shows the margin and turns red when it is over.

A **reliability budget** adds up how often the parts fail: give each kind of part a `failureRate`, in FIT (failures in a billion hours) or per hour. A system that fails when any part fails has the sum of the rates, and its **MTBF** (mean time between failures) is one over that. A `ReliabilityRequirement` that the system satisfies sets the least MTBF or the most failure rate; the budget shows the margin, and a system that fails too often is listed under **Problems**. The words come from `libraries/Reliability.sysml`.

In the app: **New budget**.

### Say how much a value varies

A value that varies from part to part, or is only known roughly, can say by how much. Write it inside the value, with units, using the `Uncertainty` library (**Add the uncertainty library** puts it in your project’s `libraries` folder):

```sysml
attribute :>> mass = 1100 [g] {
    attribute tolerance : Uncertainty::Tolerance { :>> plus = 60 [g]; :>> minus = 40 [g]; }
}
```

- **Tolerance**: the value +plus/−minus (leave out `minus` for ±plus). It is read as a bell curve whose band is ±3 standard deviations, unless you say `:>> reading = Uncertainty::ToleranceReading::uniform;` (any value in the band as likely as any other) or `triangular` (most likely at the value), or `:>> sigmas = 2.0;` for a band of ±2 standard deviations.
- **Normal**: a `standardDeviation`, and a `mean` if it is not the value.
- **Uniform**: a `min` and a `max`.
- **Triangular**: a `min`, a `max`, and a most likely `mode` if it is not the value.

Any unit of the same kind works: a tolerance in g on a mass in kg. The value itself stays what the budgets add up and what the checks are decided with.

Budgets then show each total’s **Likely range** (90 % of cases fall inside it) and, where a requirement sets a limit, the share of cases **Within limit**. Design checks say how often they are met, such as “Met in 98.8 % of cases”. The app works this out by trying 10,000 combinations of the values that vary (a Monte Carlo simulation), the same ones each time, so the numbers don’t change unless the model does. Each part varies on its own: four motors are four separate draws. 

In the app: **Add the uncertainty library**.

### Compare options

**New trade study** compares alternatives (parts, or kinds of part) on criteria you weight, such as mass, cost and power, and ranks them. The study is saved in the model, so it updates when a value changes.

Kinds of part are written as the **variants** of a variation, the same way a product writes its choices: once a study has picked one, a configuration of the product can choose it (see **Show one configuration of a product**).

In the app: **New trade study**.

### Show one configuration of a product

One design often makes several products: a standard drone and a long-range one, with another battery and radio. SysML writes the choices into the model. A **variation** lists the answers to one choice, each a **variant** (`variation part def RadioOption { variant part standardRadio; variant part longRangeRadio; }`); a part typed by it is a **variation point**, a choice left open. A **configuration** is a product with every choice made: it specializes the product line and picks one variant for each point (`part longRangeDrone :> droneFamily { part :>> radio = RadioOption::longRangeRadio; }`).

1. Open the bill of materials, a mass or power budget, the design checks, or a structure or connections diagram of the product.
2. Choose a configuration in **Configuration** above it. The values, totals and verdicts are that product’s, with its chosen variants; every table and diagram that can show it follows the same choice.
3. Choose **As written** to see the model as it is written again. While a configuration is shown nothing can be edited there: it is worked out from the model, not written in it.

The **variability matrix** lists each configuration down the side, its choices across the top and the variant it picks in each cell. **Problems** lists a configuration that leaves a choice open, picks something that is not one of its variants, or picks two.

In the app: **New variability matrix**.

### Analyse what can fail (FMEA)

An FMEA lists what can go wrong, what follows and why, and rates each line from 1 to 10 for **severity** (how bad the effect is), **likelihood** (how likely the cause is) and **detection** (how likely it is to go unnoticed). **New FMEA** asks which kind you want:

- **Design FMEA**: how the parts of a design can fail.
- **Process FMEA**: how the steps of a process (making, assembling, servicing) can go wrong.
- **Use FMEA**: the mistakes a user can make in each task, or foreseeable misuse.

It opens as a worksheet. **Add a line** to choose the part, step or task, say how it fails, what follows and why, and choose the three ratings, each with what it means. Lines can link to the hazard they can lead to. Edit any cell in place; the bin at the end of a row removes the line.

The **risk priority number** (severity × likelihood × detection) with its **band** (low, medium, high or critical), the **action priority** (high, medium or low, from the AIAG-VDA table) and the **acceptability** (acceptable, reduce as far as possible, or unacceptable) are calculated, never typed in. **Risk matrix** counts the lines by severity and likelihood, each cell coloured and patterned by its zone.

**Risk policy** (on the risk matrix, or from the search box) is your organisation’s rule: paint which cells are acceptable, to reduce or unacceptable, say where the RPN bands start, and choose whether worksheets lead with the action priority or the RPN. Both figures stay on every worksheet.

To review the high risks, use the quick reviews above a worksheet (**High priority**, **Severity ≥ 9**, **Unacceptable**, **RPN ≥ …**) or **Filter** any column: numbers by range, levels by value, text that contains words. Export takes the rows shown. **Sort** orders the rows by a column and groups them by another. **Save as a view** keeps the filters and the sort in the model, as a view anyone can open.

Each line can name the **risk controls** and **mitigations** that address it: choose them when adding a line, or select the line’s part and use **Link a risk control or mitigation** in its details, which also shows whether each control is implemented and verified. The controls already in place stay as words in the line.

A rating outside 1 to 10 or not a whole number, a severity that is not the worst harm of the line’s hazard, an unacceptable risk, or a high-priority or unacceptable line without a verified control is flagged in its cell and under **Problems**. The rules come from the risk library in `libraries/RiskAnalysis.sysml`, which the first FMEA adds to the project.

In the app: **New FMEA**.

### Log hazards and their controls

**New hazard** records a source of harm, when people are exposed to it (optional), the harms it can cause with how severe each is, and the **risk controls** that lower the risk. Each control is a requirement, so what implements it and the test that proves it are linked as for any requirement.

1. Name the hazard and describe it.
2. Add the harms it can cause, and choose how severe each is.
3. Add the risk controls, each a “shall” statement.
4. In the **hazard log** that opens, choose a control, then **Add what satisfies it** and **Add a test that verifies it** in its details.

The hazard log lists each hazard with its harms, the worst severity and its controls, with gaps left empty. The words come from `libraries/HazardAnalysis.sysml`.

A **fault tree** shows how a hazard can come about: its top event is broken down through **AND**, **OR** and **k of n** gates into basic events, each a part failing in a given way, with a probability or a failure rate. **Minimal cut sets** lists the smallest combinations of basic events that cause the top event, most likely first; **Basic event importance** shows which matter most. The top event’s probability is worked out exactly from the tree, and one above what its hazard’s harms allow is listed under **Problems**. Write the tree in the text with the words from `libraries/FaultTreeAnalysis.sysml`; the demo’s **Drone falls tree** shows one. **Export** saves the drawing as a picture, and a document shows it beside its top event.

In the app: **New hazard**.

### See what depends on what (DSM)

A **dependency matrix** (DSM) lists the same parts down the side and across the top. The cell in a part’s row and another’s column shows how the first leads to the second: a connection, an item passed along a flow, a binding. Read across a row for what a part affects, down a column for what it depends on. An **N² chart** is the same grid with the interfaces and items named in the cells. 

1. **New DSM** (in **Make something new**, **New view** or the search box): choose a part DSM, an N² chart, a functional DSM (the steps of a process) or a requirement DSM (which requirements are derived from which).
2. Choose whose parts to compare, such as the drone, and whether to include the parts inside them too.
3. Choose what counts as a link and the order, then a name.

On the matrix, **Counts** switches kinds of link on and off: connections, flows, bindings, allocations, uses and satisfies for parts. **Suggested modules** reorders the parts so the ones linked to each other sit together and outlines the groups with more links inside than between them; it is a suggestion from the links alone. Both are saved in the view, and Undo takes them back.

Point at or select a cell for its links, with **Show in SysML**. Select an empty cell between two parts to **Connect them**. The lightning button beside a part shows what a change to it may affect, directly and through others, with how many. A part with no links of the kinds counted (to the others or to anything outside the matrix), and a connection with no interface definition, are flagged for review.

On a phone each part is a card that opens to what it is connected with, leads to and comes from, with **What a change affects** and **Add a connection**; **Grid** shows the matrix, scrolling sideways.

In the app: **New DSM**.

### Check modelling conventions

A project’s own rules, such as “every requirement names its owner”, are saved views: a table whose rows are what breaks the rule, marked `@Convention`. Every row it lists shows under **Problems**, at the element it is about, with the rule’s words.

```sysml
view requirementsWithoutOwner : RequirementsTable {
    @TableRendering { where = "owner == \"\""; }
    @Convention { rule = "Every requirement names its owner."; }
}
```

Make the table first (**Filter** a table and **Save as a view** writes the `where`), then add the `@Convention` line in its text. `severity = ConventionSeverity::error` (or `note`) changes how much it matters; a warning otherwise. The marker comes from the `Reporting` library.

In the app: **Show problems**.

### Draw a state machine

1. Choose **Add** › **State definition** in a package and give it a name.
2. Open its state diagram (right-click it, or **New view** › **State diagram**).
3. Add states with **Add**, and draw transitions with **Transition** (or press C).
4. Run it from **Simulations** in the explorer.

In the app: **New state diagram**.

### Draw a sequence diagram

1. Choose **Add** › **Interaction** in a package and give it a name.
2. Open its sequence diagram (**New view** › **Sequence diagram**, or right-click it on a diagram).
3. **Lifeline** adds who or what takes part: a new part, or one of a type the project has.
4. Drag from one lifeline to another, at the height where it happens, and say what the message is called and what it carries. **Message** does the same with a form.

Select a message to edit, move or delete it with the toolbar, or right-click it (press and hold on a phone). With the keyboard: F2 edits, Alt+↑ and Alt+↓ move it earlier or later, Delete deletes it.

It is all SysML: `then message arm of ArmCommand from groundStation to drone;`. When events or `first … then …` lines in the text set the order, change it there.

In the app: **New sequence diagram**.

### Read and edit the model as a document

**Read as a document** on the home page opens the whole model as text: a section for each package, then each element with its documentation and what it is made of.

**Edit** lets you change it there: the pencil beside a text, or a value such as a priority. **Add to …** at the end of a section adds an element to that package. Every change is written into the SysML, and **Undo** takes it back.

The diagrams, fault trees and dependency matrices you save appear beside the element they show, diagrams as you arranged them. Choose a name under one to open it.

**Save to model** keeps the document as a view, `view systemDescription : SystemDescription`. Its `expose` lines choose the packages and their order.

In the app: **Read as a document**.

### Make a report

**New view** › **Specification** makes a document of the requirements with their trace, test results and gaps; **Interface control document** does the same for interfaces. **Print / PDF** prints it or saves it as a PDF; it also downloads as one HTML file or as Markdown. Tables export to Excel or CSV from their **Export** menu, and diagrams to SVG or PNG (or copy to the clipboard) from theirs.

To put a diagram or a matrix in a document you have saved, open it, choose **Edit**, and pick it at the end. For a document of your own, write a view with `render asDocument;` in it: each view inside is a chapter, in order. The demo’s `deliveryOperations` is one.

A report names the version of the model it was made from: the commit on GitHub (with “changes not committed” when the model has changed since), or **Not committed** for a project that isn’t on GitHub. To make a report for review or audit, save to GitHub first.

In the app: **New report**.

### Import from Excel

1. Choose **Import requirements…** in the project menu (or **Import** above the requirements table).
2. Pick an Excel or CSV file, or paste cells copied from a spreadsheet.
3. Match its columns to ID, title, statement and the rest, check the preview, and import. A row whose ID is already here updates that requirement.

**From DOORS, Polarion, Jama or another requirements tool**: export a ReqIF file (`.reqif`, or `.reqifz` with its attachments) there and pick it in step 2. You match its attributes instead of columns, and say which object types are headings and which relations are derivations or refinements; the preview names everything left out. Headings become packages. Import a later export of the same file and the requirements already imported are updated in place, not added again. To send requirements back, choose **Export** › **ReqIF** above the requirements table.

In the app: **Import requirements**.

### Save to GitHub

**Save to GitHub…** in the project menu connects the project to a repository and saves your changes there, with a note of what changed. Others can then open it from GitHub, and you can start a branch or propose changes for review. 

Once a project is on GitHub, the project menu also has **Get latest** (bring in what others saved), **Propose changes…** (a pull request) and **Open on GitHub**. Sign in with GitHub, or connect with an access token; **Settings** › **Accounts** can hold more than one account. For a GitHub Enterprise Server, enter its address under **Settings** › **Accounts** first, then connect with an access token made on that server: the token goes only there.

Changes made by you and by someone else combine, also in the same file. Only where you both changed the same element does **Get latest** ask: it shows the two versions, and you choose which to keep. Nothing is written until you finish.

**Review changes** in the project menu says what changed in the model: requirements, design, behaviour, verification and risk, with the checks and budgets the change affects first. A changed or removed requirement or risk control names what relies on it: what satisfies it, its mitigations, the tests that verify it, the requirements derived from it and the FMEA lines that name it. Compare with what is not on GitHub yet, a branch, an earlier version or a proposal; diagrams and tables mark what changed. In a project kept only in this browser, **Mark as reviewed** sets the version later changes are compared with.

In the app: **Save to GitHub**.

### Mark a baseline (PDR, CDR…)

A baseline freezes the model under a name at a design review, such as SRR, PDR or CDR. Open **Source control** (the branch button at the top) and find **Baselines**.

1. Under **Mark a baseline**, give it a name and the date it stands for, and a description if you like, then choose **Mark baseline**.
2. Later, **Changes since PDR** beside it opens **Review changes** against it: what changed in the model since, requirements first. **Go to** › **Requirements** jumps to the requirements that changed.
3. **Remove** takes a baseline away, after asking.

On a project saved to GitHub, a baseline is a tag on the version saved there (`baseline/PDR`), so your whole team sees it; save your changes first. Removing it deletes the tag on GitHub, for everyone; the version itself stays. On a project kept only in this browser, or opened from a folder, a baseline is a copy of the files kept with the project in this browser (nothing is written to the folder): to share baselines, save the project to GitHub.

A report made when the model is exactly a baseline says **Baseline: CDR**; once the model has changed, it says which baseline it has changed since.

In the app: **Open baselines**.

### Exchange models with other tools

There are three ways to exchange a model with other SysML v2 tools. What comes in is written as SysML text; what goes out is made from it.

- **A .kpar file**: the project’s SysML text in one archive. **Download as .kpar** in the project menu writes one; **Import** on **Your projects** opens one. Everything comes across exactly as written. If your project uses the built-in `ModelViews` or `Reporting` library without holding it, the archive includes it, so other tools can read the archive too. On import, a file whose path leads outside the project, a file the archive holds twice or one that fails the archive’s own check is named; an archive that would unpack to more than 256 MB isn’t opened.
- **SysML v2 JSON**: the standard file of model elements, each with an id and a type, that API servers and many tools exchange. **Download as SysML v2 JSON…** in the project menu writes it: only your model (it refers to the standard library by its standard ids, which every tool knows), or with the standard library too, so the file stands on its own. **Import** on **Your projects** reads one and writes it as SysML text.
- **A SysML v2 API server**, such as the OMG pilot server or SysON (its address ends in `/api/rest`): **Connect to a SysML v2 API server…** in the project menu.

An import says what came across and what didn’t, in a few lines; **Download the full list** gives all of it as a text file. JSON holds no comments, blank lines or layout, so a model that went through JSON reads the way Tessera writes SysML, and element ids are not kept in the text (they come from file names here). What a file from another tool writes out that the text implies anyway (a calculation’s `result`, derived values) doesn’t count as lost; a file in which two elements share an id isn’t opened.

1. **Open from server**: choose the project, its branch and a version (the latest, or an earlier commit). It opens as a new project on this device.
2. **Save to server**: Tessera reads the branch’s latest version, matches your elements to the server’s and saves only what differs, as one commit. What the server has and your project doesn’t is removed in that commit; earlier commits keep it. Then it reads the branch back: if the server didn’t keep something, it says what, instead of “Saved”. SysON keeps changes to elements it has but not new elements: with SysON, removals go only once the new elements are seen kept, so nothing is lost there.

If someone else saved to the branch since you opened the project from the server (or last saved it there), saving merges first. Their changes come into your project, as one step you can undo, and yours go to the server on top of theirs. Where you both changed the same element differently, or one of you removed something the other changed, both versions are shown: choose **Keep mine** or **Keep theirs** for each (or **Keep all mine**, **Keep all theirs**). Nothing is written until you save, and the result says what came in and what was sent.

The merge works on the model, not on your text: your files keep their notes and layout, and a new element of theirs is added where it belongs. An element they changed is written again the way the formatter writes it, so `//` notes and layout inside it don’t come through; the review names those elements first.

The browser talks to the server directly (there is no Tessera server in between), so the server must allow this page. It answers `OPTIONS` requests and sends `Access-Control-Allow-Origin` with this page’s address (or `*`), `Access-Control-Allow-Headers: Authorization, Content-Type`, `Access-Control-Allow-Methods: GET, POST` and `Access-Control-Expose-Headers: Link` (for long lists). If it doesn’t, Tessera says so: ask whoever runs it. A token stays on this device and goes only to its server.

In the app: **Download as SysML v2 JSON**.

### Install it on my phone

Tessera can live on your Home Screen, Dock or app list and works offline. Choose **Install app** in the project menu or in **Settings** › **About**. On an iPhone or iPad, use **Share** › **Add to Home Screen** in Safari.

In the app: **Install app**.

### Switch projects

Open the project menu (the project’s name at the top left): your recent projects are listed there, with **All projects…** for the rest. You are asked first if changes here are not saved to GitHub or the folder yet.

In the app: **All projects**.

## Keyboard shortcuts

On a Mac, use ⌘ where it says Ctrl.

### Everywhere

| Keys | What they do |
| --- | --- |
| <kbd>Ctrl K</kbd> | Search the model, views and commands |
| <kbd>?</kbd> | Open this help |
| <kbd>Ctrl S</kbd> | Save to the folder (projects opened from a folder) |
| <kbd>Ctrl D</kbd> | Duplicate the selected element (not in the text) |
| <kbd>Ctrl ,</kbd> | Settings |
| <kbd>Tab</kbd> | First: skip to the model, or to the open view |
| <kbd>↑ ↓ Home End</kbd> | Move through the project menu (↓ on its button opens it) |
| <kbd>Esc</kbd> | Close a dialog or menu |

### In the text

| Keys | What they do |
| --- | --- |
| <kbd>Ctrl Space</kbd> | Suggest what to type |
| <kbd>Ctrl Z / Ctrl Shift Z</kbd> | Undo / redo |
| <kbd>Ctrl F</kbd> | Find and replace |
| <kbd>F12 or Ctrl click</kbd> | Go to where a name is defined |
| <kbd>Shift F12</kbd> | Find where a name is used |
| <kbd>F2</kbd> | Rename everywhere |
| <kbd>Ctrl .</kbd> | Quick fix |
| <kbd>Shift Alt F</kbd> | Tidy the layout of the text |

### In diagrams

| Keys | What they do |
| --- | --- |
| <kbd>C</kbd> | Connect from the selected element |
| <kbd>F2</kbd> | Rename |
| <kbd>H</kbd> | Remove from this diagram (it stays in the model) |
| <kbd>Ctrl D</kbd> | Duplicate, beside it |
| <kbd>Delete or Backspace</kbd> | Delete from the model |
| <kbd>Arrow keys</kbd> | Move the selected boxes |
| <kbd>Shift F10</kbd> | The element’s menu |
| <kbd>+ / − / 0</kbd> | Zoom in, out, fit (sequence diagrams and the simulator) |

### In the model tree

| Keys | What they do |
| --- | --- |
| <kbd>Shift F10</kbd> | The element’s menu |
| <kbd>F2</kbd> | Rename |
| <kbd>Ctrl D</kbd> | Duplicate the selected element |
| <kbd>Alt ↑ / Alt ↓</kbd> | Move it up or down |

### In the simulator

| Keys | What they do |
| --- | --- |
| <kbd>1 to 9</kbd> | Send that event |
| <kbd>S</kbd> | Step (state machines and action flows) |
| <kbd>W</kbd> | Wait (let time pass) |
| <kbd>B</kbd> | Back a step |
| <kbd>P</kbd> | Play or pause |

## Where’s my data?

On your device, unless you choose to put it somewhere else.

### In this browser

Your projects are kept in this browser, on this device, as you work. Nothing is sent to a Tessera server: there isn’t one. They are there next time you open Tessera here, even offline.

They are not on your other devices, and clearing this browser’s site data deletes them. So keep a copy of anything that matters:

### Keeping a copy

- **GitHub**: **Save to GitHub…** keeps every version, with who changed what, and lets your team work on it too. Only GitHub sees the files.
- **A folder**: open a folder (in Chrome or Edge on a computer), and **Save to folder** writes your changes back to the files there. A file another program changed there meanwhile is brought in; where the same element changed there and here, you choose which version to keep. Files keep their line endings (Windows or Unix); a file that isn’t UTF-8 text isn’t opened, and you’re told which.
- **A file**: **Download as .kpar** in the project menu saves the whole project as one file, which any SysML v2 tool can read. Import it again from **Your projects**.
- **Another tool or a server**: **Download as SysML v2 JSON…** and **Connect to a SysML v2 API server…** (see **Exchange models with other tools**).

**Settings** › **Projects & storage** shows how much space is used and can ask the browser to keep your projects.

In the app: **Download as .kpar**.
