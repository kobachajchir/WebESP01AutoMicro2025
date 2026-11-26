import { clear, clearBox, drawFrame, drawXbm, setInverse, setWhite, textAt, textMaxAt } from "./helpers";
import { headerCommands } from "./quickCardScreens";
import {
  SCREEN_CODE_CONNECTIVITY_ESP_MENU,
  SCREEN_CODE_CONNECTIVITY_WIFI_MENU,
  SCREEN_CODE_CONNECTIVITY_WIFI_RESULTS,
  SCREEN_CODE_CONNECTIVITY_WIFI_SEARCHING,
  SCREEN_CODE_CONNECTIVITY_WIFI_STATUS,
  SCREEN_CODE_CORE_DASHBOARD,
  SCREEN_CODE_CORE_MAIN_MENU,
  SCREEN_CODE_SENSORS_DISPLAY_MENU,
  SCREEN_CODE_SENSORS_IR_VALUES,
  SCREEN_CODE_SENSORS_MENU,
  SCREEN_CODE_SENSORS_MPU_VALUES,
  SCREEN_CODE_MOTOR_TEST,
  SCREEN_CODE_SETTINGS_ABOUT_PROJECT,
  SCREEN_CODE_SETTINGS_MENU,
  SCREEN_CODE_CONNECTIVITY_ESP_CHECKING,
  SCREEN_CODE_CONNECTIVITY_ESP_FIRMWARE_REQUEST,
  SCREEN_CODE_CONNECTIVITY_ESP_RESET_SENT,
} from "./screenCodes";
import type { MenuScreenItem, OledCommand, ScreenCode } from "./types";
import { resolveVisibleMenuWindow } from "../protocol/screenMenuState";

export interface MenuScreenArgs {
  screenCode: ScreenCode;
  items: MenuScreenItem[];
  selectedIndex?: number;
  firstVisibleIndex?: number;
  visibleCount?: number;
  /** Nombre del SubMenu F4 para la cabecera (AMI-20261124-02). */
  title?: string;
}

const MENU_VISIBLE_ITEMS = 3;
/* AMI-20261124-02: filas de 15 px bajo la cabecera invertida (F4 MENU_ITEM_Y0/SPACING). */
const MENU_ITEM_Y0 = 18;
const MENU_ITEM_SPACING = 15;
const MENU_MARKER_X = 120;

/** Titulos de cabecera: SubMenu.name de FirmwareF4 menu_definition.c. */
const MENU_TITLES: Record<number, string> = {
  [SCREEN_CODE_CORE_MAIN_MENU]: "Principal",
  [SCREEN_CODE_CONNECTIVITY_WIFI_MENU]: "Wifi",
  [SCREEN_CODE_CONNECTIVITY_ESP_MENU]: "Enlace ESP",
  [SCREEN_CODE_SENSORS_MENU]: "Testeo",
  [SCREEN_CODE_SETTINGS_MENU]: "Configuracion",
};
const MENU_CURSOR_BITMAP = "image_cursor_black_bits";

function visibleItems(items: MenuScreenItem[]): Array<MenuScreenItem & { sourceIndex: number }> {
  return items
    .map((item, sourceIndex) => ({ ...item, sourceIndex }))
    .filter((item) => item.visible !== false);
}

function menuIconSize(iconRef?: string): { width: number; height: number } {
  if (iconRef === "Icon_Wifi_bits") return { width: 19, height: 16 };
  if (iconRef === "Icon_Sensors_bits") return { width: 14, height: 16 };
  if (iconRef === "Icon_Encoder_bits") return { width: 13, height: 13 };
  if (iconRef === "Icon_Smartphone_bits") return { width: 9, height: 16 };
  if (iconRef === "Icon_Balance_bits") return { width: 23, height: 17 };
  return { width: 16, height: 16 };
}

