import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ComponentRef, ReactNode } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { type GLTF } from "three/addons/loaders/GLTFLoader.js";
import * as THREE from "three";
import PageHeader from "../components/PageHeader";
import SectionStatusStrip from "../components/SectionStatusStrip";
import SensorDisclosure from "../components/SensorDisclosure";
import SimulatedBadge from "../components/SimulatedBadge";
import TransportActionButton from "../components/TransportActionButton";
import IrObjectDetectionMarkers from "../components/IrObjectDetectionMarkers";
import { useIrEmitters } from "../contexts/IrEmittersContext";
import { useUser } from "../contexts/UserContext";
import { buildIrForwardCalibration } from "../features/ir/irCalibration";
import { loadStoredIrCalibrationProfile } from "../features/ir/irCalibrationStorage";
import { estimateIrObjectAxialDetections, type IrObjectAxialDetections } from "../features/ir/irObjectModel";
import { useWebSocket } from "../hooks/useWebSocket";
import {
  getEspConnectionDetail,
  getEspConnectionLabel,
  useEspWifiStatus,
} from "../contexts/EspWifiStatusContext";
import {
  F4_STREAM_LIMITS,
  IR_SENSOR_ORDER,
  normalizeStreamPeriodMs,
  parseIrData,
} from "../protocol/f4Payloads";
import type { IrSensorKey, IrSnapshot } from "../protocol/f4Payloads";
import { useSensorSubscription } from "../hooks/useSensorSubscription";
import { getSharedDracoLoader, ResilientGLTFLoader } from "../utils/dracoLoader";
import ModelLoadingScreen from "../components/ModelLoadingScreen";
import ModelLoadBoundary from "../components/ModelLoadBoundary";
import WebGLCanvas from "../components/WebGLCanvas";
import { LOCAL_AUTO_MICRO_MODEL_URL } from "../utils/localModel";
import { IR_MAX_RANGE_CM, MODEL_GROUND_Y_M } from "../features/ir/irEmitterGeometry";
import Modal from "../components/modal";
import LineFollowPanel from "../features/lineFollow/LineFollowPanel";
import ThemeModeToggleCard from "../components/ThemeModeToggleCard";
import { useReducedMotion } from "framer-motion";
import { curvatureText, shapeTrack } from "../features/lineFollow/lineTrack";
import { differentialWheelTravel } from "../features/lineFollow/wheelTravel";
import { toast } from "sonner";

type CameraMode = "top" | "iso" | "chase" | "orbit";
type RenderMode = "points" | "ribbon";
type SampleSource = "real" | "simulado";

type TrackPose = {
  x: number;
  z: number;
  theta: number;
  seq: number;
};

type TrackPoint = {
  id: string;
  seq: number;
  x: number;
  z: number;
  confidence: number;
  lateralErrorMm: number;
  source: SampleSource;
  segmentId: number;
  tsHostMs: number;
};

type ObstaclePoint = {
  id: string;
  seq: number;
  x: number;
  z: number;
  confidence: number;
  label: string;
  source: SampleSource;
};

type StreamState = {
  active: boolean;
  pending: boolean;
  packets: number;
  lastSeq: number | null;
  updatedAt: number | null;
  statusText: string;
  lastFrameHex: string;
};

const DEFAULT_IR_PERIOD_MS = 50;
const IR_STREAM_LIMITS = { ...F4_STREAM_LIMITS, PAYLOAD_BYTES: 56 } as const;
const normalizeIrStreamPeriodMs = normalizeStreamPeriodMs;
const TRACK_SENSOR_PITCH_MM = 18;
const TRACK_SENSOR_FRONT_OFFSET_M = 0.105;
const TRACK_STEP_REAL_M = 0.016;
const TRACK_STEP_SIM_M = 0.024;
const MAX_TRACK_POINTS = 1800;
const MAX_OBSTACLES = 260;
const MIN_CONFIDENCE_TO_MAP = 0.6;
const MIN_POINT_SEPARATION_M = 0.008;
const OBJECT_TRIGGER_NORM = 900;
const IR_NORM_MAX = 4095;

const LINE_CHANNELS: Array<{
  key: IrSensorKey;
  label: string;
  shortLabel: string;
}> = [
  { key: "lineLeft", label: "Línea izquierda", shortLabel: "IZQ" },
  { key: "lineCenter", label: "Línea centro", shortLabel: "CTR" },
  { key: "lineRight", label: "Línea derecha", shortLabel: "DER" },
];

const OBJECT_CHANNELS: Array<{
  key: IrSensorKey;
  label: string;
  shortLabel: string;
  bearingDeg: number;
}> = [
  { key: "objectLeft45", label: "Objeto izq. 45", shortLabel: "I45", bearingDeg: -45 },
  { key: "objectLeftCenter", label: "Objeto izq. centro", shortLabel: "IC", bearingDeg: -16 },
  { key: "objectCenter", label: "Objeto centro", shortLabel: "C", bearingDeg: 0 },
  { key: "objectRightCenter", label: "Objeto der. centro", shortLabel: "DC", bearingDeg: 16 },
  { key: "objectRight45", label: "Objeto der. 45", shortLabel: "D45", bearingDeg: 45 },
];

