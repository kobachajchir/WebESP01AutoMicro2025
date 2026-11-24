import { useEffect, useState } from "react";
import {
  formatModelProgress,
  getModelAssetState,
  modelProgressPercent,
  subscribeModelAsset,
  type ModelAssetState,
} from "../utils/modelAssetStore";

export interface ModelAssetProgress extends ModelAssetState {
  percent: number | null;
  text: string;
}

/** Estado de la descarga compartida de un modelo (AMI-20261124-03). */
export function useModelAssetProgress(url: string): ModelAssetProgress {
  const [state, setState] = useState<ModelAssetState>(() => getModelAssetState(url));

  useEffect(() => {
    setState(getModelAssetState(url));
    return subscribeModelAsset(url, setState);
  }, [url]);

  return { ...state, percent: modelProgressPercent(state), text: formatModelProgress(state) };
}
