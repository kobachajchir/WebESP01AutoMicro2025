import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isLocalOledScreen, nextOledDelay, OLED_MAX_RETRIES, OLED_POLL_MS, OLED_RETRY_MS,
  readOledTarget, sameOledInputTarget,
} from "../src/features/oledMirror/liveOledState.ts";

test("Al cambiar ignores cursor motion but a remote input checks the exact selection and window", () => {
  const before = readOledTarget({ screenCode: 0x010201, selectedIndex: 2, itemCount: 6, firstVisibleIndex: 0, visibleCount: 3 })!;
  const after = readOledTarget({ screenCode: 0x010201, selectedIndex: 3, itemCount: 6, firstVisibleIndex: 1, visibleCount: 3 })!;
  assert.equal(before.view, after.view);
  assert.equal(sameOledInputTarget(before, after), false);
  assert.equal(sameOledInputTarget(before, { ...before, firstVisible: 1 }), false);
  assert.equal(sameOledInputTarget(before, before), true);
});

test("view changes include a different ID, quick card, or confirmation on the same code", () => {
  assert.notEqual(readOledTarget({ screenCode: 0x010101 })?.view, readOledTarget({ screenCode: 0x010102 })?.view);
  assert.notEqual(readOledTarget({ screenCode: 0x010106, card: 2 })?.view, readOledTarget({ screenCode: 0x010106, card: 3 })?.view);
  assert.notEqual(readOledTarget({ screenCode: 0x050501, confirmYes: false })?.view, readOledTarget({ screenCode: 0x050501, confirmYes: true })?.view);
});

test("screen.current and contextual reports agree when a non-menu view has no selection", () => {
  const before = readOledTarget({ screenCode: 0x010101, itemsCount: 0 })!;
  const after = readOledTarget({ screen_code: 0x010101 });
  assert.equal(sameOledInputTarget(before, after), true);
  assert.equal(sameOledInputTarget(before, null), false);
  assert.equal(readOledTarget({ screenCode: 0 }), null);
});

test("periodic reads continue, while Al cambiar is idle after a stable capture or error", () => {
  assert.equal(nextOledDelay("periodic", "ready", 0), OLED_POLL_MS);
  assert.equal(nextOledDelay("change", "ready", 0), null);
  assert.equal(nextOledDelay("change", "error", 0), null);
  assert.equal(nextOledDelay("change", "private", 0), null);
  assert.equal(nextOledDelay("change", "waiting", 0), OLED_RETRY_MS);
  assert.equal(nextOledDelay("change", "waiting", OLED_MAX_RETRIES), null);
});

test("local-only permissions, editor, keyboards and diagnostics are hidden before polling", () => {
  for (const code of [0x090101, 0x090102, 0x070201, 0x030503, 0x080104, 0x02020f]) {
    assert.equal(isLocalOledScreen(code), true);
  }
  assert.equal(isLocalOledScreen(0x010101, 4), true);
  assert.equal(isLocalOledScreen(0x010101, 2), false);
});
