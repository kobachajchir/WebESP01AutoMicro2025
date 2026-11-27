import * as codes from "../../screens/screenCodes";
import { SCREEN_META_BY_CODE } from "../../types/ScreenTypes";
import { buildMenuScreenCommands } from "../../screens/menuScreens";
import { QUICK_CARDS } from "../../screens/quickCardScreens";
import { resolveOledScreen } from "../../screens/screenRenderRegistry";
import firmwareMenus from "./firmwareMenus";

const codeMap = codes as Record<string, unknown>;
const codeFor = (symbol: string) => Number(codeMap["SCREEN_CODE_" + symbol] ?? 0);
type FirmwareRow = readonly [string, string, string, string, string, string, string];
type FirmwareMenu = readonly [string, string, readonly FirmwareRow[]];
const menus: Record<string, FirmwareMenu> = firmwareMenus;

const actionsWithoutScreen = new Set(["CONNECTIVITY_WIFI_RETRY", "SETTINGS_PREFS_WIFI_AP_FALLBACK", "LINE_FOLLOW"]);
const names: Record<string, string> = {
  CORE_STARTUP: "Arranque", CORE_STABILIZE_PROMPT: "Rápidas · Estabilizar",
  CORE_MODE_PROMPT: "Rápidas · Modo", CORE_QUICK_CARDS: "Tarjetas rápidas",
  CORE_FAVORITES: "Favoritos",
};
const families = ["Inicio", "Conectividad", "Sensores y pista", "Motores y balance", "Configuración", "OLED Canvas", "Servicio", "Permisos", "Teclados"];

export const library = Array.from(new Map(
  Object.entries(codes).filter(([key, value]) => key.startsWith("SCREEN_CODE_") &&
    typeof value === "number" && value > 0 && !actionsWithoutScreen.has(key.slice(12)))
    .map(([key, value]) => {
      const code = value as number;
      const name = key.slice(12);
      const title = names[name] ?? SCREEN_META_BY_CODE[code]?.title ?? name.toLowerCase().replaceAll("_", " ");
      return [code, { code, title, family: families[(code >>> 16) - 1] ?? "Otras pantallas", name }] as const;
    }),
).values()).sort((a, b) => a.code - b.code);

const modes = ["IDLE", "FOLLOW", "TEST", "GOTO"] as const;
type Network = "sta" | "ap" | "disconnected";
type ScanOutcome = "networks" | "empty" | "failed";
const scanSsids = ["AutoMicro Demo", "Taller Demo", "Aula Demo"];
export type Gesture = "left" | "right" | "encoder" | "encoder-long" | "user" | "user-long";
type Page = { code: number; menu?: string; index: number; first: number; card?: number; confirm?: 1 | 2; yes?: boolean; ssid?: string };
type Favorite = { menu: string; item: number };
export type SimulatorState = {
  page: Page; history: Page[]; favorites: Favorite[]; mode: typeof modes[number];
  pendingMode: number | null; network: Network; scan: ScanOutcome; balance: boolean; notice: string;
};
type Action = { gesture: Gesture } | { network: Network } | { scan: ScanOutcome } | { completeScan: true } | { restart: true };
type Row = { id: number; label: string; code: number; iconRef?: string; submenu?: string; back: boolean; action: string; favorite?: Favorite };
const createPage = (code: number, extra: Partial<Page> = {}): Page => ({ code, index: 0, first: 0, ...extra });
const dashboard = () => createPage(codes.SCREEN_CODE_CORE_DASHBOARD);
const steps: Partial<Record<string, string>> = {
  MenuAction_Motors: "submenuMotors", MenuAction_EnterIr: "submenuSensorsIr",
  MenuAction_EnterWifiAp: "submenu1",
};

function openMenu(menu: string): Page {
  return createPage(menu === "favorites" ? codes.SCREEN_CODE_CORE_FAVORITES : codeFor(menus[menu][1]), { menu });
}

export function initialSimulator(): SimulatorState {
  return { page: dashboard(), history: [], favorites: [], mode: "IDLE", pendingMode: null, network: "sta", scan: "networks", balance: false, notice: "" };
}

