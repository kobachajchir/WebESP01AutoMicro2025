import { useMemo } from "react";
import { useThree } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import AppLoadingScreen from "./AppLoadingScreen";
import { useModelAssetProgress } from "../hooks/useModelAssetProgress";
import { LOCAL_AUTO_MICRO_MODEL_URL } from "../utils/localModel";

export default function ModelLoadingScreen({
  visible,
  customLabel,
  failed = false,
}: {
  visible: boolean;
  customLabel?: string;
  failed?: boolean;
}) {
  const { gl } = useThree();
  const portal = useMemo(() => ({ current: gl.domElement.parentElement! }), [gl]);
  // AMI-20261124-03: avance real de la descarga compartida del modelo.
  const progress = useModelAssetProgress(LOCAL_AUTO_MICRO_MODEL_URL);
  if (!visible) return null;
  const progressLabel = !failed && progress.status === "downloading"
    ? ` · ${progress.percent != null ? `${progress.percent}% · ` : ""}${progress.text}`.replace(/ · $/, "")
    : "";
  return (
    <Html
      fullscreen
      portal={portal}
      zIndexRange={[20, 20]}
      calculatePosition={(_object, _camera, size) => [size.width / 2, size.height / 2]}
      style={{ pointerEvents: "none" }}
    >
      <AppLoadingScreen
        label={`${customLabel ?? "Cargando modelo 3D local"}${progressLabel}`}
        className="model-loading-screen"
        showSpinner={!failed}
      />
    </Html>
  );
}