export default function TrackFollowerSection() {
  const { connected, mockMode, subscribeEvent } = useWebSocket();
  const { stmAuth } = useUser();
  const { state: emitters } = useIrEmitters();
  const modelUrl = LOCAL_AUTO_MICRO_MODEL_URL;
  const poseRef = useRef<TrackPose>({ x: 0, z: 0, theta: 0, seq: 0 });
  const firmwareOriginRef = useRef<{ x: number; z: number } | null>(null);
  const segmentRef = useRef(0);
  const lastPointRef = useRef<TrackPoint | null>(null);
  const demoSeqRef = useRef(0);

  const [, setOpenInfoModal] = useState(false);
  const [openSettingsModal, setOpenSettingsModal] = useState(false);
  const [irPeriodMs, setIrPeriodMs] = useState(DEFAULT_IR_PERIOD_MS);
  const [cameraMode, setCameraMode] = useState<CameraMode | null>("chase");
  const handleManualCameraChange = useCallback(() => setCameraMode(null), []);
  // AMI-20261124-08: la pista continua es la vista por defecto, como en AFR2.
  const [renderMode, setRenderMode] = useState<RenderMode>("ribbon");
  const [debugSensors, setDebugSensors] = useState(false);
  const irForwardCalibration = useMemo(() => buildIrForwardCalibration(loadStoredIrCalibrationProfile()), []);
  const [simulationEnabled, setSimulationEnabled] = useState(false);
  const [simulationMotion, setSimulationMotion] = useState(true);
  const [simulationObjects, setSimulationObjects] = useState(true);
  const [simulationPeriodMs, setSimulationPeriodMs] = useState(100);
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [trackPoints, setTrackPoints] = useState<TrackPoint[]>([]);
  const shapedTrack = useMemo(() => shapeTrack(trackPoints.slice(-420)), [trackPoints]);
  const trackCurvature = shapedTrack.curvature;
  const [obstacles, setObstacles] = useState<ObstaclePoint[]>([]);
  const [pose, setPose] = useState<TrackPose>(() => poseRef.current);
  const [wheelEpoch, setWheelEpoch] = useState(0);
  const [lastIr, setLastIr] = useState<IrSnapshot>(() =>
    createIdleTrackIrSnapshot(DEFAULT_IR_PERIOD_MS),
  );
  const [stream, setStream] = useState<StreamState>({
    active: false,
    pending: false,
    packets: 0,
    lastSeq: null,
    updatedAt: null,
    statusText: "IR real detenido. Simulación local disponible.",
    lastFrameHex: "",
  });
  const [streamRequested, setStreamRequested] = useState(false);
  const streamRequestedRef = useRef(false);
  const irSampleConfirmedRef = useRef(false);
  const irSubscription = useSensorSubscription(
    "ir",
    streamRequested && !simulationEnabled,
    irPeriodMs,
  );
  const [seqGapCount, setSeqGapCount] = useState(0);
  const [lineLostCount, setLineLostCount] = useState(0);

  const latestLine = useMemo(() => deriveLineObservation(lastIr), [lastIr]);
  const objectDetections = useMemo(() => estimateIrObjectAxialDetections(
    lastIr.norm, IR_MAX_RANGE_CM, irForwardCalibration,
    lastIr.status === 0 && stream.updatedAt !== null &&
      (simulationEnabled || (connected && !mockMode && stmAuth.authenticated &&
        streamRequested && stream.active && irSampleConfirmedRef.current)),
  ), [lastIr, irForwardCalibration, simulationEnabled, connected, mockMode,
    stmAuth.authenticated, streamRequested, stream.active, stream.updatedAt]);
  const mappingMode = simulationEnabled ? "Simulación local" : connected ? "IR real" : "Sin conexión";
  const mapQuality =
    latestLine.confidence >= 0.78 && !lastIr.ambiguous
      ? "Alta"
      : latestLine.confidence >= MIN_CONFIDENCE_TO_MAP
        ? "Media"
        : "Sin línea";

  const consumeSnapshot = useCallback(
    (snapshot: IrSnapshot, source: SampleSource) => {
      setLastIr(snapshot);
      setStream((current) => {
        const nextSeq = snapshot.sampleSeq;
        const hasGap =
          source === "real" &&
          current.lastSeq !== null &&
          nextSeq !== ((current.lastSeq + 1) & 0xffff);

        if (hasGap) {
          setSeqGapCount((count) => count + 1);
        }

        return {
          ...current,
          active: true,
          pending: false,
          packets: current.packets + 1,
          lastSeq: nextSeq,
          updatedAt: Date.now(),
          statusText:
            source === "real"
              ? "IR_STREAM recibido para mapeo de pista."
              : "Muestra simulada de seguidor de pista.",
        };
      });

      if (paused) {
        return;
      }

      if (source === "real" && snapshot.pose !== undefined) {
        if (snapshot.pose === null) {
          if (lastPointRef.current) segmentRef.current += 1;
          lastPointRef.current = null;
          return;
        }
        firmwareOriginRef.current ??= { x: snapshot.pose.x, z: snapshot.pose.z };
        poseRef.current = {
          x: snapshot.pose.x - firmwareOriginRef.current.x,
          z: snapshot.pose.z - firmwareOriginRef.current.z,
          theta: snapshot.pose.theta,
          seq: snapshot.sampleSeq,
        };
        setPose(poseRef.current);
      }

      const observation = deriveLineObservation(snapshot);
      if (!observation.present || observation.confidence < MIN_CONFIDENCE_TO_MAP) {
        segmentRef.current += 1;
        lastPointRef.current = null;
        setLineLostCount((count) => count + 1);
        return;
      }

      const point = source === "simulado" && !simulationMotion ? null : integrateTrackPoint(snapshot, observation, source);
      if (!point && (source !== "simulado" || simulationMotion)) {
        return;
      }

      if (point) setTrackPoints((current) => {
        const next = [...current, point];
        return next.length > MAX_TRACK_POINTS ? next.slice(-MAX_TRACK_POINTS) : next;
      });

      const obstacle = projectObstacle(snapshot, source, poseRef.current);
      if (obstacle) {
        setObstacles((current) => {
          const next = [...current, obstacle];
          return next.length > MAX_OBSTACLES ? next.slice(-MAX_OBSTACLES) : next;
        });
      }
    },
    [paused, simulationMotion],
  );

  useEffect(() => {
    const offIr = subscribeEvent("irSample", ({ data }) => {
      if (!streamRequestedRef.current) return;
      try {
        irSampleConfirmedRef.current = true;
        consumeSnapshot(parseIrData(data), "real");
      } catch (cause) {
        setStream((current) => ({
          ...current,
          statusText: cause instanceof Error ? cause.message : "Payload IR API v1 invalido.",
        }));
      }
    });
    return offIr;
  }, [consumeSnapshot, subscribeEvent]);

  useEffect(() => {
    if (simulationEnabled) return;
    const confirmedBySample = irSampleConfirmedRef.current;
    setStream((current) => ({
      ...current,
      active: irSubscription.error && !confirmedBySample ? false : irSubscription.active || current.active,
      pending: irSubscription.error ? false : irSubscription.state === "subscribing" && !current.active,
      statusText: irSubscription.error
        ? confirmedBySample
          ? "IR activo confirmado por muestras; no llego el ACK final."
          : irSubscription.error.message
        : irSubscription.active
          ? "Suscripcion IR compartida confirmada por F4."
          : current.statusText,
    }));
  }, [simulationEnabled, irSubscription.active, irSubscription.error, irSubscription.state]);

  useEffect(() => {
    if (!irSubscription.error || irSampleConfirmedRef.current) return;
    streamRequestedRef.current = false;
    setStreamRequested(false);
  }, [irSubscription.error]);

  useEffect(() => {
    if (!connected) {
      setStream((current) => ({
        ...current,
        active: false,
        pending: false,
        statusText: simulationEnabled
          ? "Sin WebSocket real. Simulación local activa."
          : "Sin WebSocket real. IR real no disponible.",
      }));
    }
  }, [connected, simulationEnabled]);

  useEffect(() => {
    if (!simulationEnabled) {
      return;
    }

    const timer = window.setInterval(() => {
      demoSeqRef.current = (demoSeqRef.current + 1) & 0xffff;
      consumeSnapshot(createSimulatedTrackIrSnapshot(demoSeqRef.current, simulationPeriodMs, simulationObjects), "simulado");
    }, simulationPeriodMs);

    return () => window.clearInterval(timer);
  }, [consumeSnapshot, simulationPeriodMs, simulationEnabled, simulationObjects]);

  function handleSimulationToggle() {
    const next = !simulationEnabled;
    setSimulationEnabled(next);
    setWheelEpoch(value => value + 1);
    segmentRef.current += 1;
    lastPointRef.current = null;
    if (next) {
      streamRequestedRef.current = false;
      irSampleConfirmedRef.current = false;
      setStreamRequested(false);
      setSimulationMotion(true);
      setSimulationObjects(true);
      setPaused(false);
    } else {
      setTrackPoints((current) => current.filter((point) => point.source !== "simulado"));
      setObstacles((current) => current.filter((obstacle) => obstacle.source !== "simulado"));
    }
    setLastIr(createIdleTrackIrSnapshot(next ? simulationPeriodMs : irPeriodMs));
    setStream((current) => ({ ...current, active: false, pending: false, updatedAt: null,
      statusText: next ? "Simulación local encendida." : "Simulación apagada. IR real listo para iniciar." }));
  }

  function integrateTrackPoint(
    snapshot: IrSnapshot,
    observation: LineObservation,
    source: SampleSource,
  ): TrackPoint | null {
    const currentPose = poseRef.current;
    const step = source === "simulado" ? TRACK_STEP_SIM_M : TRACK_STEP_REAL_M;
    const correction = clamp(observation.lateralM * -2.4, -0.045, 0.045);
    const useFirmwarePose = source === "real" && snapshot.pose != null;
    const nextTheta = useFirmwarePose ? currentPose.theta : currentPose.theta + correction;
    const forward = {
      x: Math.sin(nextTheta),
      z: -Math.cos(nextTheta),
    };
    const right = {
      x: Math.cos(nextTheta),
      z: Math.sin(nextTheta),
    };
    const nextPose = {
      x: currentPose.x + (useFirmwarePose ? 0 : forward.x * step),
      z: currentPose.z + (useFirmwarePose ? 0 : forward.z * step),
      theta: nextTheta,
      seq: snapshot.sampleSeq,
    };
    const linePoint = {
      x:
        nextPose.x +
        forward.x * TRACK_SENSOR_FRONT_OFFSET_M +
        right.x * observation.lateralM,
      z:
        nextPose.z +
        forward.z * TRACK_SENSOR_FRONT_OFFSET_M +
        right.z * observation.lateralM,
    };

    const last = lastPointRef.current;
    if (
      last &&
      Math.hypot(linePoint.x - last.x, linePoint.z - last.z) < MIN_POINT_SEPARATION_M
    ) {
      poseRef.current = nextPose;
      setPose(nextPose);
      return null;
    }

    poseRef.current = nextPose;
    setPose(nextPose);

    const point: TrackPoint = {
      id: `${source}-${snapshot.sampleSeq}-${Date.now()}`,
      seq: snapshot.sampleSeq,
      x: linePoint.x,
      z: linePoint.z,
      confidence: observation.confidence,
      lateralErrorMm: snapshot.lateralErrorMm,
      source,
      segmentId: segmentRef.current,
      tsHostMs: Date.now(),
    };

    lastPointRef.current = point;
    return point;
  }

  function sendIrStream(enable: boolean) {
    const normalizedPeriod = normalizeIrStreamPeriodMs(irPeriodMs);
    setIrPeriodMs(normalizedPeriod);
    if (enable) {
      setSimulationEnabled(false);
    }
    streamRequestedRef.current = enable;
    irSampleConfirmedRef.current = false;
    setStreamRequested(enable);

    setStream((current) => ({
      ...current,
      pending: true,
      statusText: enable
        ? `Solicitando IR compartido cada ${normalizedPeriod} ms.`
        : "Liberando IR de la vista seguidor; otros consumidores se conservan.",
    }));
    toast.info(enable ? "Streaming de sensores IR iniciado" : "Streaming de sensores IR detenido");
  }

  function resetSession() {
    setWheelEpoch(value => value + 1);
    firmwareOriginRef.current = null;
    poseRef.current = { x: 0, z: 0, theta: 0, seq: 0 };
    segmentRef.current = 0;
    lastPointRef.current = null;
    setPose(poseRef.current);
    setTrackPoints([]);
    setObstacles([]);
    setSeqGapCount(0);
    setLineLostCount(0);
    setRecording(false);
    toast.info("Mapeo y trayectoria reiniciados");
  }

  function exportNdjson() {
    const manifest = {
      type: "track-follower-session",
      schemaVersion: 1,
      exportedAtIso: new Date().toISOString(),
      source: mappingMode,
      robot: {
        lineSensorCount: 3,
        lineSensorPitchMm: TRACK_SENSOR_PITCH_MM,
        lineSensorOffsetM: TRACK_SENSOR_FRONT_OFFSET_M,
        odometry: "pendiente en firmware/web protocol",
      },
      counters: {
        trackPoints: trackPoints.length,
        obstacles: obstacles.length,
        seqGaps: seqGapCount,
        lineLost: lineLostCount,
      },
    };
    const lines = [
      JSON.stringify({ kind: "manifest", manifest }),
      ...trackPoints.map((point) => JSON.stringify({ kind: "trackPoint", ...point })),
      ...obstacles.map((obstacle) => JSON.stringify({ kind: "obstacle", ...obstacle })),
    ];
    const blob = new Blob([`${lines.join("\n")}\n`], {
      type: "application/x-ndjson;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `seguidor-pista-${new Date().toISOString().replace(/[:.]/g, "-")}.ndjson`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    toast.success(`Sesión exportada (${trackPoints.length} puntos capturados)`);
  }

  return (
    <section className="track-dashboard-shell">
      <div className="track-dashboard-grid-bg" aria-hidden="true" />
      <div className="track-dashboard-frame">
        <PageHeader
          className="app-page-header home-page-header track-page-header"
          titleOverride="Seguidor de pista"
          setOpenSettingsModal={setOpenSettingsModal}
          setOpenInfoModal={setOpenInfoModal}
        />

        <LineFollowPanel />

        <TrackStatusStrip
          connected={connected}
          stream={stream}
          mappingMode={mappingMode}
          mapQuality={mapQuality}
          latestLine={latestLine}
          pointCount={trackPoints.length}
          obstaclesCount={obstacles.length}
          seqGapCount={seqGapCount}
        />

        <div className="track-dashboard-main">
          <section className="track-map-panel" aria-labelledby="track-map-heading">
            <div className="track-map-panel__header">
              <div>
                <div className="track-map-source">
                  <span className="track-kicker">Mapa en vivo</span>
                  {simulationEnabled ? <SimulatedBadge description="Pista, movimiento y objetos locales" /> : null}
                </div>
                <h2 id="track-map-heading">Reconstrucción visual de la pista</h2>
              </div>
              <div className="track-map-panel__modes">
                <SegmentButton
                  active={cameraMode === "top"}
                  label="Top"
                  onClick={() => setCameraMode("top")}
                />
                <SegmentButton
                  active={cameraMode === "iso"}
                  label="ISO"
                  onClick={() => setCameraMode("iso")}
                />
                <SegmentButton
                  active={cameraMode === "chase"}
                  label="Trasera"
                  onClick={() => setCameraMode("chase")}
                />
                <SegmentButton
                  active={cameraMode === "orbit"}
                  label="Órbita"
                  onClick={() => setCameraMode("orbit")}
                />
              </div>
            </div>

            <div className="track-canvas-wrap">
              <TrackMapScene
                modelUrl={modelUrl}
                points={trackPoints}
                shape={shapedTrack}
                obstacles={obstacles}
                pose={pose}
                wheelEpoch={wheelEpoch}
                cameraMode={cameraMode}
                onManualCameraChange={handleManualCameraChange}
                renderMode={renderMode}
                debugSensors={debugSensors && (simulationEnabled || emitters?.objects !== false)}
                objectDetections={objectDetections}
                latestLine={latestLine}
              />
              <div className="track-canvas-overlay-group">
                <div className="track-canvas-overlay">
                  <span>{curvatureText(trackCurvature)}</span>
                  <span>Frente físico: lado TCRT</span>
                  <strong>
                    {latestLine.present
                      ? `${Math.round(latestLine.confidence * 100)}% confianza`
                      : "Línea no detectada"}
                  </strong>
                </div>
              </div>
            </div>

            <p className="track-camera-help" role="status">
              {cameraMode === null ? "Vista libre · " : ""}Ctrl + arrastrar para desplazar la cámara. Elegí una vista para volver a su posición inicial.
            </p>

            <div className="track-transport-row">
              <TrackActionButton
                title={streamRequested ? "Detener IR" : "Iniciar IR"}
                subtitle={simulationEnabled ? "Apagá la simulación" : connected ? `${irPeriodMs} ms` : "Requiere conexión"}
                tone={streamRequested ? "rose" : "cyan"}
                disabled={!connected || mockMode || !stmAuth.authenticated || simulationEnabled}
                onClick={() => sendIrStream(!streamRequested)}
              />
              <TrackActionButton
                title={recording ? "Grabando" : "Grabar"}
                subtitle="Sesión local"
                tone={recording ? "emerald" : "muted"}
                onClick={() => setRecording((current) => !current)}
              />
              <TrackActionButton
                title={paused ? "Continuar" : "Pausar"}
                subtitle="Mapeo host"
                tone={paused ? "cyan" : "muted"}
                onClick={() => setPaused((current) => !current)}
              />
              <TrackActionButton
                title="Reset"
                subtitle="Origen + path"
                tone="muted"
                onClick={resetSession}
              />
              <TrackActionButton
                title="Exportar"
                subtitle="NDJSON"
                tone="cyan"
                disabled={trackPoints.length === 0}
                onClick={exportNdjson}
              />
            </div>
            <section className="track-tools-panel" aria-label="Herramientas del seguidor">
              <ConsoleGroup title="Herramientas">
                <div className="track-tools-render-choice">
                  <span>Representación de pista</span>
                  <div className="track-map-panel__modes track-render-selector" role="group" aria-label="Representación de pista">
                    <SegmentButton label="Puntos" active={renderMode === "points"} onClick={() => setRenderMode("points")} />
                    <SegmentButton label="Ribbon" active={renderMode === "ribbon"} onClick={() => setRenderMode("ribbon")} />
                  </div>
                </div>
                <InlineToggle label="Debug sensores" active={debugSensors} onClick={() => setDebugSensors((value) => !value)} />
                <label className="track-number-control">
                  <span>IR período</span>
                  <input type="number" min={IR_STREAM_LIMITS.MIN_PERIOD_MS} max={IR_STREAM_LIMITS.MAX_PERIOD_MS}
                    value={irPeriodMs} onChange={(event) => setIrPeriodMs(normalizeIrStreamPeriodMs(Number(event.target.value)))} />
                  <strong>ms</strong>
                </label>
                <p className="track-tools-note">Debug muestra las mismas burbujas por sensor que MPU + IR, con la calibración guardada. Las distancias son estimadas.</p>
              </ConsoleGroup>
            </section>
          </section>

          <aside className="track-side-panel">
            <PanelCard title="Sensores de línea" kicker="TCRT [0, 4095]">
              <SensorBars snapshot={lastIr} />
              <div className="track-line-summary">
                <StatusPair label="Patrón" value={formatHexByte(lastIr.linePattern)} />
                <StatusPair label="Error lateral" value={`${formatDecimal(lastIr.lateralErrorMm, 1)} mm`} />
                <StatusPair label="Ancho detectado" value={`${lastIr.lineWidthMm} mm`} />
                <StatusPair label="Ambiguo" value={lastIr.ambiguous ? "Sí" : "No"} tone={lastIr.ambiguous ? "error" : "ok"} />
              </div>
            </PanelCard>

            <PanelCard title="Sesión" kicker="Buffer local">
              <StatusPair label="Modo" value={mappingMode} tone={simulationEnabled ? "info" : connected ? "ok" : "muted"} />
              <StatusPair label="Puntos" value={String(trackPoints.length)} tone="ok" />
              <StatusPair label="Obstáculos" value={String(obstacles.length)} />
              <StatusPair label="Cortes de línea" value={String(lineLostCount)} tone={lineLostCount > 0 ? "warn" : "ok"} />
              <StatusPair label="Saltos seq" value={String(seqGapCount)} tone={seqGapCount > 0 ? "warn" : "ok"} />
            </PanelCard>

            <PanelCard title="Modelo de mapeo" kicker="Contrato actual">
              <p className="track-note">
                La cinta combina los sensores IR con la estimación inercial de la F4 cuando está disponible.
              </p>
              <StatusPair label="Pose usada" value={simulationEnabled ? "Simulación" : lastIr.pose
                ? "Estimación F4" : lastIr.pose === null ? "Sin pose válida" : "Estimación Web (firmware anterior)"} tone="info" />
              <StatusPair label="Separación mínima" value="8 mm" />
              <StatusPair label="Confianza mínima" value="60%" />
            </PanelCard>
            <PanelCard title="Diagnóstico" kicker="Estado del flujo IR">
              <StatusPair label="Último seq" value={stream.lastSeq === null ? "--" : String(stream.lastSeq)} />
              <StatusPair label="Paquetes" value={String(stream.packets)} />
              <StatusPair label="Último frame" value={stream.lastFrameHex ? "TX listo" : "--"} tone={stream.lastFrameHex ? "info" : "muted"} />
              <StatusPair label="Estado" value={stream.statusText} />
            </PanelCard>
          </aside>
        </div>

        <SensorDisclosure title="Simulación" className="sensor-simulation-panel track-simulation-panel"
          headerActions={<label className="sensor-simulation-master">
            <span>{simulationEnabled ? "Encendida" : "Apagada"}</span>
            <input type="checkbox" checked={simulationEnabled} onChange={handleSimulationToggle}
              aria-label="Encender o apagar la simulación del seguidor" />
          </label>}>
          <p className="sensor-simulation-panel__intro">Probá la pista, el movimiento del vehículo y los obstáculos.</p>
          <div className="sensor-simulation-panel__modules">
            <section className="sensor-simulation-module">
              <h4>Movimiento del vehículo</h4>
              <label className="sensor-simulation-module__option">
                <span>Recorrer la pista automáticamente</span>
                <input type="checkbox" checked={simulationEnabled && simulationMotion} disabled={!simulationEnabled}
                  onChange={(event) => { setSimulationMotion(event.target.checked); if (event.target.checked) setPaused(false); }} />
              </label>
              <label className="sensor-simulation-module__option">
                <span>Intervalo de simulación</span>
                <span className="sensor-number-control">
                  <input type="number" min={50} max={3000} step={10} value={simulationPeriodMs} disabled={!simulationEnabled}
                    onChange={(event) => setSimulationPeriodMs(clamp(Number(event.target.value), 50, 3000))} />
                  <span>ms</span>
                </span>
              </label>
              <p className="sensor-simulation-module__hint">El modelo avanza y dibuja la pista mientras el movimiento esté encendido.</p>
            </section>
            <section className="sensor-simulation-module">
              <h4>Objetos y obstáculos</h4>
              <label className="sensor-simulation-module__option">
                <span>Generar obstáculos en la pista</span>
                <input type="checkbox" checked={simulationEnabled && simulationObjects} disabled={!simulationEnabled}
                  onChange={(event) => {
                    const enabled = event.target.checked;
                    setSimulationObjects(enabled);
                    if (!enabled) setObstacles((current) => current.filter((obstacle) => obstacle.source !== "simulado"));
                  }} />
              </label>
              <p className="sensor-simulation-module__hint">La demostración genera detecciones de objetos durante el recorrido.</p>
            </section>
          </div>
        </SensorDisclosure>

        {openSettingsModal ? (
          <Modal
            isOpen={openSettingsModal}
            onClose={() => setOpenSettingsModal(false)}
            closeOnOverlayClick={false}
            containerClassnames="home-settings-dialog flex flex-col"
          >
            <ThemeModeToggleCard />
          </Modal>
        ) : null}
      </div>
    </section>
  );
}

type LineObservation = {
  present: boolean;
  confidence: number;
  lateralM: number;
};

function deriveLineObservation(snapshot: IrSnapshot): LineObservation {
  const left = snapshot.norm.lineLeft ?? 0;
  const center = snapshot.norm.lineCenter ?? 0;
  const right = snapshot.norm.lineRight ?? 0;
  const sum = left + center + right;
  const confidence = clamp01(snapshot.confidence / 100);

  if (!(snapshot.flags & 0x10) || snapshot.ambiguous || sum <= 0 || snapshot.linePattern === 0) {
    return { present: false, confidence, lateralM: 0 };
  }

  const weighted = (-1 * left + 0 * center + 1 * right) / sum;
  const fallbackMm = weighted * TRACK_SENSOR_PITCH_MM;
  const lateralMm = Number.isFinite(snapshot.lateralErrorMm)
    ? snapshot.lateralErrorMm
    : fallbackMm;

  return {
    present: true,
    confidence,
    lateralM: clamp(lateralMm / 1000, -0.08, 0.08),
  };
}

function projectObstacle(
  snapshot: IrSnapshot,
  source: SampleSource,
  pose: TrackPose,
): ObstaclePoint | null {
  let best = OBJECT_CHANNELS[0];
  let bestValue = 0;

  for (const channel of OBJECT_CHANNELS) {
    const value = snapshot.norm[channel.key] ?? 0;
    if (value > bestValue) {
      bestValue = value;
      best = channel;
    }
  }

  if (bestValue < OBJECT_TRIGGER_NORM || snapshot.sampleSeq % 8 !== 0) {
    return null;
  }

  const intensity = clamp01(bestValue / IR_NORM_MAX);
  const bearing = THREE.MathUtils.degToRad(best.bearingDeg);
  const theta = pose.theta + bearing;
  const distance = 0.18 + (1 - intensity) * 0.72;

  return {
    id: `${source}-obs-${snapshot.sampleSeq}-${best.key}`,
    seq: snapshot.sampleSeq,
    x: pose.x + Math.sin(theta) * distance,
    z: pose.z - Math.cos(theta) * distance,
    confidence: intensity,
    label: best.shortLabel,
    source,
  };
}

function TrackMapScene({
  modelUrl,
  points,
  shape,
  obstacles,
  pose,
  wheelEpoch,
  cameraMode,
  onManualCameraChange,
  renderMode,
  debugSensors,
  objectDetections,
  latestLine,
}: {
  modelUrl: string;
  points: TrackPoint[];
  shape: ReturnType<typeof shapeTrack>;
  obstacles: ObstaclePoint[];
  pose: TrackPose;
  wheelEpoch: number;
  cameraMode: CameraMode | null;
  onManualCameraChange: () => void;
  renderMode: RenderMode;
  debugSensors: boolean;
  objectDetections: IrObjectAxialDetections;
  latestLine: LineObservation;
}) {
  return (
    <>
      <WebGLCanvas
        frameloop="demand"
        camera={{ position: [0, 4.8, 0.01], fov: 42, near: 0.05, far: 90 }}
        onCreated={({ gl }) => {
          gl.outputColorSpace = THREE.SRGBColorSpace;
          gl.toneMapping = THREE.ACESFilmicToneMapping;
          gl.toneMappingExposure = 1.1;
        }}
      >
        <color attach="background" args={["#f7fbff"]} />
        <fog attach="fog" args={["#eef7ff", 9, 24]} />
        <ambientLight intensity={1.25} />
        <hemisphereLight args={["#ffffff", "#c7d2fe", 1.2]} />
        <directionalLight position={[3, 5, 4]} intensity={3.4} />
        <directionalLight position={[-4, 2, -3]} intensity={1.6} color="#67e8f9" />
        <TrackCameraRig pose={pose} mode={cameraMode} onManualCameraChange={onManualCameraChange} />
        <TrackGround />
        {renderMode === "ribbon" ? <TrackRibbon shape={shape} /> : <TrackPointInstances points={points} />}
        <ObstacleInstances obstacles={obstacles} />
        <ModelLoadBoundary modelUrl={modelUrl}>
        <Suspense fallback={<><FallbackRobotMarker pose={pose} latestLine={latestLine} /><ModelLoadingScreen visible /></>}>
          <TrackVehicleModel
            modelUrl={modelUrl}
            pose={pose}
            wheelEpoch={wheelEpoch}
            latestLine={latestLine}
            debugSensors={debugSensors}
            objectDetections={objectDetections}
          />
        </Suspense>
        </ModelLoadBoundary>
      </WebGLCanvas>
    </>
  );
}

function TrackCameraRig({ pose, mode, onManualCameraChange }: {
  pose: TrackPose;
  mode: CameraMode | null;
  onManualCameraChange: () => void;
}) {
  const { camera, invalidate } = useThree();
  const reducedMotion = useReducedMotion();
  const chaseView = useMemo(() => mode ? trackCameraView(pose, mode) : null, [pose, mode]);
  const controlsRef = useRef<ComponentRef<typeof OrbitControls>>(null);
  const manualControlRef = useRef(false);
  const currentPoseRef = useRef(pose);
  currentPoseRef.current = pose;

  useEffect(() => {
    if (!mode) return;
    manualControlRef.current = false;
    const controls = controlsRef.current;
    if (controls) {
      const damping = controls.enableDamping;
      controls.enableDamping = false;
      controls.update();
      controls.enableDamping = damping;
    }
    const view = trackCameraView(currentPoseRef.current, mode);
    camera.up.set(0, 1, 0);
    camera.position.copy(view.position);
    camera.lookAt(view.target);
    controls?.target.copy(view.target);
    controls?.update();
    camera.updateProjectionMatrix();
  }, [camera, mode]);

  useEffect(() => { invalidate(); }, [chaseView, invalidate]);

  useFrame((_, dt) => {
    const controls = controlsRef.current;
    if (!chaseView || mode === "orbit" || manualControlRef.current || !controls) return;
    const moving = camera.position.distanceToSquared(chaseView.position) > 1e-6;
    if (!moving && controls.target.equals(chaseView.target)) return;
    if (moving && !reducedMotion) {
      const alpha = 1 - Math.exp(-dt * (mode === "chase" ? 6.2 : 4.2));
      camera.position.lerp(chaseView.position, alpha);
      invalidate();
    } else {
      camera.position.copy(chaseView.position);
    }
    controls.target.copy(chaseView.target);
    controls.update();
  });

  return <OrbitControls ref={controlsRef} enableDamping={!reducedMotion} dampingFactor={0.08}
    enablePan screenSpacePanning enableRotate enableZoom
    mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }}
    onStart={() => { manualControlRef.current = true; }}
    onChange={() => { if (manualControlRef.current) onManualCameraChange(); }}
    onEnd={() => { manualControlRef.current = false; }} />;
}

