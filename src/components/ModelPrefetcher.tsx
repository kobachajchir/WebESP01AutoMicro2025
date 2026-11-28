import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { fetchModelAsset, formatModelProgress, getModelAssetState, modelProgressPercent, subscribeModelAsset } from "../utils/modelAssetStore";
import { LOCAL_AUTO_MICRO_MODEL_URL } from "../utils/localModel";

/**
 * Precarga del modelo 3D (AMI-20261124-03, adaptado de AFR2-20261111-03).
 *
 * El dashboard monta este componente cuando se apunta a una vista 3D.
 * El canvas comparte la descarga del GLB y muestra el progreso al entrar.
 */
const PREFETCH_DELAY_MS = 150;
const TOAST_ID = "model-prefetch";

export default function ModelPrefetcher() {
  const started = useRef(false);

  useEffect(() => {
    let timer = 0;
    let unsubscribe: (() => void) | null = null;

    const start = () => {
      if (started.current) return;
      const { status } = getModelAssetState(LOCAL_AUTO_MICRO_MODEL_URL);
      if (status === "ready" || status === "downloading") return;
      started.current = true;
      unsubscribe?.();
      unsubscribe = subscribeModelAsset(LOCAL_AUTO_MICRO_MODEL_URL, (state) => {
        if (state.status === "downloading") {
          const percent = modelProgressPercent(state);
          const detail = formatModelProgress(state);
          toast.loading(
            `Descargando modelo 3D${percent != null ? ` · ${percent}%` : ""}`,
            { id: TOAST_ID, description: [detail, state.attempt > 1 ? `intento ${state.attempt}` : ""].filter(Boolean).join(" · ") },
          );
        } else if (state.status === "ready") {
          toast.success("Modelo 3D listo", { id: TOAST_ID, description: formatModelProgress(state), duration: 2_000 });
        } else if (state.status === "error") {
          toast.error("No se pudo precargar el modelo 3D", {
            id: TOAST_ID,
            description: "Se volvera a intentar al abrir una vista 3D.",
          });
        }
      });
      void fetchModelAsset(LOCAL_AUTO_MICRO_MODEL_URL).catch(() => {
        // El error ya se informo en el toast; la vista 3D reintenta al montar.
        started.current = false;
      });
    };

    const schedule = () => {
      window.clearTimeout(timer);
      if (document.visibilityState === "visible") {
        timer = window.setTimeout(start, PREFETCH_DELAY_MS);
      }
    };

    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
      unsubscribe?.();
      if (unsubscribe) toast.dismiss(TOAST_ID);
    };
  }, []);

  return null;
}
