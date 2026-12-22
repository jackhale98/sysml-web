package RequirementSatisfaction {
    doc
    /*
     * What in the design meets each system requirement.
     * `satisfy R by X` claims that X meets R; a verification case then proves it.
     * X is what R is about: the drone, or the component its subject names.
     * A requirement that appears nowhere here is a gap in the design.
     */

    private import SystemRequirements::*;
    private import DroneArchitecture::drone;

    satisfy 'Flight endurance' by drone;
    satisfy 'Payload capacity' by drone;
    satisfy 'Maximum take-off mass' by drone;
    satisfy 'Wind tolerance' by drone;
    satisfy 'Geofencing' by drone;
    satisfy 'Return to home' by drone;
    satisfy 'Battery protection' by drone.battery;
    satisfy 'Command and telemetry link' by drone.radio;
    satisfy 'Controlled parcel release' by drone.payloadRelease;

    // The drone meets these three by what its flight controller does.
    allocate 'Wind tolerance' to drone.flightController;
    allocate 'Geofencing' to drone.flightController;
    allocate 'Return to home' to drone.flightController;

    // Open gaps: nothing in the design answers 'Ingress protection' (SYS-005)
    // or 'Acoustic noise' (SYS-006) yet.
}