function trackCameraView(pose: TrackPose, mode: CameraMode) {
  const forward = new THREE.Vector3(Math.sin(pose.theta), 0, -Math.cos(pose.theta));
  const target = new THREE.Vector3(pose.x, 0.08, pose.z).addScaledVector(forward, 0.18);
  const position = new THREE.Vector3();
  if (mode === "top") {
    position.set(pose.x, 4.9, pose.z + 0.001);
  } else if (mode === "iso" || mode === "orbit") {
    position.set(pose.x + 2.9, 2.7, pose.z + 3.1);
  } else {
    position.set(pose.x, 0.95, pose.z).addScaledVector(forward, -1.35)
      .addScaledVector(new THREE.Vector3(0, 1, 0), 0.35);
  }
  return { position, target };
}

function TrackGround() {
  const grid = useMemo(() => {
    const helper = new THREE.GridHelper(12, 48, "#38bdf8", "#cbd5e1");
    const material = helper.material as THREE.Material;
    material.transparent = true;
    material.opacity = 0.42;
    return helper;
  }, []);

  return (
    <group>
      <primitive object={grid} position={[0, -0.006, 0]} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.012, 0]}>
        <planeGeometry args={[12, 12]} />
        <meshStandardMaterial color="#f8fafc" roughness={0.72} metalness={0.02} />
      </mesh>
    </group>
  );
}