function visibleInScenario(guard: string, sim: SimulatorState): boolean {
  switch (guard) {
    case "IsTestModeVisible": return sim.mode === "TEST";
    case "IsFollowModeVisible": return sim.mode === "FOLLOW";
    case "MotorCalibrationVisible": return sim.mode === "IDLE" || sim.mode === "GOTO";
    case "IsWifiWebStaVisible": return sim.network !== "ap";
    case "IsWifiRetryVisible": return sim.network === "disconnected";
    case "IsAtModeToggleVisible":
    case "IsAtWifiSearchVisible":
    case "IsEspNotifWatchdogLimitVisible":
    case "IsScreenLockTimeoutVisible":
    case "IsUsbInstallerAvailable":
    case "IsWifiApPasswordProtectedVisible": return false;
    default: return true;
  }
}

function describeRow(row: FirmwareRow, id: number, sim: SimulatorState, menu: string): Row {
  const [label, symbol, submenu, icon, , action, labelFunction] = row;
  const dynamic: Record<string, string> = {
    WifiConnectionToggle: sim.network === "disconnected" ? "Conectar WiFi" : "Desconectar WiFi",
    WebModeToggle: sim.network === "ap" ? "Pasar a modo RED" : "Pasar a modo AP",
    Stabilization: sim.balance ? "PID: Activado" : "PID: Desactivado",
  };
  return {
    id, label: dynamic[labelFunction] ?? label, code: codeFor(symbol),
    iconRef: icon || undefined, submenu: submenu || steps[action],
    back: action.endsWith("Back") || action === "MenuSys_GoBack_Wrapper" || label === "Volver",
    action, favorite: { menu, item: id },
  };
}

export function menuRows(sim: SimulatorState): Row[] {
  const menu = sim.page.menu;
  if (!menu) return [];
  if (menu === "scanResults") {
    const ssids = sim.scan === "networks" ? scanSsids : [];
    return [
      ...ssids.map((label, id) => ({ id, label, code: codes.SCREEN_CODE_CONNECTIVITY_WIFI_DETAILS, iconRef: "Icon_Wifi_bits", back: false, action: "networkDetail" })),
      { id: ssids.length, label: "Actualizar", code: codes.SCREEN_CODE_CONNECTIVITY_WIFI_SEARCHING, iconRef: "Icon_Refrescar_bits", back: false, action: "rescan" },
      { id: ssids.length + 1, label: "Volver", code: codes.SCREEN_CODE_CONNECTIVITY_WIFI_MENU, iconRef: "Icon_Volver_bits", back: true, action: "" },
    ];
  }
  if (menu === "favorites") {
    return [
      ...sim.favorites.map((fav, index) => ({
        ...describeRow(menus[fav.menu][2][fav.item], fav.item, sim, fav.menu), id: index,
      })),
      { id: sim.favorites.length, label: "Volver", code: codes.SCREEN_CODE_CORE_DASHBOARD, iconRef: "Icon_Volver_bits", action: "", back: true },
    ];
  }
  return menus[menu][2].flatMap((row, index) =>
    visibleInScenario(row[4], sim) ? [describeRow(row, index, sim, menu)] : []);
}

const visibleCount = (page: Page) => page.menu === "favorites" ? 2 : 3;
const wrap = (index: number, count: number) => (index + count) % count;
const clamp = (index: number, max: number) => Math.max(0, Math.min(max, index));

function back(sim: SimulatorState): SimulatorState {
  return { ...sim, page: sim.history.at(-1) ?? dashboard(), history: sim.history.slice(0, -1), notice: "" };
}

function enter(sim: SimulatorState, page: Page): SimulatorState {
  return { ...sim, page, history: [...sim.history, sim.page], notice: "" };
}

