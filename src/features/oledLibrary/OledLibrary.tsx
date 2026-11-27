import { useEffect, useLayoutEffect, useReducer, useRef, useState, type PointerEvent } from "react";
import PageHeader from "../../components/PageHeader";
import SegmentedControl from "../../components/SegmentedControl";
import OledCommandPreview from "../../components/OledCommandPreview";
import { useUser } from "../../contexts/UserContext";
import { QUICK_CARDS } from "../../screens/quickCardScreens";
import { SCREEN_CODE_CONNECTIVITY_WIFI_SEARCHING, SCREEN_CODE_CORE_QUICK_CARDS } from "../../screens/screenCodes";
import { useScreenStreamKeyboard, type ScreenStreamKeyboardActions } from "../../hooks/useScreenStreamKeyboard";
import { formatScreenCodeHex } from "../../types/ScreenTypes";
import { initialSimulator, library, menuRows, previewLibrary, previewSimulator, simulate, type Gesture } from "./oledSimulator";
import "./oledLibrary.css";

const views = [
  { value: "library", label: "Biblioteca" },
  { value: "simulator", label: "Simular flujo" },
];
const familyGroups = Array.from(new Set(library.map(screen => screen.family)));
const HOLD_MS = 300;
type Button = "encoder" | "user";

export default function OledLibrary() {
  const { user } = useUser();
  const [view, setView] = useState("library");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(library.find(entry => entry.title === "Dashboard / Inicio") ?? library[0]);
  const [card, setCard] = useState(0);
  const [state, dispatch] = useReducer(simulate, undefined, initialSimulator);
  const [held, setHeld] = useState<Button | null>(null);
  const press = useRef<{ button: Button; at: number } | null>(null);
  const scopeRef = useRef<HTMLDivElement>(null);
  const keys = useRef<ScreenStreamKeyboardActions | null>(null);
  const isSimulation = view === "simulator";
  const page = isSimulation ? previewSimulator(state) : previewLibrary(selected.code, card);
  const visibleQuery = query.trim().toLocaleLowerCase("es");
  const filtered = library.filter(entry =>
    (entry.title + " " + entry.name + " " + formatScreenCodeHex(entry.code)).toLocaleLowerCase("es").includes(visibleQuery));
  const selectedRow = menuRows(state)[state.page.index]?.label;
  const code = isSimulation ? state.page.code : selected.code;

  function gesture(input: Gesture) { dispatch({ gesture: input }); }

  function finish(cancelled = false) {
    const input = press.current;
    press.current = null;
    setHeld(null);
    if (input && !cancelled) {
      const long = performance.now() - input.at >= HOLD_MS;
      gesture(long ? input.button === "user" ? "user-long" : "encoder-long" : input.button);
    }
  }

  function startPress(button: Button) {
    if (press.current) return;
    press.current = { button, at: performance.now() };
    setHeld(button);
  }

  useLayoutEffect(() => {
    keys.current = {
      active: isSimulation,
      onRotate: gesture,
      onRefresh: () => dispatch({ restart: true }),
      onPressStart: startPress,
      onPressRelease: button => { if (press.current?.button === button) finish(); },
      onPressCancel: button => { if (press.current?.button === button) finish(true); },
    };
  });
  useScreenStreamKeyboard({ enabled: isSimulation, scopeRef, actionsRef: keys });
  useEffect(() => {
    if (!isSimulation || state.page.code !== SCREEN_CODE_CONNECTIVITY_WIFI_SEARCHING) return;
    const timer = window.setTimeout(() => dispatch({ completeScan: true }), 1600);
    return () => window.clearTimeout(timer);
  }, [isSimulation, state.page]);

  function physical(button: Button, label: string) {
    const start = (event: PointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0 || !event.isPrimary || press.current) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      startPress(button);
    };
    return <button type="button" className="oled-live-round" aria-label={label} aria-keyshortcuts={button === "user" ? "U" : "M"} title={label}
      data-press={held === button ? "held" : undefined}
      onPointerDown={start} onPointerUp={() => finish()} onPointerCancel={() => finish(true)}
      onLostPointerCapture={() => finish(true)}
      onClick={event => { if (event.detail === 0) gesture(button); }}>{button === "encoder" ? "◉" : "●"}</button>;
  }

  return <section className="oled-library">
    <PageHeader titleOverride="Biblioteca OLED" showLogout={!!user} />
    <div className="oled-library-switch">
      <SegmentedControl label="Vista de pantallas OLED" value={view} options={views}
        onChange={value => { finish(true); setView(value); }} />
      <span>Vista local de las pantallas F4</span>
    </div>
    <div className="oled-library-grid">
      <div ref={scopeRef} className="oled-library-panel oled-library-stage">
        <header>
          <h2>{isSimulation ? page?.title ?? selectedRow ?? "Pantalla de equipo" : selected.title}</h2>
          <code>{code ? formatScreenCodeHex(code) : "Sin código propio"}</code>
        </header>
        <div className="oled-library-display">
          {page?.commands.length ? <OledCommandPreview commands={page.commands} monochrome
            ariaLabel={isSimulation ? "OLED simulado" : "Vista previa de pantalla OLED"} /> : <p>Sin vista previa disponible</p>}
        </div>
        {isSimulation ? <>
          <div className="oled-library-controls" aria-label="Controles del simulador">
            <div>
              <button type="button" className="oled-live-round" aria-label="Girar a la izquierda" onClick={() => gesture("left")}>↶</button>
              <button type="button" className="oled-live-round" aria-label="Girar a la derecha" onClick={() => gesture("right")}>↷</button>
            </div>
            <div>{physical("user", "Botón de usuario")}{physical("encoder", "Pulsar encoder")}</div>
          </div>
          <div className="oled-library-long">
            <button className="oled-live-action" type="button" onClick={() => gesture("user-long")}>Usuario largo</button>
            <button className="oled-live-action" type="button" onClick={() => gesture("encoder-long")}>Encoder largo</button>
          </div>
          <p className="oled-library-notice" role="status">{state.notice || selectedRow || " "}</p>
        </> : code === SCREEN_CODE_CORE_QUICK_CARDS && <label className="oled-library-field">
          Tarjeta <select value={card} onChange={event => setCard(Number(event.currentTarget.value))}>
            {QUICK_CARDS.map(({ title }, index) => index !== 1 && index !== 2 &&
              <option key={title} value={index}>{title}</option>)}
          </select>
        </label>}
        {!isSimulation && page?.description && <p className="oled-library-description">{page.description}</p>}
      </div>
      {isSimulation ? <aside className="oled-library-panel oled-library-tools">
        <h2>Simulador sin conexión</h2>
        <label className="oled-library-field">WiFi simulado
          <select value={state.network} onChange={event => dispatch({ network: event.currentTarget.value as typeof state.network })}>
            <option value="sta">Conectado a una red</option>
            <option value="ap">Punto de acceso</option>
            <option value="disconnected">Desconectado</option>
          </select>
        </label>
        <label className="oled-library-field">Resultado del próximo escaneo
          <select value={state.scan} onChange={event => dispatch({ scan: event.currentTarget.value as typeof state.scan })}>
            <option value="networks">Redes de ejemplo</option>
            <option value="empty">Sin redes</option>
            <option value="failed">Error de búsqueda</option>
          </select>
        </label>
        <dl className="oled-library-guide">
          <div><dt>Giro</dt><dd>Recorrer filas, tarjetas o modos.</dd></div>
          <div><dt>Usuario · U</dt><dd>Abrir el menú o volver un nivel.</dd></div>
          <div><dt>Encoder · M</dt><dd>Confirmar. Mantené 300 ms para abrir Rápidas o marcar un favorito.</dd></div>
        </dl>
        <button className="oled-live-action" type="button" onClick={() => dispatch({ restart: true })}>Reiniciar simulación</button>
      </aside> : <aside className="oled-library-panel oled-library-tools">
        <label className="oled-library-field">Buscar por nombre o código
          <input type="search" value={query} onChange={event => setQuery(event.currentTarget.value)} placeholder="Ej. WiFi o 0x020101" />
        </label>
        <nav className="oled-library-tree" aria-label="Árbol de pantallas OLED">
          {familyGroups.map(family => {
            const entries = filtered.filter(entry => entry.family === family);
            return entries.length > 0 && <details key={family} open={!!visibleQuery || family === selected.family}>
              <summary>{family}</summary>
              {entries.map(entry => <button key={entry.code} type="button" aria-pressed={selected.code === entry.code}
                onClick={() => setSelected(entry)}><span>{entry.title}</span><code>{formatScreenCodeHex(entry.code)}</code></button>)}
            </details>;
          })}
          {filtered.length === 0 && <p role="status">No hay pantallas que coincidan.</p>}
        </nav>
      </aside>}
    </div>
  </section>;
}
