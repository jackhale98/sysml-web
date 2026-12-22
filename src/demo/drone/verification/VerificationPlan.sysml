package DroneVerification {
    doc
    /*
     * How we will prove that the design meets its requirements. Each verification case
     * names its subject (the drone under test), the requirements it verifies (its
     * objective) and the method: test, analysis, inspection or demonstration.
     */

    private import ISQ::*;
    private import SI::*;
    private import VerificationCases::*;
    private import SystemRequirements::*;
    private import DroneReliability::*;
    private import DroneFmea::*;
    private import DroneArchitecture::drone;

    verification <'VC-001'> enduranceFlightTest {
        doc /* Hover with a 1 kg payload in calm air until the battery reaches its landing
             * reserve, and time the flight. Passes at 25 minutes or more. */
        subject testDrone :> drone;
        objective { verify 'Flight endurance'; }
        @VerificationMethod { kind = VerificationMethodKind::test; }

        action hoverUntilReserve {
            out attribute flightTime :> duration;
        }
        return :>> verdict = PassIf(hoverUntilReserve.flightTime >= 25 [min]);
    }

    verification <'VC-002'> massAndPayloadCheck {
        doc /* Weigh the drone with the battery and the 1 kg reference parcel loaded, and check
             * the parcel box fits the payload bay. Supported by the mass budget analysis. */
        subject testDrone :> drone;
        objective {
            verify 'Payload capacity';
            verify 'Maximum take-off mass';
        }
        @VerificationMethod { kind = (VerificationMethodKind::test, VerificationMethodKind::inspect, VerificationMethodKind::analyze); }
    }

    verification <'VC-003'> windHoldTest {
        doc /* Hold position for 5 minutes in a 10 m/s wind with 14 m/s gusts and compare the
             * logged position error with the 2 m limit. */
        subject testDrone :> drone;
        objective { verify 'Wind tolerance'; }
        @VerificationMethod { kind = (VerificationMethodKind::test, VerificationMethodKind::analyze); }
    }

    verification <'VC-004'> failsafeFlightTest {
        doc /* Fly a route that crosses the geofence: the drone must stop at the boundary. Then
             * switch off the ground station radio, and on a second flight run the battery down:
             * each time it must fly home and land, 3 s after losing the link and with
             * at least 20 % of its charge left. */
        subject testDrone :> drone;
        objective {
            verify 'Geofencing';
            verify 'Return to home';
        }
        @VerificationMethod { kind = VerificationMethodKind::test; }
    }

    verification <'VC-005'> batteryAbuseTest {
        doc /* On a test bench, apply over-current, over-temperature and deep discharge to the
             * battery and check that it disconnects within 1 s, and alerts the operator, every time. */
        subject testDrone :> drone;
        objective {
            verify 'Battery protection';
            verify 'Battery thermal protection';
        }
        @VerificationMethod { kind = VerificationMethodKind::test; }
    }

    verification <'VC-006'> linkRangeTest {
        doc /* Measure signal strength and round-trip delay between the ground station and the
             * drone over a 5 km line-of-sight path. */
        subject testDrone :> drone;
        objective { verify 'Command and telemetry link'; }
        @VerificationMethod { kind = VerificationMethodKind::test; }
    }

    verification <'VC-011'> reliabilityAnalysis {
        doc /* Add up the failure rates of the parts and compare the drone's mean time between
             * failures with its limit: the reliability budget (DroneViews::droneReliabilityBudget). */
        subject testDrone :> drone;
        objective { verify 'Drone reliability'; }
        @VerificationMethod { kind = VerificationMethodKind::analyze; }
    }

    // Risk controls (DroneFmea): each one proved by a test or an inspection.

    verification <'VC-007'> rotorFailureTest {
        doc /* In a tethered hover, cut the power to one motor at a time. The flight controller
             * must detect it within 0.2 s and land at once. */
        subject testDrone :> drone;
        objective { verify 'Rotor health monitoring'; }
        @VerificationMethod { kind = VerificationMethodKind::test; }
    }

    verification <'VC-008'> propellerGuardInspection {
        doc /* Check with the standard test finger that no propeller can be touched through or
             * around its guard. */
        subject testDrone :> drone;
        objective { verify 'Propeller guards'; }
        @VerificationMethod { kind = VerificationMethodKind::inspect; }
    }

    verification <'VC-009'> releaseInterlockTest {
        doc /* Command a release at heights from 10 m down to touchdown. The hook must stay shut
             * above 2 m every time. */
        subject testDrone :> drone;
        objective { verify 'Release height interlock'; }
        @VerificationMethod { kind = VerificationMethodKind::test; }
    }

    verification <'VC-010'> handOverWarningReview {
        doc /* Check the label on the airframe, listen for the tone while the rotors turn near
             * the ground, and review the recipient's section of the manual. */
        subject testDrone :> drone;
        objective { verify 'Hand-over warnings'; }
        @VerificationMethod { kind = (VerificationMethodKind::inspect, VerificationMethodKind::demo); }
    }

    // Not yet planned: 'Ingress protection', 'Acoustic noise', 'Controlled parcel release',
    // and the risk controls 'Navigation integrity monitoring' and 'Drop-zone clearance check'
    // (the risk review lists the lines they leave without a verified control).
}
