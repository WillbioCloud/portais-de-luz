// Utilitários matemáticos e amortecimento suave (estilo Sky: Children of the Light)

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Interpolação independente de framerate (exponential decay)
 */
export function damp(current, target, lambda, dt) {
  return lerp(current, target, 1 - Math.exp(-lambda * dt));
}

/**
 * Diferença angular mais curta em radianos [-PI, PI]
 */
export function shortestAngleDiff(from, to) {
  let diff = ((to - from + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

/**
 * Amortecimento suave de ângulo independente de framerate
 */
export function dampAngle(current, target, lambda, dt) {
  const diff = shortestAngleDiff(current, target);
  return current + diff * (1 - Math.exp(-lambda * dt));
}

export function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Mola criticamente amortecida (critically damped spring) para câmera e animações
 */
export function springDamp(current, target, velocityRef, smoothTime, dt, maxSpeed = Infinity) {
  const safeSmooth = Math.max(0.0001, smoothTime);
  const omega = 2 / safeSmooth;
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);

  let change = current - target;
  const originalTarget = target;
  const maxChange = maxSpeed * safeSmooth;
  change = clamp(change, -maxChange, maxChange);
  const adjustedTarget = current - change;

  const temp = (velocityRef.value + omega * change) * dt;
  velocityRef.value = (velocityRef.value - omega * temp) * exp;

  let output = adjustedTarget + (change + temp) * exp;
  if ((originalTarget - current > 0) === (output > originalTarget)) {
    output = originalTarget;
    velocityRef.value = (output - originalTarget) / Math.max(dt, 0.0001);
  }
  return output;
}
