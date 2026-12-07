export {
  MOTION_PROP_KEY,
  MOTION_EASES,
  MOTION_EFFECTS,
  DEFAULT_MOTION_EFFECTS,
  MotionConfigSchema,
  readMotion,
  motionTargetIds,
  DEFAULT_SCROLL_TRACK,
  MOTION_TARGET_PAGE,
  MOTION_TARGET_SELF,
  MOTION_ORIGINS,
  type MotionAnimateTarget,
  type MotionEase,
  type MotionScrollOffset,
  type MotionScrollTrack,
  type MotionConfig,
  type MotionEffectKey,
  type MotionPose,
  type MotionPoseKey,
  type MotionTransition,
} from './motion'
export { createMotionRuntime, motionRuntimeScript, MOTION_RUNTIME_CSS } from './runtime'
export { createMotionEases } from './helpers'

/** The id the runtime's JS and CSS are deduped under in the publisher maps. */
export const MOTION_RUNTIME_ID = 'instatic.motion'
