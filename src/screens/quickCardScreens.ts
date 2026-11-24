/**
 * Tarjetas rapidas del dashboard (AMI-20261124-02, reforma AFR2).
 *
 * Copia Web de FirmwareF4 OledUtils_RenderQuickCard + ui_components.c: mismas
 * coordenadas, inversion, iconos y textos. La F4 informa la tarjeta 1 con
 * 0x010103, la 2 con 0x010104 y las tarjetas 3..8 con 0x010106; si el puente no
 * informa el indice (rawData.card), la Web lo muestra como desconocido en lugar
 * de inventar una tarjeta.
 */
import { clearBox, drawXbm, setInverse, setWhite, textMaxAt } from "./helpers";
import {
  SCREEN_CODE_CORE_MODE_PROMPT,
  SCREEN_CODE_CORE_QUICK_CARDS,
  SCREEN_CODE_CORE_STABILIZE_PROMPT,
} from "./screenCodes";
import type { OledCommand } from "./types";

const UI_HEADER_Y = 2;
const UI_HEADER_H = 16;
const UI_BODY_Y = 19;
const UI_FOOTER_Y = 50;
const TEXT_W = 7;
const SCREEN_W = 128;

export interface QuickCardDef {
  title: string;
  icon: string;
  iconW: number;
  iconH: number;
}

/** Orden estable: es parte del contrato de pantallas (navigation.md). */
export const QUICK_CARDS: readonly QuickCardDef[] = [
  // AMI-20261124-06: Favoritos primero, igual que DashboardQuickAction_t de F4.
  { title: "Favoritos", icon: "Icon_Puzzle_bits", iconW: 16, iconH: 16 },
  { title: "Estabilizar", icon: "Icon_Balance_bits", iconW: 23, iconH: 16 },
  { title: "Modo", icon: "Icon_Refrescar_bits", iconW: 16, iconH: 16 },
  { title: "Motores", icon: "Icon_Motor_bits", iconW: 16, iconH: 16 },
  { title: "Seguir pista", icon: "Icon_Tool_bits", iconW: 16, iconH: 16 },
  { title: "Infrarrojos", icon: "Icon_Sensors_bits", iconW: 14, iconH: 16 },
  { title: "WiFi", icon: "Icon_Wifi_bits", iconW: 19, iconH: 16 },
  { title: "Ajustes", icon: "Icon_Config_bits", iconW: 16, iconH: 16 },
];

export interface QuickCardArgs {
  /** Indice 0..7; undefined si el puente no lo informa. */
  card?: number;
  available?: boolean;
  balanceArmed?: boolean;
  carMode?: string;
  wifiConnected?: boolean;
}

function textWidth(text: string): number {
  return Math.min(SCREEN_W, text.length * TEXT_W);
}

function text(x: number, y: number, value: string): OledCommand[] {
  const room = x < SCREEN_W ? Math.floor((SCREEN_W - x) / TEXT_W) : 0;
  return room > 0 ? textMaxAt(x, y, value, room, "Font7x10") : [];
}

function textCentered(y: number, value: string): OledCommand[] {
  const width = textWidth(value);
  const x = width < SCREEN_W ? Math.floor((SCREEN_W - width) / 2) : 0;
  return textMaxAt(x, y, value, Math.floor(SCREEN_W / TEXT_W), "Font7x10");
}

function invert(x: number, y: number, w: number, h: number): OledCommand[] {
  return [setInverse(), { type: "fillRect", x, y, w, h }, setWhite()];
}

/** UiComp_Header. */
export function headerCommands(def: QuickCardDef | null, title: string, page: number, count: number): OledCommand[] {
  const commands: OledCommand[] = [...clearBox(0, UI_HEADER_Y, SCREEN_W, UI_HEADER_H)];
  let titleX = 4;
  let right = 126;
  if (def) {
    const iconY = UI_HEADER_Y + (def.iconH < UI_HEADER_H ? Math.floor((UI_HEADER_H - def.iconH) / 2) : 0);
    commands.push(...drawXbm(2, iconY, def.iconW, def.iconH, def.icon));
    titleX = 2 + def.iconW + 4;
  }
  if (count > 0) {
    const counter = `${page}/${count}`;
    right = 126 - textWidth(counter);
    commands.push(...textMaxAt(right, UI_HEADER_Y + 3, counter, 7, "Font7x10"));
    right -= 4;
  }
  if (right > titleX) {
    commands.push(...textMaxAt(titleX, UI_HEADER_Y + 3, title, Math.floor((right - titleX) / TEXT_W), "Font7x10"));
  }
  commands.push(...invert(0, UI_HEADER_Y, SCREEN_W, UI_HEADER_H));
  return commands;
}

/** UiComp_Panel: esquinas recortadas de 2 px. */
export function panelCommands(x: number, y: number, w: number, h: number): OledCommand[] {
  const commands: OledCommand[] = [setWhite()];
  for (let r = 0; r < h; r++) {
    const edge = Math.min(r, h - 1 - r);
    const inset = edge < 2 ? 2 - edge : 0;
    if (r === 0 || r === h - 1) {
      commands.push({ type: "fillRect", x: x + inset, y: y + r, w: w - 2 * inset, h: 1 });
    } else {
      commands.push({ type: "drawPixel", x: x + inset, y: y + r }, { type: "drawPixel", x: x + w - inset - 1, y: y + r });
    }
  }
  return commands;
}