function TrackPointInstances({ points }: { points: TrackPoint[] }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const temp = useMemo(() => new THREE.Object3D(), []);
  const color = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    if (!meshRef.current) {
      return;
    }

    const recent = points.slice(-MAX_TRACK_POINTS);
    recent.forEach((point, index) => {
      temp.position.set(point.x, 0.014, point.z);
      temp.rotation.set(Math.PI / 2, 0, 0);
      temp.scale.setScalar(0.7 + point.confidence * 0.6);
      temp.updateMatrix();
      meshRef.current?.setMatrixAt(index, temp.matrix);
      color.setRGB(0.1 + point.confidence * 0.9, 0.45 + point.confidence * 0.45, 1);
      meshRef.current?.setColorAt(index, color);
    });
    meshRef.current.count = recent.length;
    meshRef.current.instanceMatrix.needsUpdate = true;
    if (meshRef.current.instanceColor) {
      meshRef.current.instanceColor.needsUpdate = true;
    }
    meshRef.current.computeBoundingSphere();
  }, [color, points, temp]);

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, MAX_TRACK_POINTS]}>
      <cylinderGeometry args={[0.016, 0.016, 0.006, 12]} />
      <meshStandardMaterial vertexColors roughness={0.42} metalness={0.05} emissive="#02141f" />
    </instancedMesh>
  );
}

