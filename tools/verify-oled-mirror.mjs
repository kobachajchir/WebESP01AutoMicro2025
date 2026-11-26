import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { paintOledFrame, readOledFrame } from "../src/features/oledMirror/oledMirror.ts";

const f4 = resolve(process.argv[2] ?? "../../FirmwareF4");
const temp = mkdtempSync(join(tmpdir(), "automicro-oled-parity-"));
try {
  const fixture = join(temp, process.platform === "win32" ? "fixture.exe" : "fixture");
  execFileSync(process.env.CC || "gcc", [
    "-std=c11", "-ffunction-sections", "-fdata-sections", "-Wl,--gc-sections",
    "-I", join(f4, "Core/Inc"),
    join(f4, "Tests/host/oled_mirror_fixture.c"),
    ...["ssd1306.c", "fonts.c", "oled_mirror.c"].map(file => join(f4, "Core/Src", file)),
    "-lm", "-o", fixture,
  ], { stdio: "inherit" });
  const lines = execFileSync(fixture, { encoding: "utf8" }).trim().split(/\r?\n/);
  assert.equal(lines.length % 7, 0);
  assert.ok(lines.length >= 7);
  for (let i = 0; i < lines.length; i += 7) {
    const [name, expected, ...parts] = lines.slice(i, i + 7);
    const request = async (index, generation) => {
      const raw = Buffer.from(parts[index], "hex");
      const receivedGeneration = raw.readUInt32LE(6);
      assert.ok(index === 0 || generation === receivedGeneration);
      return {
        status: raw[0], part: raw[1], screenCode: raw.readUInt32LE(2),
        generation: receivedGeneration, pixelsHex: raw.subarray(10).toString("hex"),
      };
    };
    const result = await readOledFrame(request);
    assert.equal(result.state, "ready");
    assert.equal(expected.length, 8192);
    const rgba = new Uint8ClampedArray(expected.length * 4);
    paintOledFrame(result.frame.pixels, rgba);
    for (let pixel = 0; pixel < expected.length; pixel++) {
      const shade = expected[pixel] === "1" ? 255 : 0;
      assert.deepEqual([...rgba.subarray(pixel * 4, pixel * 4 + 4)], [shade, shade, shade, 255],
        `${name}: pixel (${pixel % 128}, ${Math.floor(pixel / 128)})`);
    }
    let unchangedCalls = 0;
    const unchanged = await readOledFrame(async (part, generation) => {
      unchangedCalls++;
      return { status: 4, part, generation, screenCode: result.frame.screenCode };
    }, result.frame);
    assert.strictEqual(unchanged.frame, result.frame);
    assert.equal(unchangedCalls, 1);
    const mixed = await readOledFrame(async (part, generation) => ({
      ...await request(part, generation),
      ...(part === 1 ? { generation: generation + 1 } : {}),
    }));
    assert.equal(mixed.state, "waiting");
    const localOnly = await readOledFrame(async (part, generation) => part === 1
      ? { status: 2, part, generation: 0, screenCode: 0x090102 }
      : request(part, generation));
    assert.equal(localOnly.state, "private");
    console.log(`${name}: 8192/8192 píxeles iguales`);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
