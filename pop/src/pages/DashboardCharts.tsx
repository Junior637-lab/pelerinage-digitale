import { useEffect, useMemo, useRef, useState } from "react";
import carteUrl from "../../assets/carte.jpg";
import {
  PARISHES,
  calculateAge,
  type CebRecord,
  type Parish,
  type PilgrimRecord,
} from "../domain";

export type ChartMode = "bar" | "stick" | "pie";
export type ParishChartMode = ChartMode | "map";

export interface ChartDatum {
  label: string;
  value: number;
  color?: string;
}

const CHART_PALETTE = [
  "#1565b8",
  "#d4a72c",
  "#4aa3df",
  "#8e6bbf",
  "#e07a5f",
  "#2a9d8f",
  "#6b7f8e",
  "#c9a227",
];

const DEANERY_HUES: Record<string, number> = {
  Ziguinchor: 212,
  Bignona: 44,
  Oussouye: 195,
  Brin: 272,
};

const DEANERIES = ["Ziguinchor", "Bignona", "Oussouye", "Brin"] as const;

const MAP_COORDS: Record<string, [number, number]> = {
  Escale: [428, 520],
  "Tilène": [443, 528],
  "Néma": [418, 536],
  Niaguis: [392, 498],
  Mandina: [463, 531],
  "Kénia": [410, 510],
  Djifanghor: [398, 468],
  Bignona: [471, 332],
  Elana: [430, 300],
  Balandine: [448, 402],
  Diouloulou: [201, 143],
  Kafountine: [96, 235],
  Coubalan: [395, 432],
  Soutou: [505, 392],
  Kadiamor: [330, 330],
  Affiniam: [300, 296],
  "Thionck-Essyl": [271, 344],
  Oussouye: [243, 568],
  Mlomp: [213, 507],
  Diembering: [110, 610],
  Niomoune: [160, 470],
  Youtou: [290, 602],
  Cabrousse: [115, 655],
  Elinkine: [185, 600],
  Eyoune: [330, 545],
  "Diakène": [272, 520],
  Brin: [505, 480],
  Nyassia: [548, 452],
  Lyndiane: [466, 562],
  Colobane: [484, 522],
  Enampore: [562, 505],
};

function parishColor(parish: Parish): string {
  const group = PARISHES.filter((p) => p.deanery === parish.deanery);
  const index = group.indexOf(parish);
  const denom = Math.max(1, group.length - 1);
  const hue = DEANERY_HUES[parish.deanery] ?? 212;
  return `hsl(${hue}, 72%, ${34 + Math.round((index / denom) * 30)}%)`;
}

function niceMax(value: number): number {
  if (value <= 5) return 5;
  const power = Math.pow(10, Math.floor(Math.log10(value)));
  const factor = value / power;
  if (factor <= 1) return power;
  if (factor <= 2) return 2 * power;
  if (factor <= 5) return 5 * power;
  return 10 * power;
}

function isExcludedStatus(status: string): boolean {
  return status === "refuse" || status === "annule" || status === "annulee";
}

function ageCategory(age: number | null): "enf" | "jeunes" | "adultes" | "tage" | null {
  if (age === null || Number.isNaN(age)) return null;
  if (age < 12) return "enf";
  if (age <= 35) return "jeunes";
  if (age <= 49) return "adultes";
  return "tage";
}