/** Copia de FirmwareF4 OledUtils_DrawItem (AMI-20261124-02): fila invertida al estilo AFR2. */
export function buildMenuItemCommands(item: MenuScreenItem, y: number, selected: boolean): OledCommand[] {
  const rowH = MENU_ITEM_SPACING;
  const commands: OledCommand[] = [...clearBox(0, y, 128, rowH)];
  let textX = 6;

  if (item.iconRef) {
    const icon = menuIconSize(item.iconRef);
    const drawH = Math.min(icon.height, rowH);
    const iconY = y + (rowH > drawH ? Math.floor((rowH - drawH) / 2) : 0);
    commands.push(...drawXbm(3, iconY, icon.width, drawH, item.iconRef));
    textX = 3 + icon.width + 4;
  }

  const maxChars = Math.floor((MENU_MARKER_X - 2 - textX) / 7);
  commands.push(...textMaxAt(textX, y + 3, item.label, maxChars, "Font7x10"));

  if (selected) {
    commands.push(...textAt(MENU_MARKER_X, y + 3, ">", "Font7x10"));
    commands.push(setInverse(), { type: "fillRect", x: 0, y, w: 128, h: rowH }, setWhite());
  }

  return commands;
}

export function buildMenuScreenCommands(args: MenuScreenArgs): OledCommand[] {
  const menuItems = visibleItems(args.items);
  const selectedVisibleIndex = args.selectedIndex ?? -1;
  const rowCount = Math.max(1, Math.min(MENU_VISIBLE_ITEMS, args.visibleCount ?? MENU_VISIBLE_ITEMS));
  const { firstVisibleIndex } = resolveVisibleMenuWindow(
    args.selectedIndex,
    menuItems.length,
    args.firstVisibleIndex,
    rowCount,
  );
  const commands: OledCommand[] = [clear()];
  const title = args.title ?? MENU_TITLES[args.screenCode] ?? "Menu";
  const position = selectedVisibleIndex >= 0 && selectedVisibleIndex < menuItems.length ? selectedVisibleIndex + 1 : 0;
  commands.push(...headerCommands(null, title, position, menuItems.length));

  for (let slot = 0; slot < rowCount; slot++) {
    const item = menuItems[firstVisibleIndex + slot];
    if (!item) break;

    const y = MENU_ITEM_Y0 + slot * MENU_ITEM_SPACING;
    commands.push(
      ...buildMenuItemCommands(
        item,
        y,
        firstVisibleIndex + slot === selectedVisibleIndex,
      ),
    );
  }

  return commands;
}

export const mainMenuItems: MenuScreenItem[] = [
  { label: "WiFi", iconRef: "Icon_Wifi_bits", screenCode: SCREEN_CODE_CONNECTIVITY_WIFI_MENU },
  { label: "Testeo", iconRef: "Icon_Sensors_bits", screenCode: SCREEN_CODE_SENSORS_MENU },
  { label: "Balance", iconRef: "Icon_Tool_bits" },
  { label: "Motores", iconRef: "Icon_Tool_bits", screenCode: SCREEN_CODE_MOTOR_TEST },
  { label: "Config.", iconRef: "Icon_Config_bits", screenCode: SCREEN_CODE_SETTINGS_MENU },
  { label: "Volver", iconRef: "Icon_Volver_bits", screenCode: SCREEN_CODE_CORE_DASHBOARD },
];

export const wifiMenuItems: MenuScreenItem[] = [
  { label: "Info AP", iconRef: "Icon_Info_bits", screenCode: SCREEN_CODE_CONNECTIVITY_WIFI_STATUS },
  { label: "Buscar APs", iconRef: "Icon_Refrescar_bits", screenCode: SCREEN_CODE_CONNECTIVITY_WIFI_SEARCHING },
  { label: "Modo RED / AP", iconRef: "Icon_Refrescar_bits" },
  { label: "Conexion ESP", iconRef: "Icon_Link_bits", screenCode: SCREEN_CODE_CONNECTIVITY_ESP_MENU },
  { label: "Volver", iconRef: "Icon_Volver_bits", screenCode: SCREEN_CODE_CORE_MAIN_MENU },
];

