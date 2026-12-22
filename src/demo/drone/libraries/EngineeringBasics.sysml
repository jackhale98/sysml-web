library package EngineeringBasics {
    doc /* General-purpose vocabulary for engineering requirements: kind, priority, and a mark for safety. */

    private import VerificationCases::VerificationMethodKind;

    enum def RequirementKind {
        doc /* The nature of a requirement. SysML's own kinds (Requirements::PerformanceRequirementCheck
             * and the like) each fix what the requirement is about: a value, an action, an interface.
             * These classify a requirement on a whole product or component. */
        enum functional;
        enum performance;
        enum 'interface';
        enum safety;
        enum regulatory;
        enum environmental;
    }

    enum def Priority {
        doc /* How important a requirement is to the success of the product. */
        enum high;
        enum medium;
        enum low;
    }

    requirement def EngineeringRequirement {
        doc /* A requirement classified by kind, priority and planned verification method (SysML's own list: inspect, analyze, demo, test). */
        attribute kind : RequirementKind[0..1];
        attribute priority : Priority[0..1];
        attribute verificationMethod : VerificationMethodKind[0..*];
    }

    metadata def Safety {
        doc /* Marks a requirement that keeps people safe, whatever its kind. A view picks the
             * marked ones: `expose SystemRequirements::*[@Safety];`. */
        :> annotatedElement : SysML::RequirementUsage;
    }
}