function rotate(sim: SimulatorState, step: -1 | 1): SimulatorState {
  const page = sim.page;
  if (page.confirm) return { ...sim, page: { ...page, yes: !page.yes } };
  if (page.card != null) return { ...sim, page: cardPage(clamp(page.card + step, QUICK_CARDS.length - 1)) };
  if (page.code === codes.SCREEN_CODE_CORE_DASHBOARD || page.code === codes.SCREEN_CODE_CORE_MODE_CHANGE) {
    return { ...sim, pendingMode: wrap((sim.pendingMode ?? modes.indexOf(sim.mode)) + step, modes.length),
      page: createPage(codes.SCREEN_CODE_CORE_MODE_CHANGE) };
  }
  const count = menuRows(sim).length;
  if (!count) return sim;
  const index = wrap(page.index + step, count);
  const rows = visibleCount(page);
  const first = clamp(Math.min(index, Math.max(page.first, index - rows + 1)), Math.max(0, count - rows));
  return { ...sim, page: { ...page, index, first }, notice: "" };
}

function cardPage(card: number): Page {
  return createPage(card === 1 ? codes.SCREEN_CODE_CORE_STABILIZE_PROMPT :
    card === 2 ? codes.SCREEN_CODE_CORE_MODE_PROMPT : codes.SCREEN_CODE_CORE_QUICK_CARDS, { card });
}

function openCardAction(sim: SimulatorState, card: number): SimulatorState {
  if (card === 1) return { ...sim, balance: !sim.balance, notice: "Cambio de balance simulado." };
  if (card === 2) return { ...sim, page: createPage(codes.SCREEN_CODE_CORE_MODE_CHANGE), pendingMode: modes.indexOf(sim.mode), history: [] };
  if (card === 0) return { ...sim, page: openMenu("favorites"), history: [dashboard()], notice: "" };
  const codesForCards = ["MOTOR_MENU", "LINE_FOLLOW", "SENSORS_IR_MENU", "CONNECTIVITY_WIFI_MENU", "SETTINGS_PREFS_MENU"];
  const main = { ...sim, page: openMenu("mainMenu"), history: [dashboard()] };
  const row = menuRows(main).find(entry => entry.code === codeFor(codesForCards[card - 3]));
  return row ? activate({ ...main, page: { ...main.page, index: menuRows(main).indexOf(row) } }, row) :
    { ...sim, notice: "Tarjeta no disponible en este modo." };
}

function activate(sim: SimulatorState, row: Row): SimulatorState {
  if (row.back) return back(sim);
  if (row.submenu) return enter(sim, openMenu(row.submenu));
  if (row.action === "rescan") return { ...sim, page: createPage(row.code), notice: "" };
  if (row.action === "networkDetail") return enter(sim, createPage(row.code, { ssid: row.label }));
  if (row.code === codes.SCREEN_CODE_SETTINGS_SYSTEM_BOOTLOADER_CONFIRM) {
    return enter(sim, createPage(row.code, { confirm: row.action.includes("BootST") ? 2 : 1, yes: false }));
  }
  if (row.action === "MenuAction_WifiConnectionToggle") {
    return { ...sim, network: sim.network === "disconnected" ? "sta" : "disconnected", notice: "Cambio WiFi simulado." };
  }
  if (row.action === "MenuAction_ToggleStabilization") {
    return { ...sim, balance: !sim.balance, notice: "Cambio de balance simulado." };
  }
  if (!row.code || row.code === sim.page.code || !library.some(entry => entry.code === row.code)) {
    return { ...sim, notice: "Acción de equipo. El simulador muestra el recorrido local." };
  }
  return enter(sim, createPage(row.code));
}

function favorite(sim: SimulatorState, row: Row | undefined): SimulatorState {
  const target = row?.favorite;
  if (!target || row.back || !row.code) return sim;
  const exists = sim.favorites.some(item => item.menu === target.menu && item.item === target.item);
  if (!exists && sim.favorites.length >= 3) return { ...sim, notice: "Favoritos completo." };
  const favorites = exists
    ? sim.favorites.filter(item => item.menu !== target.menu || item.item !== target.item)
    : [...sim.favorites, target];
  const page = sim.page.menu === "favorites"
    ? { ...sim.page, index: clamp(sim.page.index, favorites.length), first: clamp(sim.page.first, Math.max(0, favorites.length - 1)) }
    : sim.page;
  return { ...sim, page, favorites, notice: exists ? "Favorito quitado." : "Favorito agregado." };
}

