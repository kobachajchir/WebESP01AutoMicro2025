import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useScreen } from "../contexts/ScreenContext";
import { useSavedOledScreens } from "../contexts/SavedOledScreensContext";
import { useWebSocket } from "../hooks/useWebSocket";
import { useCarMode } from "../contexts/CarModeContext";
import { useScreenStreamModal } from "../contexts/ScreenStreamModalContext";
import useUser from "../contexts/UserContext";
import type { ScreenStreamKeyboardActions } from "../hooks/useScreenStreamKeyboard";
import { formatScreenCodeHex, SCREEN_GET_CURRENT_COMMAND } from "../types/ScreenTypes";
import { ESP_COMMANDS } from "../protocol/wsApi";
import {
  getStmRemoteCommandMode, STM_LEGACY_REMOTE_COMMANDS, STM_REMOTE_COMMAND_MODE, STM_REMOTE_INPUT_COMMANDS,
} from "../types/RemoteBridgeTypes";
import { getStmRemoteActionFeedback } from "../utils/stmRemoteActionFeedback";
import OledMirrorCanvas from "../features/oledMirror/OledMirrorCanvas";
import { useLiveOledCapture } from "../features/oledMirror/useLiveOledCapture";
import { isLocalOledScreen, readOledTarget, sameOledInputTarget, type OledRefreshMode, type OledTarget } from "../features/oledMirror/liveOledState";
import { useOledCanvasTransfer } from "../features/oledEditor/useOledCanvasTransfer";
import { rasterizeOledDocument } from "../features/oledEditor/oledCanvasRasterizer";
import { OLED_CANVAS_SCREEN_CODE } from "../features/oledEditor/oledCanvasProtocol";
import { getOledBitmapAsset } from "../screens/bitmapAssets";
import OledCommandPreview from "./OledCommandPreview";
import PinScreenModal from "./PinScreenModal";
import SegmentedControl from "./SegmentedControl";
import "../features/oledMirror/liveOled.css";

const refreshKey = "automicro-oled-refresh-mode";
const refreshOptions = [
  { value: "periodic", label: "Periódica" },
  { value: "change", label: "Al cambiar" },
] as const;
const holdMs = 300;
const actionNames = {
  ROTATE_LEFT: "Giro a la izquierda",
  ROTATE_RIGHT: "Giro a la derecha",
  ENCODER_BUTTON: "Encoder",
  USER_BUTTON: "Usuario",
  MENU_ITEM_CLICK: "Selección de fila",
  REQUEST_SCREEN_PAGE: "Cambio de página",
};

type Input = keyof typeof actionNames;
type Button = "user" | "encoder";
type Notice = { text: string; tone: "info" | "success" | "warning" | "error" };
type Press = { kind: Button; started: number; target: OledTarget; timer: number };

function initialMode(): OledRefreshMode {
  try { return localStorage.getItem(refreshKey) === "change" ? "change" : "periodic"; }
  catch { return "periodic"; }
}

function legacyPayload(code: number, trailing?: number) {
  const bytes = [code & 255, (code >>> 8) & 255, (code >>> 16) & 255, code >>> 24];
  if (trailing !== undefined) bytes.push(trailing);
  return bytes;
}