/**
 * AMI-20261124-08: pista reconstruida y continua (criterio de AFR2-20261123-01).
 * Antes habia una caja por cada par de puntos crudos: escalones por la
 * cuantizacion de los tres sensores y huecos. Ahora cada tramo se suaviza
 * (shapeTrack) y se dibuja como una cinta continua; delante se proyecta el
 * tramo que viene con la curvatura medida, mas tenue.
 */
function ribbonPieces(path: Array<[number, number]>, keyPrefix: string) {
  return path.slice(1).map((point, index) => {
    const previous = path[index];
    const dx = point[0] - previous[0];
    const dz = point[1] - previous[1];
    return {
      id: `${keyPrefix}-${index}`,
      x: (point[0] + previous[0]) / 2,
      z: (point[1] + previous[1]) / 2,
      length: Math.hypot(dx, dz),
      theta: Math.atan2(dx, dz),
    };
  });
}

function TrackRibbon({ shape }: { shape: ReturnType<typeof shapeTrack> }) {
  const pieces = useMemo(
    () => shape.segments.flatMap((segment, index) => ribbonPieces(segment, "s" + index))
      .filter((piece) => piece.length > 0.0005 && piece.length < 0.12),
    [shape],
  );
  const ahead = useMemo(
    () => ribbonPieces(shape.ahead, "ahead").filter((_, index) => index % 2 === 0),
    [shape],
  );

  return (
    <group>
      <RibbonInstances pieces={pieces} projected={false} />
      <RibbonInstances pieces={ahead} projected />
    </group>
  );
}