export function simulate(sim: SimulatorState, action: Action): SimulatorState {
  if ("restart" in action) return initialSimulator();
  if ("scan" in action) return { ...sim, scan: action.scan };
  if ("completeScan" in action) {
    if (sim.page.code !== codes.SCREEN_CODE_CONNECTIVITY_WIFI_SEARCHING) return sim;
    if (sim.scan === "failed") return { ...back(sim), notice: "Falló la búsqueda simulada." };
    return { ...sim, page: createPage(codes.SCREEN_CODE_CONNECTIVITY_WIFI_RESULTS, { menu: "scanResults" }),
      notice: sim.scan === "empty" ? "Sin redes en este escenario." : "" };
  }
  if ("network" in action) return { ...sim, network: action.network, page: dashboard(), history: [], pendingMode: null, notice: "" };
  const { gesture } = action;
  const page = sim.page;
  const row = menuRows(sim)[page.index];
  if (gesture === "left" || gesture === "right") return rotate(sim, gesture === "left" ? -1 : 1);
  if (page.confirm) {
    if (gesture !== "encoder") return { ...sim, notice: "Elegí Sí o No con el encoder." };
    return { ...back(sim), notice: page.yes ? "Reinicio simulado." : "Reinicio cancelado." };
  }
  if (page.code === codes.SCREEN_CODE_CORE_DASHBOARD || page.code === codes.SCREEN_CODE_CORE_MODE_CHANGE) {
    if (gesture === "user") return { ...enter({ ...sim, page: dashboard() }, openMenu("mainMenu")), pendingMode: null };
    if (gesture === "user-long") return { ...sim, page: dashboard(), pendingMode: null };
    if (gesture === "encoder" && sim.pendingMode != null) {
      return { ...sim, page: dashboard(), pendingMode: null, mode: modes[sim.pendingMode], notice: "" };
    }
    return { ...enter({ ...sim, page: dashboard() }, cardPage(gesture === "encoder-long" ? 0 : 1)), pendingMode: null };
  }
  if (page.card != null) return gesture === "encoder" ? openCardAction(sim, page.card) : back(sim);
  if (page.code === codes.SCREEN_CODE_CONNECTIVITY_WIFI_SEARCHING) {
    return gesture === "encoder" || gesture === "user-long"
      ? { ...back(sim), notice: "Búsqueda cancelada." } : sim;
  }
  if (page.menu === "scanResults") {
    if (gesture === "encoder-long") return back(sim);
    if (gesture === "user") return { ...sim, page: dashboard(), history: [], notice: "" };
  }
  if (gesture === "user") return back(sim);
  if (gesture === "user-long") return page.menu ? sim : { ...sim, page: dashboard(), history: [], notice: "" };
  if (gesture === "encoder-long") return page.menu ? favorite(sim, row) : sim;
  return row ? activate(sim, row) : sim;
}

export function previewLibrary(code: number, card?: number) {
  return resolveOledScreen({ screenCode: code, rawData: { card } });
}

export function previewSimulator(sim: SimulatorState) {
  const { page } = sim;
  if (page.menu === "scanResults") return resolveOledScreen({ screenCode: page.code, rawData: {
    networkSsids: sim.scan === "networks" ? scanSsids : [], selectedIndex: page.index, firstVisibleIndex: page.first,
  } });
  if (page.menu) {
    const title = page.menu === "favorites" ? "Favoritos" : menus[page.menu][0];
    return { title, description: "", commands: buildMenuScreenCommands({
      screenCode: page.code, title, items: menuRows(sim), selectedIndex: page.index,
      firstVisibleIndex: page.first, visibleCount: visibleCount(page),
    }) };
  }
  return resolveOledScreen({ screenCode: page.code, rawData: {
    carMode: sim.mode, mode: modes[sim.pendingMode ?? modes.indexOf(sim.mode)], card: page.card,
    balanceArmed: sim.balance, espPresent: true, backend: "WEB", wifiConnected: sim.network === "sta",
    connection: sim.network, state: sim.network,
    confirmTarget: page.confirm, confirmYes: page.yes, ssid: page.ssid,
  } });
}
