import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const server = await createServer({ appType: "custom", configFile: false, logLevel: "silent",
  root: fileURLToPath(new URL("..", import.meta.url)), server: { middlewareMode: true } });
test.after(() => server.close());

const { initialSimulator, library, menuRows, previewLibrary, previewSimulator, simulate } =
  await server.ssrLoadModule("/src/features/oledLibrary/oledSimulator.ts") as typeof import("../src/features/oledLibrary/oledSimulator.ts");
const { differentialWheelTravel } = await server.ssrLoadModule("/src/features/lineFollow/wheelTravel.ts") as
  typeof import("../src/features/lineFollow/wheelTravel.ts");
type State = ReturnType<typeof initialSimulator>;
type Gesture = import("../src/features/oledLibrary/oledSimulator.ts").Gesture;

function gesture(state: State, ...steps: Gesture[]) {
  return steps.reduce((current, step) => simulate(current, { gesture: step }), state);
}
function choose(state: State, label: string) {
  const index = menuRows(state).findIndex(row => row.label === label);
  assert.ok(index >= 0, label);
  const steps = Array<Gesture>(index).fill("right");
  return gesture(state, ...steps, "encoder");
}

test("la biblioteca conserva códigos únicos y previews disponibles", () => {
  assert.ok(library.length > 100);
  assert.equal(new Set(library.map(entry => entry.code)).size, library.length);
  const renderable = library.filter(entry => previewLibrary(entry.code)?.commands.length);
  assert.equal(renderable.length, library.length);
});

test("Usuario abre el menú y vuelve, Encoder abre tarjetas y Favoritos", () => {
  const start = initialSimulator();
  const menu = gesture(start, "user");
  assert.equal(menu.page.menu, "mainMenu");
  assert.equal(gesture(menu, "user").page.code, 0x010101);
  assert.equal(gesture(start, "encoder").page.code, 0x010103);
  const favorite = gesture(menu, "encoder-long");
  assert.equal(favorite.favorites.length, 1);
  const shortcuts = gesture(favorite, "user", "encoder-long", "encoder");
  assert.equal(shortcuts.page.menu, "favorites");
  assert.match(menuRows(shortcuts)[0].label, /Motores/);
  assert.equal(gesture(shortcuts, "encoder").page.menu, "submenuMotors");
});

test("el modo confirmado cambia las opciones y el cursor desplaza la ventana", () => {
  const testMode = gesture(initialSimulator(), "right", "right", "encoder");
  assert.equal(testMode.mode, "TEST");
  const menu = gesture(testMode, "user", "right", "right", "right");
  assert.equal(menu.page.index, 3);
  assert.equal(menu.page.first, 1);
  assert.ok(menuRows(menu).some(row => row.label === "Testeo"));
  assert.ok(previewSimulator(menu)?.commands.some(command => command.type === "fillRect"));
});

test("Configuración y Preferencias conservan contextos separados con el mismo screen code", () => {
  const config = choose(gesture(initialSimulator(), "user"), "Configuracion");
  const prefs = choose(config, "Preferencias");
  assert.equal(config.page.code, prefs.page.code);
  assert.notEqual(config.page.menu, prefs.page.menu);
  assert.equal(gesture(prefs, "user").page.menu, config.page.menu);
});

test("la confirmación de reinicio simulado requiere elegir Sí o No", () => {
  const config = choose(gesture(initialSimulator(), "user"), "Configuracion");
  const system = choose(config, "Sistema");
  const confirm = choose(system, "Reiniciar a BootV2");
  assert.equal(confirm.page.yes, false);
  assert.equal(gesture(confirm, "user", "encoder-long").page.confirm, 1);
  assert.match(gesture(confirm, "encoder").notice, /cancelado/);
  assert.match(gesture(confirm, "right", "encoder").notice, /simulado/);
});

test("WiFi simula resultados sin consultar la placa y conserva el retorno", () => {
  const wifi = choose(gesture(initialSimulator(), "user"), "WiFi");
  const searching = choose(wifi, "Buscar red");
  const results = simulate(searching, { completeScan: true });
  assert.equal(results.page.code, 0x020203);
  assert.equal(choose(results, "AutoMicro Demo").page.ssid, "AutoMicro Demo");
  assert.equal(gesture(results, "encoder-long").page.menu, "submenu1");
  const failed = simulate(simulate(searching, { scan: "failed" }), { completeScan: true });
  assert.match(failed.notice, /Falló/);
  assert.equal(failed.page.menu, "submenu1");
});

test("las ruedas diferenciales avanzan, revierten y contragiran con la pose", () => {
  const origin = { x: 0, z: 0, theta: 0 };
  const forward = { ...origin, z: -0.2 };
  assert.deepEqual(differentialWheelTravel(origin, forward, .2), { left: .2, right: .2 });
  assert.deepEqual(differentialWheelTravel(forward, origin, .2), { left: -.2, right: -.2 });
  const turn = differentialWheelTravel(origin, { ...origin, theta: Math.PI / 2 }, .2);
  assert.ok(turn.left > 0 && turn.right < 0);
  assert.ok(Math.abs(turn.left + turn.right) < 1e-10);
  const wrap = differentialWheelTravel({ ...origin, theta: Math.PI - .01 }, { ...origin, theta: -Math.PI + .01 }, .2);
  assert.ok(Math.abs(wrap.left - .002) < 1e-10);
});
