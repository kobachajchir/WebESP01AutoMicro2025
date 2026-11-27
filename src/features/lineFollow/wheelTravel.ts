import { wrapAngle } from "./lineTrack";

export type PlanarPose = { x: number; z: number; theta: number };

// The map uses -Z forward. Positive yaw turns to the right and advances the left wheel farther.
export function differentialWheelTravel(previous: PlanarPose, next: PlanarPose, axleWidth: number) {
  const yaw = wrapAngle(next.theta - previous.theta);
  const midpoint = previous.theta + yaw / 2;
  const dx = next.x - previous.x;
  const dz = next.z - previous.z;
  const forward = dx * Math.sin(midpoint) - dz * Math.cos(midpoint);
  return {
    left: forward + yaw * axleWidth / 2,
    right: forward - yaw * axleWidth / 2,
  };
}