function RibbonInstances({ pieces, projected }: {
  pieces: ReturnType<typeof ribbonPieces>;
  projected: boolean;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const { invalidate } = useThree();
  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const transform = new THREE.Object3D();
    pieces.forEach((piece, index) => {
      transform.position.set(piece.x, projected ? 0.007 : 0.008, piece.z);
      transform.rotation.y = piece.theta;
      transform.scale.z = piece.length + (projected ? 0 : 0.002);
      transform.updateMatrix();
      mesh.setMatrixAt(index, transform.matrix);
    });
    mesh.count = pieces.length;
    mesh.instanceMatrix.needsUpdate = true;
    invalidate();
  }, [invalidate, pieces, projected]);

  return (
    <instancedMesh ref={meshRef} args={[undefined, undefined, Math.max(1, pieces.length)]} frustumCulled={false}>
      <boxGeometry args={[projected ? 0.04 : 0.058, projected ? 0.003 : 0.004, 1]} />
      <meshStandardMaterial color={projected ? "#38bdf8" : "#0ea5e9"}
        emissive={projected ? "#0c4a6e" : "#082f49"} opacity={projected ? 0.32 : 0.78} transparent />
    </instancedMesh>
  );
}

function ObstacleInstances({ obstacles }: { obstacles: ObstaclePoint[] }) {
  return (
    <group>
      {obstacles.slice(-MAX_OBSTACLES).map((obstacle) => (
        <mesh key={obstacle.id} position={[obstacle.x, 0.055, obstacle.z]}>
          <cylinderGeometry args={[0.045, 0.045, 0.11, 16]} />
          <meshStandardMaterial color="#fb7185" emissive="#4c0519" opacity={0.52 + obstacle.confidence * 0.36} transparent />
        </mesh>
      ))}
    </group>
  );
}

