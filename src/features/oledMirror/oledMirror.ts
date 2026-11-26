export const OLED_WIDTH = 128;
export const OLED_HEIGHT = 64;
export const OLED_FRAME_BYTES = OLED_WIDTH * OLED_HEIGHT / 8;
const PART_BYTES = 224;
const PARTS = Math.ceil(OLED_FRAME_BYTES / PART_BYTES);

export type OledFrame = { screenCode: number; generation: number; pixels: Uint8Array };
export type OledMirrorReading = { state: "ready"; frame: OledFrame } |
  { state: "waiting" | "private" };
type RequestPart = (part: number, generation: number) => Promise<unknown>;

function uint32(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff;
}

function parsePart(value: unknown, index: number) {
  if (!value || typeof value !== "object") throw new Error("Respuesta OLED inválida");
  const { status, part, generation, screenCode, pixelsHex } = value as Record<string, unknown>;
  if (!uint32(status) || status > 4 || part !== index ||
      !uint32(generation) || !uint32(screenCode)) {
    throw new Error("Cabecera OLED inválida");
  }
  if (status !== 0) return { status, generation, screenCode };

  const count = Math.min(PART_BYTES, OLED_FRAME_BYTES - index * PART_BYTES);
  if (generation === 0 || typeof pixelsHex !== "string" ||
      pixelsHex.length !== count * 2 || !/^[0-9a-f]+$/i.test(pixelsHex)) {
    throw new Error("Bloque OLED inválido");
  }
  const pixels = new Uint8Array(count);
  for (let i = 0; i < count; i++) pixels[i] = Number.parseInt(pixelsHex.slice(i * 2, i * 2 + 2), 16);
  return { status, generation, screenCode, pixels };
}

export async function readOledFrame(
  requestPart: RequestPart,
  previous?: OledFrame,
): Promise<OledMirrorReading> {
  const head = parsePart(await requestPart(0, previous?.generation ?? 0), 0);
  if (head.status === 2) return { state: "private" };
  if (head.status === 4 && previous?.generation === head.generation &&
      previous.screenCode === head.screenCode) {
    return { state: "ready", frame: previous };
  }
  if (!head.pixels) return { state: "waiting" };

  const pixels = new Uint8Array(OLED_FRAME_BYTES);
  pixels.set(head.pixels);
  for (let index = 1; index < PARTS; index++) {
    const part = parsePart(await requestPart(index, head.generation), index);
    if (part.status === 2) return { state: "private" };
    if (!part.pixels || part.generation !== head.generation || part.screenCode !== head.screenCode) {
      return { state: "waiting" };
    }
    pixels.set(part.pixels, index * PART_BYTES);
  }
  return { state: "ready", frame: { generation: head.generation, screenCode: head.screenCode, pixels } };
}

export function paintOledFrame(packed: Uint8Array, rgba: Uint8ClampedArray): void {
  for (let y = 0; y < OLED_HEIGHT; y++) {
    const page = (y >> 3) * OLED_WIDTH;
    const bit = 1 << (y & 7);
    for (let x = 0; x < OLED_WIDTH; x++) {
      const offset = (y * OLED_WIDTH + x) * 4;
      const color = (packed[page + x] & bit) ? 255 : 0;
      rgba[offset] = rgba[offset + 1] = rgba[offset + 2] = color;
      rgba[offset + 3] = 255;
    }
  }
}
