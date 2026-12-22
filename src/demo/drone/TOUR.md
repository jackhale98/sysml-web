# A guided tour of the delivery drone

This project models a small quadcopter that delivers parcels of up to 1 kg from a
depot to customers within 3 km, then flies home. It is written in SysML v2, a text
language for describing systems. Every diagram in the app is drawn from this text,
and editing a diagram edits the text.

Follow the stops in order. Each one names the element to open (by its qualified
name, `Package::element`) and what it teaches. They follow the usual path of
model-based systems engineering: the world around the system, what the people in it
need and how they will use it, the requirements that follow, the design that meets
them, the analyses and tests that show it does, and what could go wrong.

## 1. Start with the world around the drone: `DeliveryContext::deliveryService`

The operator, the ground station, the drone and the recipient, and how they are
connected. This is the "big picture" before any detail.
Diagram: **`DroneViews::serviceContext`** (Interconnection View).

## 2. A stakeholder need: `StakeholderNeeds::'Parcel delivery'`

Needs are written as requirements. The ID `STK-001` is the short name in `<'...'>`,
the statement is the `doc` text, and `stakeholder` records who asked for it.
Status, owner and rationale are metadata (`@StatusInfo`, `@Rationale`). The
requirements table in the app reads exactly these fields, and exports them to a
spreadsheet. Requirements kept in a spreadsheet come in the other way:
[Import a spreadsheet](#do:import-requirements) writes each row as a requirement.

## 3. How it will be used: `DeliveryMission::DeliverParcel` and `DeliveryMission::DeliveryFlight`

Before deciding what the drone must do, model how it will be used. The use case says who is involved and what success means (its `objective`).
`DeliveryUseCases` adds what else the service does: plan a route, charge the battery, and
check the drop zone, which every delivery includes (`include use case`).
Diagram: **`DroneViews::deliveryUseCases`** (Use Case View: the drone's use cases in its
boundary, the people who take part outside it).

The delivery flight says how, step by step: `then` for the next step, `fork`/`join` for
steps at the same time, and `decide`/`merge` for a choice (drop the parcel only if
the drop zone is clear).
Diagram: **`DroneViews::deliveryFlightFlow`** (Action Flow View).
Run it: **Run Delivery flight** under **Simulations** (or **Run** on the diagram) takes it
step by step, showing which steps run at the same time, where the join waits, and which
branch the decision takes. Set `checkDropZone.isClear` to false under **Values** before the
decision and the drone keeps the parcel. **Run Deliver parcel** runs the use case, which
performs the delivery flight.

Who tells whom what, and when: `DeliverySequence::ParcelDelivery` is the same delivery
as an interaction between the operator, the ground station, the drone and the recipient.
Each `message` says what it carries (`of FlightPlan`), who sends it and who receives it,
and `then` puts it after the one before.
Diagram: **`DroneViews::deliverySequence`** (Sequence View).

## 4. A measurable system requirement: `SystemRequirements::'Flight endurance'`

`SYS-001` has a subject, the drone it is about, and a `require constraint` that states
the requirement as a check with units: `system.endurance >= 25 [min]`. The subject,
`DroneRequirement::system`, comes from `SystemRequirements::DroneRequirement`, a
requirement kind that specializes `EngineeringRequirement`. Some requirements are about one component
instead: the subject of `SystemRequirements::'Battery protection'` is a `Battery`, so it is the
battery that satisfies it, not the drone. At the bottom of the file, `#derivation`
connections link each system requirement to the need it comes from, so every
requirement can be traced to someone who asked for it.
Diagram: **`DroneViews::requirementTree`**.

To look at one kind of requirement, write a view. `expose` picks a package, and a condition
in square brackets keeps some of its elements: **`DroneViews::safetyRequirements`** exposes
`SystemRequirements::*[@Safety]`, the requirements marked `@Safety`, with the risk controls.
**`DroneViews::requirementsByComponent`** lists the system requirements by the component each is about.
In any table, **Sort** also groups the rows, by kind for example.

Requirements often live in a requirements tool as well. To hand them to DOORS,
Polarion or Jama, open **`DroneViews::systemRequirements`** and use **Export › ReqIF**;
a `.reqif` file from one of those tools comes in through **Import requirements**, and a
second import of the same file updates the requirements rather than adding them again.

## 5. A definition: `DroneComponents::Battery`

A `part def` describes a kind of component, like a datasheet. `Battery`
specializes (`:>`) the abstract `Component`, gives its inherited mass a value
(`Battery::mass`, where `:>>` redefines it), and computes `Battery::usableEnergy` from
other attributes, with units (`216 [W*h]`). Its `port powerOut` is where power leaves it.
Diagram: **`DroneViews::componentCatalogue`**.

## 6. A usage: `DroneArchitecture::drone`

The design is built from usages of the catalogue definitions. The four rotors are named
by where they sit (`frontLeft`, …), because diagonal pairs spin opposite ways, and
`ref part rotors : Rotor[4]` refers to all four: `[4]` is a multiplicity. Compare it with `DroneArchitecture::DeliveryDrone`, the definition
that says what any delivery drone must offer. At the end, `drone::emptyMass` is a mass roll-up,
like a spreadsheet formula that lives in the model.
Diagram: **`DroneViews::droneBreakdown`**.

## 7. Ports, interfaces and flows: `DroneInterfaces::CommandLinkPort`

A port lists what goes out and what comes in. The drone uses `~CommandLinkPort`, the
conjugate (mirror image), so commands that go out of the ground station come in to
the drone. `DroneInterfaces::CommandLink` is a reusable connection that carries both
flows. In `DroneArchitecture::drone`, see how power, commands and sensor signals are
connected, and in `DroneComponents::Rotor` how `bind` passes a port through to a
nested part.
Diagram: **`DroneViews::droneInterconnection`**.
To put a diagram in a document or on a slide, use **Export** in its toolbar: SVG
for documents, PNG for slides, or copy it straight to the clipboard.

## 8. Who does what: `FunctionAllocation`

`DeliveryDrone` performs the delivery flight (`perform`). `allocate` then assigns each
step to the component responsible: the camera checks the drop zone, the latch
releases the parcel, the flight controller does the rest.

## 9. Flight modes: `FlightControl::FlightModes`

A state machine: idle, armed, flying, returning home, landing, charging and
failsafe. Each transition says what triggers it (`accept LinkLost`), an optional
guard (`if preflightChecksPassed`) and where it goes. Time matters too:
`accept after 5 [SI::min]` fires 5 minutes after the state was entered, and its
`do assign stateOfCharge := ...` uses up some of the battery each time.
`accept when stateOfCharge < ...` fires on its own when the battery runs low,
`MissionDone` says the parcel is down and it is time to fly home, and
on the ground `charging` adds charge every 10 minutes until the drone is ready.
The flight controller runs it (`exhibit state` in `DroneComponents::FlightController`).
Diagram: **`DroneViews::flightModeStates`**.

Run it from **Simulations**: switch `preflightChecksPassed` on, press
`ArmCommand` and `TakeOffCommand`, then **Step**. Each Step lets time pass to the
next timer, so the clock goes 5, 10, 15 minutes and the charge goes down until the
drone turns home. Press `ArrivedHome` and `TouchDown`, then Step (or **Wait**)
until it has charged and is idle again.

Machines can also run together. `GroundLink::linkTest` joins a ground console
(`GroundLink::Console`) to a flight controller with a command link, and the console's
own state machine sends `ArmCommand`, then `TakeOffCommand` ten seconds later, through
its command link port. Run **Link test** from **Simulations**: both machines are drawn,
on one clock, and the timeline says which part sent what to whom. (Switch the flight
controller's `preflightChecksPassed` on first, or it refuses to arm.)

## 10. Meeting the requirements: `RequirementSatisfaction` and `DronePerformance`

`satisfy 'Battery protection' by drone.battery` assigns each requirement to what meets it:
the drone, or one of its components. Where the drone meets a requirement through one
component, `allocate 'Geofencing' to drone.flightController` says which. `DronePerformance::HoverEndurance` is a calculation with units, and the
analyses `massBudget` and `enduranceBudget` state the margins: 0.23 kg below the
mass limit and 2.5 minutes above the endurance target.

## 11. Budgets and checks: `DroneViews::designChecks`

Because the requirements state their limits as constraints with units, the app can check
them against the design. `satisfy 'Flight endurance' by drone` binds the requirement's
subject to `DroneArchitecture::drone`, so `system.endurance >= 25 [min]` is
evaluated with the drone's values: 216 W·h × 0.85 / 400 W = 27.5 minutes, so it is
**satisfied**, with 2.5 minutes to spare. Change `drone::hoverPower` to `450 [W]` and the
check turns
**violated** and shows up under Problems; Undo puts it back. The take-off mass check is
met with 0.23 kg to spare (3.77 kg of 4 kg). Tables: **`DroneViews::droneMassBudget`** adds up what each part weighs (2.77 kg
empty) and **`DroneViews::dronePowerBudget`** what each part draws in hover (397 W).

Not every value is exact. A battery pack's mass varies from pack to pack, its capacity
and the share of it that can be used too, so `DroneComponents::Battery` says by how much
(a tolerance of +60/−40 g on its mass, a spread on its capacity), written with
`libraries/Uncertainty.sysml`. The app samples those values thousands of times: the
endurance check now reads **Met in 98.8 % of cases** (27.54 min, and in 90 % of cases
between 25.59 and 29.54 min), and the mass budget's **Likely range** column shows the
take-off mass between 3.752 and 3.808 kg, always within its limit.

## 12. Proving it: `DroneVerification::enduranceFlightTest`

A verification case names what it tests (its subject), what it verifies (its
objective), the method (`@VerificationMethod`) and how the verdict is decided.
Diagram: **`DroneViews::requirementCoverage`**. This table shows the gaps left in on
purpose: nothing satisfies or verifies `'Ingress protection'` (SYS-005) or
`'Acoustic noise'` (SYS-006), and `'Controlled parcel release'` (SYS-011) is not
verified yet. A need counts as met when every requirement derived from it is, so the
needs the first two come from, `'Flying in typical weather'` (STK-003) and
`'Quiet neighbour'` (STK-005), are gaps too, and `'Safe hand-over'` (STK-006) is not verified.

When the test has been run, select `DroneVerification::enduranceFlightTest` and use
**Record a result** in the inspector: the verdict, the date, who ran it, the commit of the
model it was run against and where the evidence is. The result is written into the model
on the case (`@VerificationResult`), so it is reviewed and saved like the rest, and shows
in the requirements table, the coverage and the specification. Once the model changes
after that commit, the result is marked out of date: the test needs running again.

## 13. What could go wrong: `DroneFmea`

Risk management in the terms of ISO 14971, with the risk libraries in `libraries/`.
Follow one thread through it:

1. **Hazard**: `payloadDrop`, the parcel falling from height.
2. **Hazardous situation**: `parcelOverPeople`, the parcel coming loose above someone
   at the drop zone (a `Causation` connection leads from the hazard to it).
3. **Harm**: `impactInjury`, critical (8 on the severity scale), at the end of the chain.
4. **Risk controls**: requirements on the hazard. `RC-005 Release height interlock` is
   safe by design (the hook cannot open above 2 m); `RC-007 Drop-zone clearance check`
   is a protective measure, like the guards on another hazard (`RC-004 Propeller guards`).
   Last comes information for safety (`RC-006 Hand-over warnings`).
5. **What implements each control**: a `satisfy` from a part (`drone.payloadRelease`)
   or a `Mitigation` action (`dropZoneScan`, in progress).
6. **What verifies it**: a verification case in `DroneVerification` (`releaseInterlockTest`).

Each `@Fmea` line rates one failure mode of one component, names its hazard and the
controls that address it, and keeps its ratings before the controls. The RPN and its
band, the action priority and the acceptability under the risk policy (the
`Acceptability` calc in `libraries/RiskAnalysis.sysml`) are calculated, never typed in.

Two controls are deliberately not verified yet: `RC-003 Navigation integrity monitoring`
(the hazard log shows the gap for `flyAway`) and `RC-007 Drop-zone clearance check`. So the
camera's line, "A person under the drop point is not seen", is still unacceptable and of
high priority with no verified control: it is listed under **Problems** as a review item.

A reviewer opens **`DroneViews::fmeaWorksheet`** and uses the quick reviews above it
(**High priority**, **Unacceptable**, ...) or **Filter** to see only what still needs work,
then **Save as a view**: **`DroneViews::fmeaReview`** is such a saved review (the lines the
policy says to reduce). **`DroneViews::riskReduction`** shows the risk before and after the
controls, **`DroneViews::riskMatrix`** the lines by severity and likelihood coloured by the
policy (its **Risk policy** button changes the zones), and **`DroneViews::hazardLog`** each
hazard with its situations, harms, controls and what implements and verifies them.

An FMEA starts from each part and asks what its failures lead to; a fault tree starts
from what must not happen and asks what could cause it. `DroneFaultTree::droneFalls` is
the top event for the hazard of an uncontrolled descent: an OR gate over losing thrust,
losing control and the battery running flat, down to basic events with failure rates
(a motor stopping, a blade breaking, the power board failing, ...). The power board's
failure appears under two branches but is counted once. Per 30-minute flight it comes
to 8.5E-6, under the 1E-5 the risk policy allows for a critical harm. Diagram:
**`DroneViews::droneFallsTree`**; the six minimal cut sets, most likely first, are in
**`DroneViews::droneFallsCutSets`**, and which basic events matter most in
**`DroneViews::droneFallsImportance`**.

The same failure rates add up to the drone's reliability. `DroneReliability::'Drone reliability'`
(REL-001) asks for a mean time between failures of at least 2000 hours; the parts' rates
sum to 215,000 FIT (failures per 10⁹ hours), an MTBF of 4651 hours, a margin of 133 %.
Table: **`DroneViews::droneReliabilityBudget`**.

## 14. Documents for review: `DroneViews::droneSpecification`

Not everyone who reviews the design reads SysML. A report is a view too: it puts
what it exposes into a document. `droneSpecification` lists the needs and
requirements with their attributes, what satisfies and verifies each one, and
the gaps; `DroneViews::droneInterfaceControl` describes the connections, interfaces
and ports between the drone's parts. Each names the commit it was made from (or says
it isn't saved to GitHub yet), so a reviewer knows which design they read. Print them,
save them as PDF, or download them as HTML or Markdown to send round. Report: **`DroneViews::droneSpecification`**.

## 15. Choosing between designs: `BatteryTrade::batteryTradeStudy`

Is today's battery the right one? A trade study compares alternatives and picks one by
an objective. The alternatives are the battery the design flies (`drone.battery`) and
three candidate packs, the variants of `BatteryTrade::batteryOptions`. The evaluation
function works out what each pack gives the drone (its take-off mass, hover power,
endurance, margin to the 4 kg limit and price) and `BatteryTrade::BatteryScore`
weighs them: endurance 50 %, mass margin 20 %, price 30 %. The objective,
`MaximizeObjective`, selects the semi-solid-state pack (0.59), well ahead of today's
(0.39), though it costs almost three times as much; the larger lithium-ion pack would put the
drone over 4 kg and scores nothing. Raise the semi-solid-state pack's price,
`semiSolidState::price`, to `2500.0` and today's battery comes out on top; Undo puts it back.
Table: **`DroneViews::batteryTrade`**.

## 16. One design, several products: `DroneConfigurations::droneFamily`

The trade study picks a pack, but a customer who wants range may take a different
drone from the one that delivers in town. `droneFamily` is the drone with two choices
left open, its battery and its radio. Each is typed by a variation definition,
`DroneConfigurations::BatteryOption` and `DroneConfigurations::RadioOption`, whose
variants are the possible answers. `DroneConfigurations::standardDrone` and
`DroneConfigurations::longRangeDrone` are configurations: each specializes the family
and picks one variant for each choice (`part :>> radio = RadioOption::longRangeRadio;`).
Open the drone mass budget and choose **longRangeDrone** in **Configuration**: the
semi-solid-state pack and the long-range radio make it 2.715 kg empty instead of
2.77 kg, and the design checks give it 35.1 min of endurance instead of 27.5 min. The
power budget, the bill of materials and the drone's diagrams follow the same choice;
**As written** goes back to the model as it is written. Table:
**`DroneViews::droneVariants`**.

## 17. What depends on what: `DroneViews::droneDsm`

A dependency matrix (DSM) lists the drone's parts down the side and across the top.
The cell in the battery's row and the power distribution board's column says the
battery is connected to it; the flight controller's row shows the motor commands it
passes to each rotor. Read across a row for what a part affects, down a column for
what it depends on. The airframe is flagged: nothing is connected to it. Switch
**Suggested modules** on and the parts regroup into power and propulsion and the
avionics; the lightning button beside the battery shows what a change to it may
reach. The view is `view droneDsm : DependencyMatrix` with `expose
DroneArchitecture::drone::*`, from `libraries/DependencyMatrices.sysml`; what it
counts and its order are saved in its text. `DroneViews::droneN2` is the same grid
as an N² chart, naming the interfaces and items in each cell;
`DroneViews::deliveryFlightDsm` compares the steps of a delivery flight, and
`DroneViews::requirementDsm` the requirements derived from each need.
Matrix: **`DroneViews::droneDsm`**.

## 18. Changing the design together: **Review changes**

The model is plain text in git, so a change is reviewed like code, but in the model's
terms. Raise SYS-001's limit in `SystemRequirements::'Flight endurance'` to
`30 [min]`, then open **Review changes** from the project menu. It says what changed in
plain words: the drone now fails SYS-001 (27.5 min against 30 min), and what relies on
the changed requirement, the `DroneArchitecture::drone` that satisfies it and the
`DroneVerification::enduranceFlightTest` that verifies it, so nothing that depends on it
is missed. Diagrams and tables mark what changed. Undo puts it back.

A project of your own is kept in the browser until you
[save it to GitHub](#do:save-github). From then on the review also compares a branch
with where it started, an earlier version, or a proposal (a pull request) before it is
merged.

Before a design review, freeze what is being reviewed: **Source control › Baselines ›
Mark a baseline** (say `PDR`). On a project saved to GitHub it is a git tag the whole
team sees. Afterwards, **Changes since PDR** opens this review against it, and every
report names the baseline it was made at, or says the model has changed since.
