/**
 * Reconstruccion continua de la pista del seguidor (AMI-20261124-08).
 *
 * Adaptado de AutoFinalRobo2 `lineTrack.ts` (AFR2-20261123-01). Alli cada
 * lectura de 5 sensores se ubicaba en el piso con la pose del auto; aqui la
 * F4 ya informa el error lateral en mm y TrackFollowerSection lo ubica en el
 * plano (x, z en metros). Esta funcion toma esos puntos y produce:
 *  - tramos continuos (corte donde se perdio la linea, por segmentId),
 *  - suavizado: media movil ponderada de 5 puntos (quita el escalon de los
 *    tres sensores) y dos pasadas de Chaikin (curva continua),
 *  - rumbo y curvatura (1/m) del tramo reciente,
 *  - el tramo proyectado delante con esa curvatura.
 */

export interface TrackSample {
  x: number;
  z: number;
  segmentId: number;
}

export interface TrackShape {
  /** Tramos suavizados en el plano x/z (m). */
  segments: Array<Array<[number, number]>>;
  /** Curvatura del tramo reciente (1/m). Plano x/z de three.js visto desde arriba
   * con el avance hacia -z: + = dobla a la derecha, - = a la izquierda. */
  curvature: number | null;
  /** Rumbo del ultimo tramo (rad, atan2(dz, dx)). */
  heading: number | null;
  /** Tramo proyectado desde el ultimo punto. */
  ahead: Array<[number, number]>;
}

const CURVATURE_SPAN_M = 0.09;
const AHEAD_M = 0.16;
const MAX_CURVATURE = 1 / 0.12; // radio minimo 12 cm

export const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

function smooth(raw: Array<[number, number]>): Array<[number, number]> {
  if (raw.length < 3) return raw;
  const averaged = raw.map((_, index) => {
    let sx = 0;
    let sz = 0;
    let weight = 0;
    for (let k = -2; k <= 2; k++) {
      const j = index + k;
      if (j < 0 || j >= raw.length) continue;
      const w = 3 - Math.abs(k);
      sx += raw[j][0] * w;
      sz += raw[j][1] * w;
      weight += w;
    }
    return [sx / weight, sz / weight] as [number, number];
  });
  // Los extremos quedan donde se midieron: el ultimo punto es la lectura mas fresca.
  averaged[0] = raw[0];
  averaged[averaged.length - 1] = raw[raw.length - 1];
  let out = averaged;
  for (let pass = 0; pass < 2; pass++) {
    const next: Array<[number, number]> = [out[0]];
    for (let i = 0; i < out.length - 1; i++) {
      const [ax, az] = out[i];
      const [bx, bz] = out[i + 1];
      next.push([ax * 0.75 + bx * 0.25, az * 0.75 + bz * 0.25], [ax * 0.25 + bx * 0.75, az * 0.25 + bz * 0.75]);
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return out;
}

export function shapeTrack(points: readonly TrackSample[]): TrackShape {
  const raws: Array<Array<[number, number]>> = [];
  let currentSegment: number | null = null;
  for (const point of points) {
    if (point.segmentId !== currentSegment || !raws.length) {
      raws.push([]);
      currentSegment = point.segmentId;
    }
    raws[raws.length - 1].push([point.x, point.z]);
  }
  const segments = raws.map(smooth);
  const tail = segments[segments.length - 1] ?? [];
  let curvature: number | null = null;
  let heading: number | null = null;
  if (tail.length >= 2) {
    let length = 0;
    let i = tail.length - 1;
    while (i > 0 && length < CURVATURE_SPAN_M) {
      length += Math.hypot(tail[i][0] - tail[i - 1][0], tail[i][1] - tail[i - 1][1]);
      i--;
    }
    const span = tail.slice(i);
    const direction = (a: [number, number], b: [number, number]) => Math.atan2(b[1] - a[1], b[0] - a[0]);
    const mid = Math.floor(span.length / 2);
    if (span.length >= 4 && length >= 0.02) {
      const h1 = direction(span[0], span[mid]);
      const h2 = direction(span[mid], span[span.length - 1]);
      heading = h2;
      curvature = length >= CURVATURE_SPAN_M * 0.6 ? wrapAngle(h2 - h1) / (length / 2) : null;
    } else {
      heading = direction(span[0], span[span.length - 1]);
    }
  }
  const ahead: Array<[number, number]> = [];
  if (heading !== null && curvature !== null) {
    let [x, z] = tail[tail.length - 1];
    let theta = heading;
    ahead.push([x, z]);
    const k = Math.max(-MAX_CURVATURE, Math.min(MAX_CURVATURE, curvature));
    const step = 0.008;
    for (let s = step; s <= AHEAD_M; s += step) {
      theta += k * step;
      x += step * Math.cos(theta);
      z += step * Math.sin(theta);
      ahead.push([x, z]);
    }
  }
  return { segments, curvature, heading, ahead };
}

/** Texto corto de la curva estimada. */
export function curvatureText(curvature: number | null): string {
  if (curvature === null) return "Curva: midiendo...";
  if (Math.abs(curvature) < 1 / 3) return "Recta";
  const radiusCm = Math.round(100 / Math.abs(curvature));
  return `Curva ${curvature > 0 ? "derecha" : "izquierda"} · radio ${radiusCm} cm`;
}
