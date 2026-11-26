import { useLayoutEffect, useRef } from "react";
import { OLED_HEIGHT, OLED_WIDTH, paintOledFrame } from "./oledMirror";

export default function OledMirrorCanvas({ pixels }: { pixels: Uint8Array }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const context = canvas.current?.getContext("2d", { alpha: false });
    if (!context) return;
    const image = context.createImageData(OLED_WIDTH, OLED_HEIGHT);
    paintOledFrame(pixels, image.data);
    context.putImageData(image, 0, 0);
  }, [pixels]);

  return <canvas ref={canvas} width={OLED_WIDTH} height={OLED_HEIGHT}
    role="img" aria-label="Framebuffer OLED de F4"
    className="block aspect-[2/1] w-full rounded-md border border-cyan-300/30"
    style={{ imageRendering: "pixelated" }} />;
}