function TrackVehicleModel({
  modelUrl,
  pose,
  wheelEpoch,
  latestLine,
  debugSensors,
  objectDetections,
}: {
  modelUrl: string;
  pose: TrackPose;
  wheelEpoch: number;
  latestLine: LineObservation;
  debugSensors: boolean;
  objectDetections: IrObjectAxialDetections;
}) {
  const { scene } = useLoader(ResilientGLTFLoader, modelUrl, (loader) => {
    loader.setDRACOLoader(getSharedDracoLoader());
  }) as GLTF;

  const vehicleRef = useRef<THREE.Group>(null);
  const modelRef = useRef<THREE.Group>(null);

  const { modelScene, left, right, radius, axleWidth } = useMemo(() => {
    const modelScene = scene.clone(true);
    modelScene.updateMatrixWorld(true);
    const pivotWheel = (side: "L" | "R") => {
      const wheel = modelScene.getObjectByName("AutoMicro_V2_Wheel_" + side);
      if (!wheel) return null;
      const bounds = new THREE.Box3().setFromObject(wheel);
      if (bounds.isEmpty()) return null;
      const pivot = new THREE.Group();
      pivot.position.copy(modelScene.worldToLocal(bounds.getCenter(new THREE.Vector3())));
      modelScene.add(pivot);
      pivot.attach(wheel);
      return { pivot, radius: (bounds.max.y - bounds.min.y) / 2 };
    };
    const left = pivotWheel("L");
    const right = pivotWheel("R");
    return { modelScene, left, right, radius: left && right ? (left.radius + right.radius) / 2 : 0,
      axleWidth: left && right ? Math.abs(right.pivot.position.x - left.pivot.position.x) : 0 };
  }, [scene]);
  const reducedMotion = useReducedMotion();
  const previous = useRef<{ pose: TrackPose; epoch: number } | null>(null);
  const targetRoll = useRef({ left: 0, right: 0 });
  const invalidate = useThree(state => state.invalidate);

  useLayoutEffect(() => {
    if (!modelRef.current) {
      return;
    }

    const box = new THREE.Box3().setFromObject(modelScene);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const scale = 0.42 / maxDim;
    const groundOffset = (center.y - MODEL_GROUND_Y_M) * scale - 0.012;
    modelRef.current.scale.setScalar(scale);
    modelRef.current.position.copy(center.multiplyScalar(-scale));
    modelRef.current.position.y += groundOffset;
  }, [modelScene]);

  useLayoutEffect(() => {
    vehicleRef.current?.position.set(pose.x, 0, pose.z);
    vehicleRef.current?.rotation.set(0, pose.theta, 0);
    const before = previous.current;
    previous.current = { pose, epoch: wheelEpoch };
    const scale = modelRef.current?.scale.x ?? 1;
    if (!before || before.epoch !== wheelEpoch || !radius) {
      targetRoll.current = { left: 0, right: 0 };
      if (left) left.pivot.rotation.x = 0;
      if (right) right.pivot.rotation.x = 0;
    } else if (Math.hypot(pose.x - before.pose.x, pose.z - before.pose.z) < .5) {
      const travel = differentialWheelTravel(before.pose, pose, axleWidth * scale);
      targetRoll.current.left -= travel.left / (radius * scale);
      targetRoll.current.right -= travel.right / (radius * scale);
    }
    invalidate();
  }, [axleWidth, invalidate, left, pose, radius, right, wheelEpoch]);

  useFrame((_, dt) => {
    if (!left || !right) return;
    const target = targetRoll.current;
    const blend = reducedMotion ? 1 : 1 - Math.exp(-dt * 34);
    const pendingLeft = target.left - left.pivot.rotation.x;
    const pendingRight = target.right - right.pivot.rotation.x;
    if (Math.abs(pendingLeft) + Math.abs(pendingRight) > .008 && !reducedMotion) {
      left.pivot.rotation.x += pendingLeft * blend;
      right.pivot.rotation.x += pendingRight * blend;
      invalidate();
    } else {
      left.pivot.rotation.x = target.left;
      right.pivot.rotation.x = target.right;
    }
  });

  return (
    <group ref={vehicleRef}>
      <group ref={modelRef}>
        <primitive object={modelScene} />
        {debugSensors ? <IrObjectDetectionMarkers detections={objectDetections} sensitivityCm={IR_MAX_RANGE_CM} opacity={0.02} /> : null}
      </group>
      <group position={[0, 0.035, 0]}><TrackSensorOverlay latestLine={latestLine} /></group>
    </group>
  );
}

function FallbackRobotMarker({
  pose,
  latestLine,
}: {
  pose: TrackPose;
  latestLine: LineObservation;
}) {
  return (
    <group position={[pose.x, 0.07, pose.z]} rotation={[0, pose.theta, 0]}>
      <FallbackRobotBody />
      <TrackSensorOverlay latestLine={latestLine} />
    </group>
  );
}

function FallbackRobotBody() {
  return (
    <>
      <mesh>
        <boxGeometry args={[0.22, 0.08, 0.34]} />
        <meshStandardMaterial color="#0f5b6b" roughness={0.4} metalness={0.28} />
      </mesh>
      <mesh position={[0, 0.052, -0.2]}>
        <boxGeometry args={[0.28, 0.018, 0.032]} />
        <meshStandardMaterial color="#fbbf24" emissive="#78350f" />
      </mesh>
    </>
  );
}

function TrackSensorOverlay({
  latestLine,
}: {
  latestLine: LineObservation;
}) {
  const lineColor = latestLine.present ? "#22d3ee" : "#64748b";

  return (
    <>
      <mesh position={[0, 0.055, -TRACK_SENSOR_FRONT_OFFSET_M - 0.07]}>
        <boxGeometry args={[0.28, 0.014, 0.026]} />
        <meshStandardMaterial color="#fbbf24" emissive="#78350f" emissiveIntensity={0.35} />
      </mesh>
      <mesh position={[latestLine.lateralM, 0.07, -TRACK_SENSOR_FRONT_OFFSET_M - 0.07]}>
        <sphereGeometry args={[0.025 + latestLine.confidence * 0.018, 16, 12]} />
        <meshStandardMaterial color={lineColor} emissive={lineColor} emissiveIntensity={0.65} />
      </mesh>
    </>
  );
}

