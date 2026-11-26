export type OledRefreshMode = "periodic" | "change";
export const OLED_POLL_MS = 1_200;
export const OLED_RETRY_MS = 180;
export const OLED_MAX_RETRIES = 6;

type Report = Record<string, unknown>;
export type OledTarget = {
  screenCode: number;
  view: string;
  selection?: number;
  itemCount?: number;
  firstVisible?: number;
  visibleCount?: number;
};

const numeric = (value: unknown) => typeof value === "number" && Number.isInteger(value) ? value : undefined;

export function readOledTarget(data: unknown): OledTarget | null {
  if (!data || typeof data !== "object") return null;
  const report = data as Report;
  const screenCode = numeric(report.screenCode) ?? numeric(report.screen_code);
  if (screenCode === undefined || screenCode <= 0 || screenCode > 0xffffff) return null;
  const view = JSON.stringify([
    screenCode, report.card ?? null, report.dashboardStatus === true,
    report.confirmYes === true, report.confirmTarget ?? null,
  ]);
  return {
    screenCode, view,
    selection: numeric(report.selectedIndex),
    itemCount: numeric(report.itemCount) ?? (Number(report.itemsCount) > 0 ? numeric(report.itemsCount) : undefined),
    firstVisible: numeric(report.firstVisibleIndex),
    visibleCount: numeric(report.visibleCount),
  };
}

export function sameOledInputTarget(expected: OledTarget, current: OledTarget | null): boolean {
  return current !== null && expected.view === current.view &&
    expected.selection === current.selection && expected.itemCount === current.itemCount &&
    expected.firstVisible === current.firstVisible && expected.visibleCount === current.visibleCount;
}

export function isLocalOledScreen(screenCode?: number, source?: number): boolean {
  if (source === 4) return true;
  if (screenCode === undefined) return false;
  return (screenCode >>> 16) === 0x09 || (screenCode >>> 8) === 0x0702 ||
    [0x030503, 0x080104, 0x080105, 0x02020d, 0x02020f].includes(screenCode);
}

export function nextOledDelay(mode: OledRefreshMode, result: "ready" | "waiting" | "error" | "private", retries: number): number | null {
  if (result === "private") return mode === "periodic" ? OLED_POLL_MS : null;
  if (result === "waiting" && retries < OLED_MAX_RETRIES) return OLED_RETRY_MS;
  return mode === "periodic" ? OLED_POLL_MS : null;
}