export const espMenuItems: MenuScreenItem[] = [
  { label: "Chk Conexion", iconRef: "Icon_Link_bits", screenCode: SCREEN_CODE_CONNECTIVITY_ESP_CHECKING },
  { label: "Firmware", iconRef: "Icon_Info_bits", screenCode: SCREEN_CODE_CONNECTIVITY_ESP_FIRMWARE_REQUEST },
  { label: "Reset ESP", iconRef: "Icon_Refrescar_bits", screenCode: SCREEN_CODE_CONNECTIVITY_ESP_RESET_SENT },
  { label: "Volver", iconRef: "Icon_Volver_bits", screenCode: SCREEN_CODE_CORE_MAIN_MENU },
];

export const sensorsMenuItems: MenuScreenItem[] = [
  { label: "Infrarrojos", iconRef: "Icon_Tool_bits", screenCode: SCREEN_CODE_SENSORS_IR_VALUES },
  { label: "MPU", iconRef: "Icon_Tool_bits", screenCode: SCREEN_CODE_SENSORS_MPU_VALUES },
  { label: "Pantalla", iconRef: "Icon_Info_bits", screenCode: SCREEN_CODE_SENSORS_DISPLAY_MENU },
  { label: "UNER Router", iconRef: "Icon_Link_bits" },
  { label: "Volver", iconRef: "Icon_Volver_bits", screenCode: SCREEN_CODE_CORE_MAIN_MENU },
];

export const settingsMenuItems: MenuScreenItem[] = [
  { label: "Preferencias", iconRef: "Icon_Prefs_bits" },
  { label: "Acerca de", iconRef: "Icon_Info_bits", screenCode: SCREEN_CODE_SETTINGS_ABOUT_PROJECT },
  { label: "Volver", iconRef: "Icon_Volver_bits", screenCode: SCREEN_CODE_CORE_MAIN_MENU },
];

export const screen010201MainMenuCode = SCREEN_CODE_CORE_MAIN_MENU;

export function buildScreen010201MainMenuCommands(args: { selectedIndex?: number; firstVisibleIndex?: number; sensoresVisible?: boolean } = {}): OledCommand[] {
  const items = mainMenuItems.map((item) =>
    item.label === "Testeo" || item.label === "Motores"
      ? { ...item, visible: args.sensoresVisible ?? false }
      : item,
  );

  return buildMenuScreenCommands({
    screenCode: SCREEN_CODE_CORE_MAIN_MENU,
    items,
    selectedIndex: args.selectedIndex,
    firstVisibleIndex: args.firstVisibleIndex,
  });
}

export const screen020101WifiMenuCode = SCREEN_CODE_CONNECTIVITY_WIFI_MENU;

export function buildScreen020101WifiMenuCommands(args: { selectedIndex?: number; firstVisibleIndex?: number } = {}): OledCommand[] {
  return buildMenuScreenCommands({
    screenCode: SCREEN_CODE_CONNECTIVITY_WIFI_MENU,
    items: wifiMenuItems,
    selectedIndex: args.selectedIndex,
    firstVisibleIndex: args.firstVisibleIndex,
  });
}

export const screen020301EspMenuCode = SCREEN_CODE_CONNECTIVITY_ESP_MENU;

export function buildScreen020301EspMenuCommands(args: { selectedIndex?: number; firstVisibleIndex?: number } = {}): OledCommand[] {
  return buildMenuScreenCommands({
    screenCode: SCREEN_CODE_CONNECTIVITY_ESP_MENU,
    items: espMenuItems,
    selectedIndex: args.selectedIndex,
    firstVisibleIndex: args.firstVisibleIndex,
  });
}

export const screen030101SensorsMenuCode = SCREEN_CODE_SENSORS_MENU;

export function buildScreen030101SensorsMenuCommands(args: { selectedIndex?: number; firstVisibleIndex?: number } = {}): OledCommand[] {
  return buildMenuScreenCommands({
    screenCode: SCREEN_CODE_SENSORS_MENU,
    items: sensorsMenuItems,
    selectedIndex: args.selectedIndex,
    firstVisibleIndex: args.firstVisibleIndex,
  });
}

