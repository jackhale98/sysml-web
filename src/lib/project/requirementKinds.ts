/**
 * The kinds of requirement SysML's own library defines, by definition
 * (`Requirements::FunctionalRequirementCheck`, …): what a requirement typed
 * by one is, when it has no `kind` of its own.
 */
export const STANDARD_KINDS: Readonly<Record<string, string>> = {
	FunctionalRequirementCheck: 'functional',
	InterfaceRequirementCheck: 'interface',
	PerformanceRequirementCheck: 'performance',
	PhysicalRequirementCheck: 'physical',
	DesignConstraintCheck: 'designConstraint'
};