export default function ScreenStreamWorkspace({
  isModal = false, mirrorActive = true, keyboardActionsRef,
}: {
  isModal?: boolean;
  mirrorActive?: boolean;
  keyboardActionsRef?: React.RefObject<ScreenStreamKeyboardActions | null>;
}) {
  const { connected, hello, request } = useWebSocket();
  const { isOpen } = useScreenStreamModal();
  const { remotePinAuthenticated, validatePin } = useUser();
  const { currentScreen, requestCurrentScreen } = useScreen();
  const { rawMode, requestCarMode } = useCarMode();
  const { savedScreens } = useSavedOledScreens();
  const transfer = useOledCanvasTransfer();
  const [refreshMode, setRefreshMode] = useState(initialMode);
  const [lastInput, setLastInput] = useState("—");
  const [notice, setNotice] = useState<Notice | null>(null);
  const [showDetails, setShowDetails] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [pressed, setPressed] = useState<{ kind: Button; long: boolean } | null>(null);
  const [pending, setPending] = useState(false);
  const inAction = useRef(false);
  const press = useRef<Press | null>(null);
  const afterAction = useRef<number | undefined>(undefined);
  const turnPulse = useRef<Animation | null>(null);

  const privateScreen = isLocalOledScreen(currentScreen?.screenCode, currentScreen?.source);
  const supported = hello?.features?.oledMirror === true;
  const visible = mirrorActive && (!isModal || isOpen);
  const enabled = visible && connected && remotePinAuthenticated && supported && !privateScreen;
  const readPart = useCallback((part: number, generation: number) =>
    request(ESP_COMMANDS.READ_OLED_FRAME, { part, generation }, { timeoutMs: 1250 }), [request]);
  const target = readOledTarget(currentScreen && { ...currentScreen.rawData, screenCode: currentScreen.screenCode });
  const { capture, status, refresh } = useLiveOledCapture(enabled, refreshMode, target, readPart);
  const stale = !!capture && (capture.target?.view !== target?.view || status === "error" || status === "waiting");
  const selectionChanged = !!capture?.target && !!target && capture.target.view === target.view &&
    !sameOledInputTarget(capture.target, target);
  const controlsReady = !!capture?.target && !stale && !pending;
  const latest = useRef({ enabled, target });
  useLayoutEffect(() => { latest.current = { enabled, target }; });

  const canSendSaved = rawMode === 2 && currentScreen?.screenCode === OLED_CANVAS_SCREEN_CODE && remotePinAuthenticated;
  const shownTarget = capture?.target;
  const count = Math.min(3, Math.max(0, shownTarget?.visibleCount ?? 0));
  const first = shownTarget?.firstVisible ?? 0;
  const selection = shownTarget?.selection;

  const cancelPress = (kind?: Button) => {
    if (!press.current || (kind && press.current.kind !== kind)) return;
    window.clearTimeout(press.current.timer);
    press.current = null;
    setPressed(null);
  };

  useEffect(() => {
    if (!enabled) cancelPress();
  }, [enabled]);
  useEffect(() => () => {
    window.clearTimeout(press.current?.timer);
    window.clearTimeout(afterAction.current);
    turnPulse.current?.cancel();
  }, []);

  function changeMode(value: string) {
    const mode = value === "change" ? "change" : "periodic";
    setRefreshMode(mode);
    try { localStorage.setItem(refreshKey, mode); } catch { /* la sesión conserva el valor */ }
  }

  function refreshScreen() {
    requestCurrentScreen();
    requestCarMode();
    refresh();
  }

  async function sendInput(
    input: Input, expected = capture?.target,
    args: Record<string, unknown> = {}, trailing?: number, suffix = "",
  ) {
    if (!expected || !latest.current.enabled || inAction.current) return;
    inAction.current = true;
    setPending(true);
    setNotice(null);
    const label = actionNames[input] + suffix;
    try {
      const actual = readOledTarget(await request(SCREEN_GET_CURRENT_COMMAND, {}, { timeoutMs: 1_500 }));
      if (!latest.current.enabled) return;
      const lastReport = latest.current.target;
      if (!sameOledInputTarget(expected, actual) || !sameOledInputTarget(expected, lastReport)) {
        setNotice({ tone: "warning", text: "Cambió la pantalla o la selección. Revisá la captura y repetí la entrada." });
        refreshScreen();
        return;
      }
      const typed = getStmRemoteCommandMode() === STM_REMOTE_COMMAND_MODE.JSON;
      setLastInput(label);
      await request(typed ? STM_REMOTE_INPUT_COMMANDS[input] : STM_LEGACY_REMOTE_COMMANDS[input],
        typed ? { screenCode: expected.screenCode, ...args } : { payload: legacyPayload(expected.screenCode, trailing) },
        { timeoutMs: 3500 });
      if (!latest.current.enabled) return;
      setNotice({ tone: "success", text: "F4 confirmó la entrada." });
      window.clearTimeout(afterAction.current);
      afterAction.current = window.setTimeout(refreshScreen, 120);
    } catch (error) {
      if (!latest.current.enabled) return;
      const feedback = getStmRemoteActionFeedback(error, label);
      setNotice({ tone: "error", text: feedback.message });
      if (feedback.refreshScreen) refreshScreen();
    } finally {
      inAction.current = false;
      setPending(false);
    }
  }

  function startPress(kind: Button) {
    const observed = capture?.target;
    if (!controlsReady || press.current || !observed) return;
    setPressed({ kind, long: false });
    press.current = {
      kind, started: performance.now(), target: observed,
      timer: window.setTimeout(() => setPressed({ kind, long: true }), holdMs),
    };
  }

  function sendButton(kind: Button, observed = capture?.target, long = false) {
    void sendInput(kind === "encoder" ? "ENCODER_BUTTON" : "USER_BUTTON",
      observed, { pressKind: long ? "long" : "short" }, long ? 1 : 0,
      long ? " · largo" : " · corto");
  }

  function releasePress(kind: Button) {
    const held = press.current;
    if (held?.kind !== kind) return;
    cancelPress(kind);
    sendButton(kind, held.target, performance.now() - held.started >= holdMs);
  }

  function rotate(direction: "left" | "right", button?: HTMLButtonElement) {
    if (!controlsReady) return;
    if (button && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      turnPulse.current?.cancel();
      turnPulse.current = button.animate(
        [{ transform: `scale(.94) rotate(${direction === "left" ? -7 : 7}deg)` }, { transform: "none" }],
        { duration: 140, easing: "cubic-bezier(.23, 1, .32, 1)" },
      );
    }
    void sendInput(direction === "left" ? "ROTATE_LEFT" : "ROTATE_RIGHT");
  }

  useLayoutEffect(() => {
    if (!keyboardActionsRef) return;
    keyboardActionsRef.current = {
      active: visible && !showPin,
      onRotate: rotate, onRefresh: refreshScreen,
      onPressStart: startPress, onPressRelease: releasePress, onPressCancel: cancelPress,
    };
  });

  useLayoutEffect(() => () => {
    if (keyboardActionsRef) keyboardActionsRef.current = null;
  }, [keyboardActionsRef]);

  async function sendSaved(id: string) {
    const saved = savedScreens.find(item => item.id === id);
    if (!saved || !canSendSaved) return;
    try {
      await transfer.send(rasterizeOledDocument(saved.document));
      setNotice({ tone: "success", text: "F4 confirmó la pantalla guardada." });
    } catch (error) {
      setNotice({ tone: "error", text: error instanceof Error ? error.message : "No se pudo enviar la pantalla guardada." });
    }
  }

  function inputButton(kind: Button, label: string, shortcut: string) {
    return <button type="button" className="oled-live-round" data-oled-physical
      data-press={pressed?.kind === kind ? pressed.long ? "long" : "held" : undefined}
      aria-label={label} aria-keyshortcuts={isModal ? shortcut : undefined} title={label}
      disabled={!controlsReady}
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        startPress(kind);
      }}
      onPointerUp={() => releasePress(kind)}
      onPointerCancel={() => cancelPress(kind)}
      onLostPointerCapture={() => cancelPress(kind)}
      onClick={event => { if (event.detail === 0 && controlsReady) sendButton(kind); }}>
      <LiveIcon asset={kind === "encoder" ? "Icon_Encoder_bits" : "Icon_UserBtn_bits"} />
    </button>;
  }

  const blocked: Notice | null = !connected ? { tone: "warning", text: "Sin conexión con el equipo." }
    : !remotePinAuthenticated ? { tone: "warning", text: "Se requiere una sesión F4." }
    : !supported ? { tone: "warning", text: "El puente no ofrece captura OLED." }
    : privateScreen || status === "private" ? { tone: "info", text: "Pantalla privada. Se muestra en el equipo." }
    : status === "error" ? { tone: "error", text: "No se pudo actualizar la captura de F4." }
    : null;
  const shownNotice = blocked ?? notice ?? (pending
    ? { tone: "info", text: "Comprobando la pantalla para enviar la entrada…" }
    : stale ? { tone: "warning", text: "La última captura sigue visible mientras se sincroniza." }
    : selectionChanged ? { tone: "info", text: "La selección cambió en F4. Actualizá antes de operar." }
    : null);
  const badge = blocked ? "Sin captura activa" : stale || selectionChanged ? "Captura anterior"
    : status === "reading" ? "Actualizando" : capture ? "Captura F4" : "Esperando captura";
  const captureTitle = capture ? "Última captura a las " + new Date(capture.time).toLocaleTimeString("es-AR") : "Aún no hay captura";
  const screenTitle = currentScreen?.title ?? "OLED de F4";

  return <section className="oled-live" aria-label="Banco OLED">
    <div className="oled-live-toolbar">
      <span className="oled-live-last" title={lastInput}>Última entrada <strong>{lastInput}</strong></span>
      <div className="oled-live-tools">
        <button type="button" className="oled-live-action" onClick={refreshScreen}
          disabled={!enabled} title="Actualizar pantalla" aria-keyshortcuts={isModal ? "R" : undefined}>
          <span aria-hidden="true" className="oled-live-refresh-icon" data-reading={status === "reading"}>↻</span>
          Actualizar
        </button>
        <button type="button" className="oled-live-action" aria-expanded={showDetails}
          onClick={() => setShowDetails(value => !value)}>Información</button>
      </div>
    </div>

    <div className="oled-live-status">
      <span className="oled-live-badge" data-state={blocked || stale ? "muted" : capture ? "ready" : "idle"} title={captureTitle}>
        <span aria-hidden="true" />{badge}
      </span>
      <div className="oled-live-refresh-modes" data-oled-own-keys>
        <SegmentedControl label="Modo de actualización OLED" value={refreshMode} options={refreshOptions} onChange={changeMode} />
      </div>
    </div>

    <p className="oled-live-notice" data-tone={shownNotice?.tone ?? "empty"} role="status" aria-live="polite"
      title={shownNotice?.text}>{shownNotice?.text}</p>

    <div className="oled-live-body">
      <div className="oled-live-display-group">
        <div className="oled-live-display" data-stale={stale || selectionChanged || undefined} aria-busy={status === "reading"}>
          {capture ? <OledMirrorCanvas pixels={capture.frame.pixels} /> : <p>Sin captura</p>}
        </div>
        <div className="oled-live-inputs" aria-label="Controles físicos">
          <div>
            <button type="button" className="oled-live-round" data-oled-physical aria-label="Girar a la izquierda"
              aria-keyshortcuts={isModal ? "ArrowLeft ArrowUp" : undefined}
              title="Girar a la izquierda" disabled={!controlsReady} onClick={event => rotate("left", event.detail > 0 ? event.currentTarget : undefined)}><span aria-hidden="true">↶</span></button>
            <button type="button" className="oled-live-round" data-oled-physical aria-label="Girar a la derecha"
              aria-keyshortcuts={isModal ? "ArrowRight ArrowDown" : undefined}
              title="Girar a la derecha" disabled={!controlsReady} onClick={event => rotate("right", event.detail > 0 ? event.currentTarget : undefined)}><span aria-hidden="true">↷</span></button>
          </div>
          <div>
            {inputButton("user", "Botón de usuario", "U")}
            {inputButton("encoder", "Pulsar encoder", "M")}
          </div>
        </div>
      </div>

      <aside className="oled-live-side" aria-label="Menú de la pantalla">
        <div className="oled-live-side-title">Filas visibles</div>
        <div className="oled-live-rows">
          {([1, 2, 3] as const).map(item => <button key={item} type="button" className="oled-live-action"
            disabled={!controlsReady || item > count}
            data-selected={item <= count && first + item - 1 === selection || undefined}
            onClick={() => void sendInput("MENU_ITEM_CLICK", capture?.target, { item }, item, " " + item)}>{item}</button>)}
        </div>
        <div className="oled-live-rows" aria-label="Páginas del menú">
          <button type="button" className="oled-live-action" aria-label="Página anterior"
            disabled={!controlsReady || first <= 0}
            onClick={() => void sendInput("REQUEST_SCREEN_PAGE", capture?.target, { direction: "up" }, 0)}>↑</button>
          <button type="button" className="oled-live-action" aria-label="Página siguiente"
            disabled={!controlsReady || first + count >= (shownTarget?.itemCount ?? 0)}
            onClick={() => void sendInput("REQUEST_SCREEN_PAGE", capture?.target, { direction: "down" }, 1)}>↓</button>
        </div>
        {currentScreen?.isValidationScreen && <button type="button" className="oled-live-action oled-live-pin"
          onClick={() => setShowPin(true)}>Validar PIN</button>}
      </aside>

      {showDetails && <div className="oled-live-details" aria-label="Información de captura">
        <strong title={screenTitle}>{screenTitle}</strong>
        <span>{capture ? formatScreenCodeHex(capture.frame.screenCode) : "Sin framebuffer"}</span>
        <span>{captureTitle}</span>
        <span>{selection === undefined ? "Sin selección de menú" : "Selección " + (selection + 1)}</span>
      </div>}
    </div>

    <footer className="oled-live-caption">
      <span title={screenTitle}>{screenTitle}</span>
      <span title={captureTitle}>{capture ? formatScreenCodeHex(capture.frame.screenCode) : "128 × 64"}</span>
    </footer>
    <dl className="oled-live-legend">
      <Legend icon="↶ ↷" label="Girar" keys={isModal ? "← →" : undefined}>Mover la selección</Legend>
      <Legend icon={<LiveIcon asset="Icon_UserBtn_bits" />} label="Usuario" keys={isModal ? "U" : undefined}>Menú o volver</Legend>
      <Legend icon={<LiveIcon asset="Icon_Encoder_bits" />} label="Encoder" keys={isModal ? "M" : undefined}>Confirmar o mantener 300 ms</Legend>
    </dl>

    {canSendSaved && <details className="oled-live-saved">
      <summary>Pantallas guardadas ({savedScreens.length})</summary>
      {savedScreens.map(saved => <div key={saved.id}>
        <OledCommandPreview commands={saved.commands} />
        <button className="oled-live-action" type="button" disabled={transfer.active} onClick={() => void sendSaved(saved.id)}>
          Enviar {saved.title}
        </button>
      </div>)}
    </details>}

    <PinScreenModal isOpen={showPin} onClose={() => setShowPin(false)}
      title="Validar PIN" subtitle="Ingresá el PIN de la F4." kicker="Validación" submitLabel="Validar PIN"
      digitsCount={currentScreen?.pinDigitsCount || 4} canClose
      onSubmit={pin => currentScreen ? validatePin(pin, currentScreen.screenCode)
        : Promise.resolve({ ok: false, reason: "unknown", message: "No hay pantalla F4 activa." })}
      successAction={() => { setShowPin(false); refreshScreen(); }}
      idleMessage="Ingresá el PIN para continuar." errorMessage="No se pudo validar el PIN."
      loadingMessage="Esperando confirmación de la F4…" />
  </section>;
}

function Legend({ icon, label, keys, children }: { icon: ReactNode; label: string; keys?: string; children: ReactNode }) {
  return <div>
    <dt><span aria-hidden="true">{icon}</span>{label}{keys && <kbd>{keys}</kbd>}</dt>
    <dd>{children}</dd>
  </div>;
}

function LiveIcon({ asset }: { asset: string }) {
  const icon = getOledBitmapAsset(asset);
  const width = asset === "Icon_Encoder_bits" ? 13 : 15;
  const height = asset === "Icon_Encoder_bits" ? 13 : 16;
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx || !icon) return;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#fff";
    const row = Math.ceil(width / 8);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if ((icon.bytes[y * row + (x >> 3)] ?? 0) & (1 << (x & 7))) ctx.fillRect(x, y, 1, 1);
      }
    }
  }, [height, icon, width]);
  return <canvas className="oled-live-icon" ref={ref} width={width} height={height} aria-hidden="true" />;
}
