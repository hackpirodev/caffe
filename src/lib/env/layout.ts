// Contratto condiviso per l'ambiente "caffè vintage" intorno al set da V60.
// Unità: cm. y = 0 è il piano del tavolo su cui poggiano bilancia, decanter e bollitore.
// La camera dell'app sta quasi sempre davanti al tavolo (z > 0) e guarda verso -z.
import type * as THREE from 'three';

export interface EnvPart {
  group: THREE.Group;
  update?(dt: number, t: number): void;
}

export const FLOOR_Y = -76;
export const CEILING_Y = 250; // intradosso del soffitto (le capriate pendono sotto)

/** il tavolo del set: piano in cementine, gambe in ghisa tipo macchina da cucire */
export const BREW_TABLE = { cx: 8, cz: -4, w: 104, d: 78, top: 0, thickness: 4 } as const;

/** stanza: muro di fondo, muro sinistro, vetrata a destra */
export const ROOM = {
  xMin: -260, xMax: 210,
  zBack: -175, zFront: 260,
} as const;

/** vetrata con telaio a griglia verde sul muro destro (x = ROOM.xMax) */
export const WINDOW = { x: 210, zMin: -150, zMax: 40, yMin: FLOOR_Y + 20, yMax: 190 } as const;

/** pilastro rivestito di doghe di legno di recupero sul muro di fondo */
export const PILLAR = { xMin: -95, xMax: -10, zFront: -150 } as const;

/** zone libere: niente oggetti qui (ingombro del set e del bollitore in versata) */
export const KEEP_CLEAR = { xMin: -18, xMax: 40, zMin: -22, zMax: 20, yMax: 60 } as const;

/** inquadrature tipiche dell'app (per verificare l'ambiente) */
export const CAMERA_HINTS = {
  app: { pos: [30, 42, 112], target: [8, 14, -2], fov: 48 },
  wide: { pos: [60, 80, 230], target: [0, 40, -60], fov: 55 },
} as const;
