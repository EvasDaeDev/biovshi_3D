export { ReferenceCore } from './reference-core.js';
export { LabSimulationCore } from './lab-core.js';
export { createLabConfig,createArenaCombatConfig,createNavigationCombatConfig,createAuthoredCombatConfig } from './lab-config.js';
export { FixedClock, FIXED_DT } from './fixed-clock.js';
export { REMAINS_MAX_DYNAMIC_SECONDS, REMAINS_MAX_DYNAMIC_TICKS, remainsDeadline } from './collision/physics-lifetime.js';
export type {
  FighterId, SegmentId, Vec3, FighterCommand, InputFrame, FighterDefinition,
  WorldConfig, WorldSnapshot, SimulationEvent, SimulationCore, DamageRequest, PhysicsSegmentPose
} from './types.js';

export { DAMAGE, DamageState, STANDARD_DAMAGE_RULES } from './combat/damage.js';
export { DamageRules } from './combat/damage-rules.js';
export type { DamagePolicy,SegmentDamageRule } from './combat/damage-rules.js';
export { AnatomyGraph } from './rig/anatomy-graph.js';
export type { AnatomySegment } from './rig/anatomy-graph.js';
export { TransformGraph,attachmentPoint,assembleAttachedPose } from './rig/transform-graph.js';
export type { TransformLink } from './rig/transform-graph.js';
export { STANDARD_TRANSFORMS } from './rig/standard-transforms.js';
export { JointRig } from './rig/joint-rig.js';
export type { JointDefinition,JointFrame,JointPose } from './rig/joint-rig.js';
export { solveLimitedTwoBone } from './rig/two-bone.js';
export type { FlexionLimits } from './rig/two-bone.js';
export { compileUnitAnatomy,groundedUnitPose } from './session/unit-anatomy.js';
export type { UnitAnatomyDocument,CompiledUnitAnatomy } from './session/unit-anatomy.js';
export { UnitRigState } from './session/unit-rig-state.js';
export type { UnitRigSnapshot,UnitRigHit } from './session/unit-rig-state.js';
export { UnitWalk } from './rig/unit-walk.js';
export type { UnitWalkSnapshot } from './rig/unit-walk.js';
export { captureRagdollHinges } from './rig/ragdoll-hinges.js';
export type { RagdollHinge } from './rig/ragdoll-hinges.js';
export { UnitFallMonitor,UNIT_FALL_POLICY } from './rig/unit-fall-monitor.js';
export type { UnitFallReason,UnitFallStatus } from './rig/unit-fall-monitor.js';
export type { HealthSnapshot,SegmentHealth,IncapacitationCause,DamageResult } from './combat/damage.js';

export { OIL,OilState,hasWorkingLimb,STANDARD_OIL_RULES } from './combat/oil.js';
export { OilRules,leakPoint } from './combat/oil-rules.js';
export type { LeakSocket,LeakOverrides } from './combat/oil-rules.js';
export { LimbRoles } from './rig/limb-roles.js';
export type { LimbRole,LimbDefinition,LimbAvailability } from './rig/limb-roles.js';
export { STANDARD_LIMB_ROLES } from './rig/standard-limbs.js';
export { IMPACT,ImpactState } from './combat/impact.js';
export type { OilSnapshot,OilMark } from './combat/oil.js';

export {STRIKE,StrikeState,punchPose,usableStrike,strikeSource} from './combat/strike.js';
export {sweptContact,firstStrikeContact} from './combat/swept-contact.js';
export type {Punch,StrikePhase,StrikeSnapshot,StrikeKind} from './combat/strike.js';

export {PatientBehavior,patientTraits,statMultiplier,critChance} from './combat/patient-profile.js';
export type {PatientProfile,PatientTraits} from './combat/patient-profile.js';

export {CombatTactics} from './combat/tactics.js';
export type {TacticalSnapshot,Opponent} from './combat/tactics.js';

export {EscapeState,ESCAPE,tacticalEscape,pincerThreats,pincerGoal} from './combat/escape.js';

export {PatientPerception,VISION,notices} from './combat/perception.js';
export type {VisionBody,VisionMemory,PerceptionSnapshot,SightClear} from './combat/perception.js';

export {ArenaNavigation,RouteState,rectHit,sightClear} from './arena/navigation.js';
export type {ArenaWall} from './arena/navigation.js';