/** UiComp_FooterNav: encoder + etiqueta a la izquierda; boton de usuario + etiqueta a la derecha. */
export function footerNavCommands(leftLabel: string, rightLabel: string): OledCommand[] {
  const rightWidth = 17 + textWidth(rightLabel);
  const rightX = rightWidth < 126 ? 126 - rightWidth : 0;
  return [
    ...drawXbm(2, UI_FOOTER_Y, 13, 13, "Icon_Encoder_bits"),
    ...text(17, UI_FOOTER_Y + 2, leftLabel),
    ...drawXbm(rightX, UI_FOOTER_Y - 2, 15, 16, "Icon_UserBtn_bits"),
    ...text(rightX + 17, UI_FOOTER_Y + 2, rightLabel),
  ];
}

export function quickCardIndexForScreen(screenCode: number, reported?: number): number | undefined {
  if (screenCode === SCREEN_CODE_CORE_STABILIZE_PROMPT) return 1;
  if (screenCode === SCREEN_CODE_CORE_MODE_PROMPT) return 2;
  if (screenCode === SCREEN_CODE_CORE_QUICK_CARDS && reported != null && reported >= 0 && reported < QUICK_CARDS.length
      && reported !== 1 && reported !== 2) {
    return Math.trunc(reported);
  }
  return undefined;
}

export function buildQuickCardCommands(args: QuickCardArgs): OledCommand[] {
  const index = args.card;
  const def = index != null ? QUICK_CARDS[index] ?? null : null;
  const commands: OledCommand[] = [{ type: "clear" }, setWhite()];
  commands.push(...headerCommands(def, def ? def.title : "Tarjetas", index != null ? index + 1 : 0, index != null ? QUICK_CARDS.length : 0));
  commands.push(...panelCommands(0, UI_BODY_Y, 128, 29));

  let state = "--";
  let action = "Entrar";
  switch (index) {
    case 0: state = "ACCESOS PROPIOS"; break;
    case 1:
      state = args.balanceArmed == null ? "--" : args.balanceArmed ? "BALANCE ACTIVO" : "BALANCE APAGADO";
      action = args.balanceArmed ? "Detener" : "Activar";
      break;
    case 2:
      state = args.carMode ?? "--";
      action = "Cambiar";
      break;
    case 3: state = "PRUEBAS Y CALIB."; break;
    case 4: state = "MODO FOLLOW"; break;
    case 5: state = "LECTURA IR"; break;
    case 6: state = args.wifiConnected == null ? "--" : args.wifiConnected ? "CONECTADO" : "SIN CONEXION"; break;
    case 7: state = "CONFIGURACION"; break;
    default: state = "SIN INDICE"; action = "Ver en el auto"; break;
  }
  const available = index != null && args.available !== false;
  if (index != null && args.available === false) action = "No disponible";

  commands.push(...textCentered(UI_BODY_Y + 3, state), ...textCentered(UI_BODY_Y + 16, action));
  if (available) commands.push(...invert(3, UI_BODY_Y + 14, 122, 13));
  commands.push(...footerNavCommands("Girar", "Volver"));
  return commands;
}

/**
 * Indicador de pulsacion mantenida del encoder (AMI-20261124-05). Copia de
 * FirmwareF4 UiComp_HoldRing y de AFR2-20261124-06: 16 puntos sobre un circulo
 * real de radio 10 en (115,51), disco borrado de radio 12, icono 13x13 nativo
 * y cruz de 3x3 por punto alcanzado. progress 0..16.
 */
const HOLD_RING: ReadonlyArray<readonly [number, number]> = [
  [0, -10], [4, -9], [7, -7], [9, -4], [10, 0], [9, 4], [7, 7], [4, 9],
  [0, 10], [-4, 9], [-7, 7], [-9, 4], [-10, 0], [-9, -4], [-7, -7], [-4, -9],
];

export function holdRingCommands(progress: number): OledCommand[] {
  const cx = 115;
  const cy = 51;
  const filled = Math.max(0, Math.min(16, Math.trunc(progress)));
  const commands: OledCommand[] = [];
  for (let dy = -12; dy <= 12; dy++) {
    let dx = 0;
    while ((dx + 1) * (dx + 1) + dy * dy <= 144) dx++;
    commands.push(...clearBox(cx - dx, cy + dy, 2 * dx + 1, 1));
  }
  commands.push(...drawXbm(cx - 6, cy - 6, 13, 13, "Icon_EncoderLong_bits"), setWhite());
  HOLD_RING.forEach(([x, y], i) => {
    commands.push({ type: "drawPixel", x: cx + x, y: cy + y });
    if (i < filled) {
      commands.push(
        { type: "fillRect", x: cx + x - 1, y: cy + y, w: 3, h: 1 },
        { type: "fillRect", x: cx + x, y: cy + y - 1, w: 1, h: 3 },
      );
    }
  });
  return commands;
}