function TrackStatusStrip({
  connected,
  stream,
  mappingMode,
  mapQuality,
  latestLine,
  pointCount,
  obstaclesCount,
  seqGapCount,
}: {
  connected: boolean;
  stream: StreamState;
  mappingMode: string;
  mapQuality: string;
  latestLine: LineObservation;
  pointCount: number;
  obstaclesCount: number;
  seqGapCount: number;
}) {
  const { status: espWifiStatus } = useEspWifiStatus();

  return (
    <SectionStatusStrip
      ariaLabel="Estado del seguidor"
      className="track-status-strip"
      items={[
        {
          label: "Conexión",
          value: connected ? getEspConnectionLabel(espWifiStatus) : "Mock/local",
          detail: connected ? getEspConnectionDetail(espWifiStatus) : undefined,
          tone: connected ? "ok" : "muted",
        },
        { label: "Modo", value: mappingMode, tone: "info" },
        {
          label: "Mapa",
          value: mapQuality,
          tone: mapQuality === "Alta" ? "ok" : mapQuality === "Media" ? "info" : "error",
        },
        {
          label: "Stream IR",
          value: stream.active ? "Activo" : "Detenido",
          tone: stream.active ? "ok" : "muted",
        },
        {
          label: "Confianza línea",
          value: `${Math.round(latestLine.confidence * 100)}%`,
          tone: latestLine.confidence >= MIN_CONFIDENCE_TO_MAP ? "ok" : "error",
        },
        { label: "Puntos", value: String(pointCount), tone: "ok" },
        {
          label: "Obstáculos",
          value: String(obstaclesCount),
          tone: obstaclesCount > 0 ? "warn" : "muted",
        },
        {
          label: "Saltos seq",
          value: String(seqGapCount),
          tone: seqGapCount > 0 ? "warn" : "ok",
        },
      ]}
    />
  );
}

function SensorBars({ snapshot }: { snapshot: IrSnapshot }) {
  return (
    <div className="track-sensor-bars">
      {LINE_CHANNELS.map((channel) => {
        const value = snapshot.norm[channel.key] ?? 0;
        const percent = Math.round(clamp01(value / IR_NORM_MAX) * 100);
        return (
          <div key={channel.key} className="track-sensor-bar">
            <strong>{channel.shortLabel}</strong>
            <span>{value}</span>
            <div className="track-sensor-bar__track">
              <i style={{ height: `${percent}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PanelCard({
  title,
  kicker,
  children,
}: {
  title: string;
  kicker: string;
  children: ReactNode;
}) {
  return (
    <section className="track-panel-card">
      <header>
        <span>{kicker}</span>
        <h3>{title}</h3>
      </header>
      {children}
    </section>
  );
}

function ConsoleGroup({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="track-console-group">
      <header>{title}</header>
      <div>{children}</div>
    </section>
  );
}

function StatusPair({
  label,
  value,
  tone = "muted",
}: {
  label: string;
  value: string;
  tone?: "ok" | "error" | "info" | "warn" | "muted";
}) {
  return (
    <div className={`track-status-pair track-status-pair--${tone}`}>
      <span>{label}</span>
      <strong title={value}>{value}</strong>
    </div>
  );
}

function SegmentButton({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`track-segment-button ${active ? "track-segment-button--active" : ""}`}
      aria-pressed={active}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

function InlineToggle({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`track-inline-toggle ${active ? "track-inline-toggle--active" : ""}`}
      role="switch"
      aria-checked={active}
      onClick={onClick}
    >
      <span>{label}</span>
      <i />
    </button>
  );
}

function TrackActionButton({
  title,
  subtitle,
  tone,
  disabled = false,
  onClick,
}: {
  title: string;
  subtitle: string;
  tone: "cyan" | "emerald" | "rose" | "muted";
  disabled?: boolean;
  onClick: () => void;
}) {
  const icon =
    title.startsWith("Detener")
      ? "■"
      : title.startsWith("Iniciar") || title.startsWith("Continuar")
        ? "▶"
        : title.startsWith("Grabar") || title.startsWith("Grabando")
          ? "●"
          : title === "Reset"
            ? "↺"
            : "⇩";

  return (
    <TransportActionButton
      label={title}
      detail={subtitle}
      icon={icon}
      tone={tone}
      disabled={disabled}
      onClick={onClick}
    />
  );
}

function createIdleTrackIrSnapshot(periodMs: number): IrSnapshot {
  const raw = Object.fromEntries(IR_SENSOR_ORDER.map((key) => [key, 0])) as Record<IrSensorKey, number>;
  const norm = Object.fromEntries(IR_SENSOR_ORDER.map((key) => [key, 0])) as Record<IrSensorKey, number>;
  return {
    status: 0,
    flags: 0,
    sampleSeq: 0,
    periodMs,
    tickMs: 0,
    raw,
    norm,
    linePattern: 0,
    lineAlignment: 0,
    confidence: 0,
    ambiguous: false,
    lineWidthMm: 0,
    lateralErrorMm: 0,
    lateralErrorNorm: 0,
  };
}

function createSimulatedTrackIrSnapshot(seq: number, periodMs: number, objectsEnabled: boolean): IrSnapshot {
  const t = seq / 18;
  const lateral = Math.sin(t * 0.62) * 0.78 + Math.sin(t * 0.17) * 0.18;
  const raw = Object.fromEntries(IR_SENSOR_ORDER.map((key) => [key, 80])) as Record<IrSensorKey, number>;
  const norm = Object.fromEntries(IR_SENSOR_ORDER.map((key) => [key, 0])) as Record<IrSensorKey, number>;

  LINE_CHANNELS.forEach((channel, index) => {
    const sensorPosition = index - 1;
    const closeness = Math.max(0, 1 - Math.abs(sensorPosition - lateral) / 1.1);
    const value = Math.round(220 + closeness ** 1.8 * 3600);
    raw[channel.key] = value;
    norm[channel.key] = value;
  });

  const objectPulse = objectsEnabled && seq % 180 > 112 && seq % 180 < 132;
  norm.objectCenter = objectPulse ? 2600 : 120;
  raw.objectCenter = norm.objectCenter;

  const linePattern = LINE_CHANNELS.reduce(
    (acc, channel, index) => (norm[channel.key] > 700 ? acc | (1 << (2 - index)) : acc),
    0,
  );
  const left = norm.lineLeft;
  const right = norm.lineRight;
  const denom = Math.max(1, left + norm.lineCenter + right);
  const lateralErrorNorm = (right - left) / denom;

  return {
    status: 0,
    flags: 0x13,
    sampleSeq: seq,
    periodMs,
    tickMs: seq * periodMs,
    raw,
    norm,
    linePattern,
    lineAlignment: linePattern,
    confidence: Math.round(Math.max(norm.lineLeft, norm.lineCenter, norm.lineRight) / 40.95),
    ambiguous: linePattern === 0 || linePattern === 0x05 || linePattern === 0x07,
    lineWidthMm: LINE_CHANNELS.filter((channel) => norm[channel.key] > 700).length * TRACK_SENSOR_PITCH_MM,
    lateralErrorMm: lateralErrorNorm * 33,
    lateralErrorNorm,
  };
}

function formatHexByte(value: number) {
  return `0x${value.toString(16).toUpperCase().padStart(2, "0")}`;
}

function formatDecimal(value: number, digits: number) {
  return Number.isFinite(value) ? value.toFixed(digits) : "--";
}

function clamp01(value: number) {
  return clamp(value, 0, 1);
}

function clamp(value: number, min: number, max: number) {
  if (!Number.isFinite(value)) {
    return min;
  }

  return Math.min(max, Math.max(min, value));
}