export {FLOOR_VERSION,FLOOR_OIL_LIMIT,readFloorHistory,createFloorHistory} from './arena/floor-history.js';
export type {FloorHistory,FloorMound,FloorVisual,FloorOilMark} from './arena/floor-history.js';

export {adaptLegacyLocation} from './arena/location-adapter.js';
export type {LegacyLocationInput,NativeLocation,NativePolygon,NativePoint} from './arena/location-adapter.js';

export {PolygonNavigation} from './arena/polygon-navigation.js';

export {validateGradeSurface,gradeHeight,lowHill} from './arena/graded-surface.js';
export type {GradeTriangle,GradeSurface} from './arena/graded-surface.js';

export {captureRagdollAngularLimits,angularLimitError,angularXYZ} from './rig/ragdoll-angular-limits.js';
export type {RagdollAngularLimit,AngularQuaternion} from './rig/ragdoll-angular-limits.js';

export {captureUnitIKFrames} from './rig/unit-ik-frames.js';

export {unitAttackOptions,unitAttackContact} from './combat/unit-attack-options.js';
export type {UnitAttackOption,UnitAttackQuery} from './combat/unit-attack-options.js';
export {firstSourceContactDetail} from './combat/swept-contact.js';

export {UnitStrikeState} from './combat/unit-strike.js';
export type {UnitStrikeRequest,UnitStrikeSnapshot} from './combat/unit-strike.js';
export {createUnitStamina,unitStaminaCapacity} from './combat/unit-stamina.js';

export {UnitDuelState} from './session/unit-duel-state.js';
export type {UnitDuelActorConfig,UnitDuelActorSnapshot,UnitDuelEvent} from './session/unit-duel-state.js';

export {compileUnitCombatProfile,DEFAULT_UNIT_COMBAT_PROFILE} from './combat/unit-combat-profile.js';
export type {UnitCombatProfile} from './combat/unit-combat-profile.js';
export type {UnitDuelIntent} from './session/unit-duel-state.js';
export type {UnitWalkDirection} from './rig/unit-walk.js';

export {planUnitKick,unitKickBase,unitKickSupported,KICK_PREP_TICKS,KICK_RETURN_TICKS} from './rig/unit-kick-balance.js';
export type {UnitKickBalance} from './rig/unit-kick-balance.js';

export type {UnitSteering} from './rig/unit-walk.js';
export {angleDelta,unitRootClearance,unitManeuverCommand,UNIT_MANEUVER} from './combat/unit-maneuver.js';
export type {UnitManeuverCommand} from './combat/unit-maneuver.js';

export {recoverUnitArm,UNIT_ARM_RECOVERY_TICKS} from './rig/unit-arm-recovery.js';

export {unitCapabilities} from './session/unit-capabilities.js';
export type {UnitCapabilities} from './session/unit-capabilities.js';

export {unitVisualPose} from './rig/unit-visual-frame.js';
export {planUnitKickRecovery,UNIT_KICK_RECOVERY_TICKS} from './rig/unit-kick-recovery.js';
export {unitBodyIds,unitBodyPenetration} from './collision/unit-body-contact.js';

export {prepareTowerBossEncounter} from './session/tower.js';
export type {TowerBossEncounter,TowerBossRosterEntry} from './session/tower.js';

export {standardUnit} from './session/standard-unit.js';
export {towerBossActors} from './session/tower-boss-runtime.js';
export type {TowerBossResource,TowerBossSpawn} from './session/tower-boss-runtime.js';
export type {UnitMoveCommand} from './session/unit-duel-state.js';

export {UnitArena} from './arena/unit-arena.js';
export {unitViewDirection,unitAimHit,UNIT_VIEW_REACH} from './combat/unit-manual-aim.js';
export type {UnitAim,UnitAimTarget,UnitAimHit} from './combat/unit-manual-aim.js';
export type {UnitDuelOptions} from './session/unit-duel-state.js';
export {towerBossSpawns} from './session/tower-boss-runtime.js';

export type {UnitWalkTempo} from './rig/unit-walk.js';
export {standardAuthoredRest} from './rig/standard-authored-rest.js';

export {P4PoseAdapter,bindArticulatedP4Pose} from './rig/p4-pose-adapter.js';
export type {P4PoseBinding} from './rig/p4-pose-adapter.js';

export {fitArticulatedSupports} from './rig/articulated-support.js';
export type {ArticulatedFootTarget,ArticulatedSupportSample} from './rig/articulated-support.js';