export const screen050101SettingsMenuCode = SCREEN_CODE_SETTINGS_MENU;

export function buildScreen050101SettingsMenuCommands(args: { selectedIndex?: number; firstVisibleIndex?: number } = {}): OledCommand[] {
  return buildMenuScreenCommands({
    screenCode: SCREEN_CODE_SETTINGS_MENU,
    items: settingsMenuItems,
    selectedIndex: args.selectedIndex,
    firstVisibleIndex: args.firstVisibleIndex,
  });
}

export const screen020203WifiResultsMenuCode = SCREEN_CODE_CONNECTIVITY_WIFI_RESULTS;

export function buildScreen020203WifiResultsMenuCommands(args: {
  networkSsids?: string[];
  selectedIndex?: number;
  firstVisibleIndex?: number;
} = {}): OledCommand[] {
  const networkItems = (args.networkSsids?.length ? args.networkSsids : ["Sin redes"]).map((ssid) => ({
    label: ssid,
    iconRef: "Icon_Wifi_bits",
    screenCode: SCREEN_CODE_CONNECTIVITY_WIFI_RESULTS,
  }));

  const items: MenuScreenItem[] = [
    ...networkItems,
    { label: "Actualizar", iconRef: "Icon_Refrescar_bits", screenCode: SCREEN_CODE_CONNECTIVITY_WIFI_SEARCHING },
    { label: "Volver", iconRef: "Icon_Volver_bits", screenCode: SCREEN_CODE_CONNECTIVITY_WIFI_MENU },
  ];

  return buildMenuScreenCommands({
    screenCode: SCREEN_CODE_CONNECTIVITY_WIFI_RESULTS,
    items,
    selectedIndex: args.selectedIndex,
    firstVisibleIndex: args.firstVisibleIndex,
  });
}

export function buildScreen020203WifiResultsSummaryCommands(): OledCommand[] {
  return [
    clear(),
    ...textAt(14, 2, "Resultados", "Font11x18"),
    ...textAt(36, 20, "WiFi", "Font11x18"),
    ...textAt(4, 50, "OK: volver", "Font7x10"),
    ...drawXbm(112, 48, 13, 13, "Icon_Encoder_bits"),
  ];
}

export function buildLegacyVerticalMenuCommands(args: MenuScreenArgs): OledCommand[] {
  const menuItems = visibleItems(args.items);
  const selectedIndex = args.selectedIndex ?? -1;
  const page = Math.floor(Math.max(0, selectedIndex) / MENU_VISIBLE_ITEMS);
  const first = page * MENU_VISIBLE_ITEMS;
  const last = Math.min(first + MENU_VISIBLE_ITEMS, menuItems.length);
  const commands: OledCommand[] = [clear()];

  for (let i = first; i < last; i++) {
    const item = menuItems[i];
    const local = i - first;
    const y = MENU_ITEM_Y0 + local * MENU_ITEM_SPACING;

    if (item.iconRef) {
      commands.push(...drawXbm(8, y - 13, 16, 16, item.iconRef));
    }

    commands.push(...textAt(32, y, item.label, "Font7x10"));

    if (i === selectedIndex) {
      commands.push(...drawFrame(0, y - 3, 128, 20));
    }
  }

  if (selectedIndex >= 0) {
    commands.push(...drawXbm(0, MENU_ITEM_Y0 + (selectedIndex % MENU_VISIBLE_ITEMS) * MENU_ITEM_SPACING, 8, 16, MENU_CURSOR_BITMAP));
  }
  return commands;
}

export const mainMenuScreenExample = buildScreen010201MainMenuCommands({ selectedIndex: 0 });
export const wifiResultsMenuScreenExample = buildScreen020203WifiResultsMenuCommands({
  networkSsids: ["AutoLab", "Casa"],
  selectedIndex: 1,
});
