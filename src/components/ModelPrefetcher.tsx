import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { fetchModelAsset, formatModelProgress, modelProgressPercent, subscribeModelAsset } from "../utils/modelAssetStore";
import { LOCAL_AUTO_MICRO_MODEL_URL } from "../utils/localModel";

/**
 * Precarga del modelo 3D (AMI-20261124-03, adaptado de AFR2-20261111-03).
 *
 * Las paginas con modelo tardaban porque el GLB (~0,9 MB) se pedia recien al
 * entrar. Ahora, cuando la pagina lleva PREFETCH_DELAY_MS visible y el
 * navegador ya descargo el resto de la app, se baja una sola vez en segundo
 * plano y el avance se muestra en un toast. Los canvas reutilizan la misma
 * descarga (modelAssetStore), asi el ESP no atiende dos a la vez.
 */
const PREFETCH_DELAY_MS = 4_000;
const TOAST_ID = "model-prefetch";

export default function ModelPrefetcher() {
  const started = useRef(false);

  useEffect(() => {
    let timer = 0;
    let unsubscribe: (() => void) | null = null;

    const start = () => {
      if (started.current) return;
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
    };
  }, []);

  return null;
}