function ModeSelector<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T;
  onChange: (next: T) => void;
  options: Array<{ value: T; label: string }>;
}) {
  return (
    <div className="react-chart-seg" role="tablist" aria-label="Type de diagramme">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="tab"
          aria-selected={value === option.value}
          className={value === option.value ? "on" : ""}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

const BASIC_MODES: Array<{ value: ChartMode; label: string }> = [
  { value: "bar", label: "Barres" },
  { value: "stick", label: "Bâtons" },
  { value: "pie", label: "Circulaire" },
];

const PARISH_MODES: Array<{ value: ParishChartMode; label: string }> = [
  ...BASIC_MODES,
  { value: "map", label: "Carte 3D" },
];

function ChartLegend({ items, total }: { items: ChartDatum[]; total: number }) {
  return (
    <div className={`react-chart-lg${items.length > 8 ? " two-col" : ""}`}>
      {items.map((item, index) => {
        const color = item.color || CHART_PALETTE[index % CHART_PALETTE.length];
        const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
        return (
          <div key={item.label}>
            <u style={{ background: color }} />
            <span>
              {item.label} : <b>{item.value}</b> ({pct} %)
            </span>
          </div>
        );
      })}
    </div>
  );
}

function AxisChart({
  items,
  mode,
  xLabel,
  yLabel,
  title,
}: {
  items: ChartDatum[];
  mode: "bar" | "stick";
  xLabel: string;
  yLabel: string;
  title: string;
}) {
  const n = items.length;
  const max = Math.max(1, ...items.map((i) => i.value));
  const top = niceMax(max);
  const ticks = top <= 5 ? top : 5;
  const stepValue = top / ticks;
  const ML = 52;
  const MR = 18;
  const MT = 22;
  const MB = 92;
  const bw = n > 12 ? 36 : n > 6 ? 48 : 64;
  const W = Math.max(320, ML + MR + n * bw);
  const H = 278;
  const ph = H - MT - MB;
  const y = (v: number) => MT + ph - (v / top) * ph;

  return (
    <div className="react-chart-vc">
      <svg
        className="react-chart-ax"
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={title}
      >
        {Array.from({ length: ticks + 1 }, (_, i) => {
          const val = i * stepValue;
          const yy = y(val);
          return (
            <g key={i}>
              <line x1={ML} x2={W - MR} y1={yy} y2={yy} className="gl" />
              <line x1={ML - 4} x2={ML} y1={yy} y2={yy} className="axl" />
              <text x={ML - 7} y={yy + 4} textAnchor="end" className="tk">
                {Math.round(val * 10) / 10}
              </text>
            </g>
          );
        })}

        <line x1={ML} y1={MT - 6} x2={ML} y2={MT + ph} className="axl" />
        <line x1={ML} y1={MT + ph} x2={W - MR + 6} y2={MT + ph} className="axl" />
        <path d={`M${ML - 4} ${MT - 2}L${ML} ${MT - 10}L${ML + 4} ${MT - 2}Z`} className="arw" />
        <path d={`M${W - MR + 1} ${MT + ph - 4}L${W - MR + 9} ${MT + ph}L${W - MR + 1} ${MT + ph + 4}Z`} className="arw" />

        {items.map((item, i) => {
          const cx = ML + i * bw + bw / 2;
          const col = item.color || CHART_PALETTE[i % CHART_PALETTE.length];
          const hh = (item.value / top) * ph;
          const yy = MT + ph - hh;
          const shortLabel = item.label.length > 15 ? `${item.label.slice(0, 14)}…` : item.label;
          const ty = MT + ph + 14;
          return (
            <g key={item.label}>
              <title>{`${item.label} : ${item.value}`}</title>
              {mode === "stick" ? (
                <>
                  <line
                    x1={cx}
                    x2={cx}
                    y1={MT + ph}
                    y2={yy}
                    style={{ stroke: col }}
                    strokeWidth={4}
                    strokeLinecap="round"
                  />
                  <circle cx={cx} cy={yy} r={6.5} style={{ fill: col }} />
                </>
              ) : (
                <rect
                  x={cx - bw * 0.3}
                  y={yy}
                  width={bw * 0.6}
                  height={Math.max(hh, item.value > 0 ? 2 : 0)}
                  rx={4}
                  style={{ fill: col }}
                />
              )}
              <text x={cx} y={yy - (mode === "stick" ? 11 : 6)} textAnchor="middle" className="vl2">
                {item.value}
              </text>
              <line x1={cx} x2={cx} y1={MT + ph} y2={MT + ph + 4} className="axl" />
              <text
                x={cx}
                y={ty}
                textAnchor="end"
                className="tk"
                transform={`rotate(-35 ${cx} ${ty})`}
              >
                {shortLabel}
              </text>
            </g>
          );
        })}

        <text x={ML + (W - ML - MR) / 2} y={H - 5} textAnchor="middle" className="ttl">
          Abscisse : {xLabel}
        </text>
        <text
          transform={`translate(13 ${MT + ph / 2}) rotate(-90)`}
          textAnchor="middle"
          className="ttl"
        >
          Ordonnée : {yLabel}
        </text>
      </svg>
    </div>
  );
}

function MultiChart({
  items,
  mode,
  xLabel,
  yLabel,
  title,
  emptyText = "Aucune donnée pour cette sélection.",
}: {
  items: ChartDatum[];
  mode: ChartMode;
  xLabel: string;
  yLabel: string;
  title: string;
  emptyText?: string;
}) {
  const total = items.reduce((sum, item) => sum + item.value, 0);
  if (total === 0) {
    return <p className="mu">{emptyText}</p>;
  }

  if (mode === "pie") {
    let acc = 0;
    const stops = items.map((item, idx) => {
      const start = acc;
      acc += (item.value / total) * 100;
      const color = item.color || CHART_PALETTE[idx % CHART_PALETTE.length];
      return `${color} ${start}% ${acc}%`;
    });
    return (
      <div className="react-chart-dw">
        <div
          className="react-chart-dn"
          style={{ background: `conic-gradient(${stops.join(", ")})` }}
          role="img"
          aria-label={title}
        >
          <b>{total}</b>
        </div>
        <ChartLegend items={items} total={total} />
      </div>
    );
  }

  return (
    <>
      <AxisChart items={items} mode={mode} xLabel={xLabel} yLabel={yLabel} title={title} />
      <ChartLegend items={items} total={total} />
    </>
  );
}

function LineAreaChart({
  items,
  xLabel,
  yLabel,
  title,
}: {
  items: ChartDatum[];
  xLabel: string;
  yLabel: string;
  title: string;
}) {
  const n = items.length;
  const max = Math.max(1, ...items.map((i) => i.value));
  const top = niceMax(max);
  const ticks = top <= 5 ? top : 5;
  const stepValue = top / ticks;
  const ML = 46;
  const MR = 18;
  const MT = 20;
  const MB = 50;
  const sp = Math.max(30, Math.min(48, 520 / Math.max(1, n - 1)));
  const W = Math.max(320, ML + MR + (n - 1) * sp + 30);
  const H = 240;
  const ph = H - MT - MB;
  const y = (v: number) => MT + ph - (v / top) * ph;
  const x = (i: number) => ML + 15 + i * sp;

  const pts = items.map((it, i) => [x(i), y(it.value)] as const);
  const linePath = pts.map(([px, py], i) => `${i === 0 ? "M" : "L"}${px} ${py}`).join("");
  const areaPath =
    n > 0
      ? `${linePath}L${pts[n - 1][0]} ${MT + ph}L${pts[0][0]} ${MT + ph}Z`
      : "";

  return (
    <div className="react-chart-vc">
      <svg
        className="react-chart-ax"
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={title}
      >
        {Array.from({ length: ticks + 1 }, (_, i) => {
          const val = i * stepValue;
          const yy = y(val);
          return (
            <g key={i}>
              <line x1={ML} x2={W - MR} y1={yy} y2={yy} className="gl" />
              <line x1={ML - 4} x2={ML} y1={yy} y2={yy} className="axl" />
              <text x={ML - 7} y={yy + 4} textAnchor="end" className="tk">
                {Math.round(val * 10) / 10}
              </text>
            </g>
          );
        })}

        <line x1={ML} y1={MT - 6} x2={ML} y2={MT + ph} className="axl" />
        <line x1={ML} y1={MT + ph} x2={W - MR + 6} y2={MT + ph} className="axl" />
        <path d={`M${ML - 4} ${MT - 2}L${ML} ${MT - 10}L${ML + 4} ${MT - 2}Z`} className="arw" />
        <path d={`M${W - MR + 1} ${MT + ph - 4}L${W - MR + 9} ${MT + ph}L${W - MR + 1} ${MT + ph + 4}Z`} className="arw" />

        {areaPath && <path d={areaPath} style={{ fill: "var(--c1)", opacity: 0.14 }} />}
        {linePath && (
          <path
            d={linePath}
            style={{ fill: "none", stroke: "var(--c1)" }}
            strokeWidth={2.6}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {items.map((item, i) => {
          const [px, py] = pts[i];
          return (
            <g key={item.label}>
              <title>{`${item.label} : ${item.value} inscription(s)`}</title>
              <circle
                cx={px}
                cy={py}
                r={4.2}
                style={{ fill: "var(--card)", stroke: "var(--c1)" }}
                strokeWidth={2.4}
              />
              {item.value > 0 && (
                <text x={px} y={py - 10} textAnchor="middle" className="vl2">
                  {item.value}
                </text>
              )}
              {(n <= 8 || i % 2 === 0) && (
                <text x={px} y={MT + ph + 17} textAnchor="middle" className="tk">
                  {item.label}
                </text>
              )}
            </g>
          );
        })}

        <text x={ML + (W - ML - MR) / 2} y={H - 5} textAnchor="middle" className="ttl">
          Abscisse : {xLabel}
        </text>
        <text
          transform={`translate(13 ${MT + ph / 2}) rotate(-90)`}
          textAnchor="middle"
          className="ttl"
        >
          Ordonnée : {yLabel}
        </text>
      </svg>
    </div>
  );
}

function DioceseMap3D({ activeRecords }: { activeRecords: PilgrimRecord[] }) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const updateColumnsRef = useRef<((counts: Map<number, number>) => void) | null>(null);
  const [statusText, setStatusText] = useState("Chargement de la carte 3D…");
  const [selected, setSelected] = useState<{ parish: Parish; count: number } | null>(null);

  const countByParish = useMemo(() => {
    const map = new Map<number, number>();
    activeRecords.forEach((r) => {
      map.set(r.par, (map.get(r.par) || 0) + 1);
    });
    return map;
  }, [activeRecords]);

  const countByParishRef = useRef(countByParish);
  countByParishRef.current = countByParish;

  useEffect(() => {
    updateColumnsRef.current?.(countByParish);
    setSelected((prev) =>
      prev ? { parish: prev.parish, count: countByParish.get(prev.parish.id) || 0 } : null,
    );
  }, [countByParish]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    let disposed = false;
    let rafId = 0;
    let cleanup: (() => void) | null = null;

    setStatusText("Chargement de la carte 3D…");

    void import("three")
      .then((THREE) => {
        if (disposed || !stage.isConnected) return;

        const width = Math.max(260, stage.clientWidth || 520);
        const height = Math.max(260, Math.min(440, Math.round(width * 0.68)));

        let renderer: InstanceType<typeof THREE.WebGLRenderer>;
        try {
          renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "default" });
        } catch (err) {
          console.error("WebGLRenderer init failed:", err);
          setStatusText("Rendu 3D indisponible sur cet appareil (WebGL désactivé).");
          return;
        }

        const canvas = renderer.domElement;
        canvas.setAttribute("aria-label", "Carte 3D des paroisses");
        canvas.style.width = "100%";
        canvas.style.height = `${height}px`;
        canvas.style.display = "block";
        stage.innerHTML = "";
        stage.appendChild(canvas);

        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(width, height, false);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
        scene.add(new THREE.AmbientLight(0xffffff, 0.95));
        const dirLight = new THREE.DirectionalLight(0xffffff, 0.72);
        dirLight.position.set(4, 9, 6);
        scene.add(dirLight);

        const group = new THREE.Group();
        scene.add(group);

        const MW = 8.1;
        const MH = 7.13;
        const textureLoader = new THREE.TextureLoader();
        const texture = textureLoader.load(
          carteUrl,
          (loaded) => {
            if (disposed) return;
            loaded.colorSpace = THREE.SRGBColorSpace;
            loaded.needsUpdate = true;
          },
          undefined,
          (err) => {
            console.error("Failed to load 3D map texture:", err);
          },
        );
        texture.colorSpace = THREE.SRGBColorSpace;

        const planeGeo = new THREE.PlaneGeometry(MW, MH);
        const planeMat = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.95 });
        const plane = new THREE.Mesh(planeGeo, planeMat);
        plane.rotation.x = -Math.PI / 2;
        group.add(plane);

        const baseGeo = new THREE.BoxGeometry(MW, 0.22, MH);
        const baseMat = new THREE.MeshStandardMaterial({ color: 0x6d8797 });
        const base = new THREE.Mesh(baseGeo, baseMat);
        base.position.y = -0.12;
        group.add(base);

        const columnsGroup = new THREE.Group();
        group.add(columnsGroup);
        let columns: Array<InstanceType<typeof THREE.Mesh>> = [];

        const clearColumns = () => {
          columnsGroup.children.forEach((child) => {
            if (child instanceof THREE.Mesh) {
              child.geometry.dispose();
              if (Array.isArray(child.material)) {
                child.material.forEach((m) => m.dispose());
              } else {
                child.material.dispose();
              }
            }
          });
          columnsGroup.clear();
          columns = [];
        };

        const buildColumns = (counts: Map<number, number>) => {
          clearColumns();
          const maxCount = Math.max(1, ...PARISHES.map((p) => counts.get(p.id) || 0));
          PARISHES.forEach((parish) => {
            const xy = MAP_COORDS[parish.locality];
            if (!xy) return;
            const count = counts.get(parish.id) || 0;
            const colHeight = 0.14 + (count / maxCount) * 2.5;
            const color = new THREE.Color(parishColor(parish));
            const mesh = new THREE.Mesh(
              new THREE.CylinderGeometry(0.14, 0.14, colHeight, 22),
              new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.1 }),
            );
            mesh.position.set((xy[0] / 810 - 0.5) * MW, colHeight / 2, (xy[1] / 713 - 0.5) * MH);
            mesh.userData = { parish, count };
            columnsGroup.add(mesh);
            columns.push(mesh);

            const cap = new THREE.Mesh(
              new THREE.SphereGeometry(0.165, 16, 12),
              new THREE.MeshStandardMaterial({ color }),
            );
            cap.position.set(mesh.position.x, colHeight, mesh.position.z);
            cap.userData = { parish, count };
            columnsGroup.add(cap);
            columns.push(cap);
          });
        };

        buildColumns(countByParishRef.current);
        updateColumnsRef.current = buildColumns;
        setStatusText("Touchez ou cliquez sur une colonne pour afficher la paroisse.");

        const state = {
          ry: 0.45,
          el: 0.92,
          d: 11.8,
          auto: true,
          pts: new Map<number, [number, number]>(),
          moved: 0,
          pd: 0,
        };

        const updateCamera = () => {
          group.rotation.y = state.ry;
          camera.position.set(0, state.d * Math.sin(state.el), state.d * Math.cos(state.el));
          camera.lookAt(0, 0, 0);
        };

        const onPointerDown = (e: PointerEvent) => {
          try {
            canvas.setPointerCapture(e.pointerId);
          } catch {
            // ignore unsupported pointer capture
          }
          state.pts.set(e.pointerId, [e.clientX, e.clientY]);
          state.auto = false;
          state.moved = 0;
          if (state.pts.size === 2) {
            const vals = Array.from(state.pts.values());
            state.pd = Math.hypot(vals[0][0] - vals[1][0], vals[0][1] - vals[1][1]);
          }
        };

        const onPointerMove = (e: PointerEvent) => {
          const prev = state.pts.get(e.pointerId);
          if (!prev) return;
          if (state.pts.size === 1) {
            const dx = e.clientX - prev[0];
            const dy = e.clientY - prev[1];
            state.moved += Math.abs(dx) + Math.abs(dy);
            state.ry += dx * 0.01;
            state.el = Math.max(0.25, Math.min(1.5, state.el + dy * 0.008));
          }
          state.pts.set(e.pointerId, [e.clientX, e.clientY]);
          if (state.pts.size === 2) {
            const vals = Array.from(state.pts.values());
            const dist = Math.hypot(vals[0][0] - vals[1][0], vals[0][1] - vals[1][1]);
            if (state.pd > 0 && dist > 0) {
              state.d = Math.max(5, Math.min(20, (state.d * state.pd) / dist));
            }
            state.pd = dist;
            state.moved += 9;
          }
        };

        const pick = (e: PointerEvent) => {
          const rect = canvas.getBoundingClientRect();
          if (rect.width <= 0 || rect.height <= 0) return;
          const raycaster = new THREE.Raycaster();
          raycaster.setFromCamera(
            new THREE.Vector2(
              ((e.clientX - rect.left) / rect.width) * 2 - 1,
              -((e.clientY - rect.top) / rect.height) * 2 + 1,
            ),
            camera,
          );
          const hit = raycaster.intersectObjects(columns)[0];
          if (hit) {
            const data = hit.object.userData as { parish: Parish; count: number };
            setSelected(data);
          }
        };

        const onPointerUp = (e: PointerEvent) => {
          state.pts.delete(e.pointerId);
          try {
            if (canvas.hasPointerCapture(e.pointerId)) {
              canvas.releasePointerCapture(e.pointerId);
            }
          } catch {
            // ignore
          }
          if (state.moved < 8) pick(e);
          state.pd = 0;
        };

        const onPointerCancel = (e: PointerEvent) => {
          state.pts.delete(e.pointerId);
          state.pd = 0;
        };

        const onWheel = (e: WheelEvent) => {
          e.preventDefault();
          state.d = Math.max(5, Math.min(20, state.d + e.deltaY * 0.01));
        };

        canvas.addEventListener("pointerdown", onPointerDown);
        canvas.addEventListener("pointermove", onPointerMove);
        canvas.addEventListener("pointerup", onPointerUp);
        canvas.addEventListener("pointercancel", onPointerCancel);
        canvas.addEventListener("wheel", onWheel, { passive: false });

        const applySize = () => {
          const nextW = stage.clientWidth;
          if (!nextW || nextW <= 0) return;
          const nextH = Math.max(260, Math.min(440, Math.round(nextW * 0.68)));
          camera.aspect = nextW / nextH;
          camera.updateProjectionMatrix();
          renderer.setSize(nextW, nextH, false);
          canvas.style.height = `${nextH}px`;
        };

        const resizeObserver = typeof ResizeObserver !== "undefined"
          ? new ResizeObserver(applySize)
          : null;
        resizeObserver?.observe(stage);

        const loop = () => {
          if (disposed || !canvas.isConnected) return;
          if (state.auto) state.ry += 0.0032;
          updateCamera();
          renderer.render(scene, camera);
          rafId = requestAnimationFrame(loop);
        };
        loop();

        cleanup = () => {
          updateColumnsRef.current = null;
          resizeObserver?.disconnect();
          canvas.removeEventListener("pointerdown", onPointerDown);
          canvas.removeEventListener("pointermove", onPointerMove);
          canvas.removeEventListener("pointerup", onPointerUp);
          canvas.removeEventListener("pointercancel", onPointerCancel);
          canvas.removeEventListener("wheel", onWheel);
          clearColumns();
          texture.dispose();
          planeGeo.dispose();
          planeMat.dispose();
          baseGeo.dispose();
          baseMat.dispose();
          renderer.dispose();
          if (canvas.parentElement === stage) {
            stage.removeChild(canvas);
          }
        };
      })
      .catch((err) => {
        console.error("Failed to initialize 3D map:", err);
        if (!disposed) {
          setStatusText("Rendu 3D indisponible pour le moment.");
        }
      });

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      try {
        cleanup?.();
      } catch (err) {
        console.error("3D map cleanup error:", err);
      }
    };
  }, []);

  return (
    <div>
      <p className="mu">
        Carte du diocèse de Ziguinchor : une colonne par paroisse, proportionnelle au nombre d’inscrits.
        Glissez pour pivoter, utilisez la molette ou pincez pour zoomer, cliquez sur une colonne pour son détail.
      </p>
      <div className="react-chart-m3">
        <div ref={stageRef} className="react-chart-m3-stage" />
        <div className="react-chart-m3-info">
          {selected ? (
            <>
              <b style={{ color: parishColor(selected.parish) }}>●</b>{" "}
              <b>{selected.parish.name}</b> — {selected.parish.locality} · Doyenné de{" "}
              {selected.parish.deanery} · <b>{selected.count}</b> inscrit(s)
            </>
          ) : (
            statusText
          )}
        </div>
      </div>
      <div className="react-chart-lgm">
        {DEANERIES.map((deanery) => (
          <div key={deanery}>
            <h4 style={{ color: `hsl(${DEANERY_HUES[deanery]}, 72%, 42%)` }}>
              Doyenné de {deanery}
            </h4>
            <div className="react-chart-lgm-grid">
              {PARISHES.filter((p) => p.deanery === deanery).map((parish) => (
                <span key={parish.id}>
                  <u style={{ background: parishColor(parish) }} />
                  {parish.locality} : <b>{countByParish.get(parish.id) || 0}</b>
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AdminChartsSection({
  records,
  cebs,
}: {
  records: PilgrimRecord[];
  cebs: CebRecord[];
}) {
  const [statusMode, setStatusMode] = useState<ChartMode>("pie");
  const [ageMode, setAgeMode] = useState<ChartMode>("pie");
  const [transportMode, setTransportMode] = useState<ChartMode>("pie");
  const [parishMode, setParishMode] = useState<ParishChartMode>("map");
  const [cebMode, setCebMode] = useState<ChartMode>("bar");

  const data = useMemo(() => {
    const active = records.filter((r) => !isExcludedStatus(r.statut));

    const statusItems: ChartDatum[] = [
      {
        label: "En attente",
        value: records.filter((r) =>
          ["en_attente", "soumis", "a_corriger", "verifie_ceb"].includes(r.statut),
        ).length,
        color: "#d4a72c",
      },
      {
        label: "Validées",
        value: records.filter((r) => r.statut === "valide" || r.statut === "validee").length,
        color: "#1d7a46",
      },
      {
        label: "Rejetées / Annulées",
        value: records.filter((r) => isExcludedStatus(r.statut)).length,
        color: "#b3261e",
      },
    ];

    const hasChildren = active.some((r) => ageCategory(calculateAge(r.dob, r.ed)) === "enf");
    const ageBrackets: Array<{ key: "enf" | "jeunes" | "adultes" | "tage"; label: string }> = [
      ...(hasChildren ? [{ key: "enf" as const, label: "Moins de 12 ans" }] : []),
      { key: "jeunes", label: "Jeunes (12 à 35 ans)" },
      { key: "adultes", label: "Adultes (36 à 49 ans)" },
      { key: "tage", label: "3e âge (50 ans et +)" },
    ];
    const buildAgeData = (subset: PilgrimRecord[]): ChartDatum[] =>
      ageBrackets.map((bracket, idx) => ({
        label: bracket.label,
        value: subset.filter((r) => ageCategory(calculateAge(r.dob, r.ed)) === bracket.key).length,
        color: CHART_PALETTE[idx % CHART_PALETTE.length],
      }));

    const men = active.filter((r) => r.sexe === "M");
    const women = active.filter((r) => r.sexe === "F");

    const transportItems: ChartDatum[] = [
      {
        label: "Bus",
        value: active.filter((r) => r.transport === "bus").length,
        color: "#1565b8",
      },
      {
        label: "Bateaux",
        value: active.filter((r) => r.transport === "bateau").length,
        color: "#2a9d8f",
      },
    ];

    const parishItems: ChartDatum[] = PARISHES.map((parish) => ({
      label: parish.locality,
      value: active.filter((r) => r.par === parish.id).length,
      color: parishColor(parish),
    }))
      .filter((item) => item.value > 0)
      .sort((a, b) => b.value - a.value);

    const cebItems: ChartDatum[] = cebs
      .map((ceb) => ({
        label: ceb.nom,
        value: records.filter((r) => r.cebId === ceb.id).length,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 8)
      .map((item, idx) => ({
        ...item,
        color: CHART_PALETTE[idx % CHART_PALETTE.length],
      }));

    const dailyItems: ChartDatum[] = [];
    for (let k = 13; k >= 0; k--) {
      const date = new Date();
      date.setHours(0, 0, 0, 0);
      date.setDate(date.getDate() - k);
      const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      const label = `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
      const count = records.filter((r) => String(r.at || "").slice(0, 10) === iso).length;
      dailyItems.push({ label, value: count });
    }

    const logisticsItems: ChartDatum[] = [
      {
        label: "Hébergement",
        value: active.filter((r) => r.heb).length,
        color: "#1565b8",
      },
      {
        label: "Repas",
        value: active.filter((r) => r.repas).length,
        color: "#d4a72c",
      },
      {
        label: "Assistance mobilité",
        value: active.filter((r) => r.mob).length,
        color: "#2a9d8f",
      },
    ];

    return {
      active,
      men,
      women,
      statusItems,
      ageAll: buildAgeData(active),
      ageMen: buildAgeData(men),
      ageWomen: buildAgeData(women),
      transportItems,
      parishItems,
      cebItems,
      dailyItems,
      dailyTotal: dailyItems.reduce((sum, i) => sum + i.value, 0),
      logisticsItems,
    };
  }, [records, cebs]);

  const maxLogistics = Math.max(1, ...data.logisticsItems.map((i) => i.value));

  return (
    <div className="react-chart-stack">
      <section className="react-card">
        <div className="react-chart-head">
          <div>
            <h2>Évolution quotidienne des inscriptions (14 derniers jours)</h2>
            <p className="mu">Courbe des inscriptions reçues chaque jour.</p>
          </div>
          <span className="react-badge">{data.dailyTotal} sur 14 jours</span>
        </div>
        <LineAreaChart
          items={data.dailyItems}
          xLabel="Jours"
          yLabel="Inscriptions"
          title="Évolution quotidienne des inscriptions sur 14 jours"
        />
      </section>

      <div className="react-grid-2">
        <section className="react-card">
          <div className="react-chart-head">
            <h2>Répartition par statut</h2>
            <ModeSelector value={statusMode} onChange={setStatusMode} options={BASIC_MODES} />
          </div>
          <MultiChart
            items={data.statusItems}
            mode={statusMode}
            xLabel="Statuts"
            yLabel="Nombre de dossiers"
            title="Diagramme des statuts d’inscription"
          />
        </section>

        <section className="react-card">
          <div className="react-chart-head">
            <h2>Diagramme des transports</h2>
            <ModeSelector value={transportMode} onChange={setTransportMode} options={BASIC_MODES} />
          </div>
          <p className="mu">Bus ou bateau (inscriptions actives hors annulations/rejets).</p>
          <MultiChart
            items={data.transportItems}
            mode={transportMode}
            xLabel="Moyen de transport"
            yLabel="Nombre d’inscrits"
            title="Diagramme des transports"
          />
        </section>
      </div>

      <section className="react-card">
        <div className="react-chart-head">
          <div>
            <h2>Diagrammes des inscrits (tranches d’âge)</h2>
            <p className="mu">
              {data.active.length} inscrit(s) actif(s) : {data.men.length} homme(s), {data.women.length} femme(s).
            </p>
          </div>
          <ModeSelector value={ageMode} onChange={setAgeMode} options={BASIC_MODES} />
        </div>
        <div className="react-chart-age-grid">
          <div>
            <h3>Tous les inscrits ({data.active.length})</h3>
            <MultiChart
              items={data.ageAll}
              mode={ageMode}
              xLabel="Tranches d’âge"
              yLabel="Nombre d’inscrits"
              title="Tranches d’âge — Tous les inscrits"
              emptyText="Aucune tranche d’âge renseignée."
            />
          </div>
          <div>
            <h3>Hommes ({data.men.length})</h3>
            <MultiChart
              items={data.ageMen}
              mode={ageMode}
              xLabel="Tranches d’âge"
              yLabel="Nombre d’inscrits"
              title="Tranches d’âge — Hommes"
              emptyText="Aucune donnée (sexe masculin non renseigné)."
            />
          </div>
          <div>
            <h3>Femmes ({data.women.length})</h3>
            <MultiChart
              items={data.ageWomen}
              mode={ageMode}
              xLabel="Tranches d’âge"
              yLabel="Nombre d’inscrits"
              title="Tranches d’âge — Femmes"
              emptyText="Aucune donnée (sexe féminin non renseigné)."
            />
          </div>
        </div>
      </section>

      <section className="react-card">
        <div className="react-chart-head">
          <div>
            <h2>Diagramme des paroisses</h2>
            <p className="mu">Inscrits actifs par paroisse et carte 3D du diocèse de Ziguinchor.</p>
          </div>
          <ModeSelector value={parishMode} onChange={setParishMode} options={PARISH_MODES} />
        </div>
        {parishMode === "map" ? (
          <DioceseMap3D activeRecords={data.active} />
        ) : (
          <MultiChart
            items={data.parishItems}
            mode={parishMode}
            xLabel="Paroisses"
            yLabel="Nombre d’inscrits"
            title="Diagramme des paroisses"
            emptyText="Aucune inscription active par paroisse."
          />
        )}
      </section>

      <div className="react-grid-2">
        <section className="react-card">
          <div className="react-chart-head">
            <h2>Statistiques par CEB (Top 8)</h2>
            <ModeSelector value={cebMode} onChange={setCebMode} options={BASIC_MODES} />
          </div>
          {data.cebItems.length === 0 ? (
            <p className="mu">Aucune donnée CEB.</p>
          ) : (
            <MultiChart
              items={data.cebItems}
              mode={cebMode}
              xLabel="CEB"
              yLabel="Nombre d’inscrits"
              title="Statistiques par CEB (Top 8)"
              emptyText="Aucune inscription rattachée à une CEB."
            />
          )}
        </section>

        <section className="react-card">
          <h2>Besoins logistiques</h2>
          <p className="mu">Demandes exprimées par les pèlerins actifs.</p>
          <div className="react-list">
            {data.logisticsItems.map((item) => (
              <div className="react-meter-row" key={item.label}>
                <span>{item.label}</span>
                <div>
                  <i
                    style={{
                      width: `${item.value > 0 ? Math.max(4, (item.value / maxLogistics) * 100) : 0}%`,
                      background: item.color,
                    }}
                  />
                </div>
                <b>{item.value}</b>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
