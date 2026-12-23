import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export type OfficePerson = {
  id: string;
  name: string;
  status: "idle" | "busy" | "unknown";
  blocked: boolean;
  work: string;
  plate?: string;
  progress?: number | null;
};

const STATUS_LABEL = { idle: "空闲", busy: "忙碌", unknown: "待回传" } as const;
const STATUS_COLOR = { idle: "#34d399", busy: "#fb923c", unknown: "#94a3b8" } as const;

// 可扩展工位布局：总管 1号居中偏前（工位更大），员工在后排并排、人数多了自动加排；
/// 总裁 只在玻璃办公室有名牌，不占小人位。新连接账号加进员工列表即自动排工位。
type Spot = { x: number; z: number; scale: number };
function layoutPeople(people: OfficePerson[]): Map<string, Spot> {
  const spots = new Map<string, Spot>();
  const staff = people.filter((p) => p.id !== "manager");
  for (const p of people) {
    if (p.id === "manager") spots.set(p.id, { x: 0, z: 3.05, scale: 1.16 });
  }
  const perRow = staff.length <= 3 ? Math.max(1, staff.length) : Math.ceil(staff.length / 2);
  staff.forEach((p, i) => {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    const inRow = Math.min(perRow, staff.length - row * perRow);
    const spacing = inRow > 1 ? Math.min(4.3, 12.4 / (inRow - 1)) : 0;
    spots.set(p.id, {
      x: (col - (inRow - 1) / 2) * spacing,
      z: 0.45 - row * 2.45,
      scale: 1,
    });
  });
  return spots;
}
const OUTFIT: Record<string, { body: number; hair: number; accent: number; skin: number }> = {
  manager: { body: 0x1e3a5f, hair: 0x2b2118, accent: 0xe8b25a, skin: 0xffd9b3 },
  "employee-2": { body: 0x9a5a34, hair: 0xf2c230, accent: 0xfef3c7, skin: 0xffe3b3 },
  "employee-3": { body: 0xe3d5bd, hair: 0xd9c8a9, accent: 0xfda4af, skin: 0xfff0d8 },
  // Muse 4号：黄色小蛙 + 海军蓝水手服 + 红领巾（照头像配色）
  "employee-4": { body: 0x24457e, hair: 0xf7d154, accent: 0xd64541, skin: 0xf7d154 },
};
// 新员工没专属配色时按 id 哈希从调色板取，保证可扩展
const PALETTE = [
  { body: 0x0f766e, hair: 0x1f2937, accent: 0xfcd34d, skin: 0xffd9b3 },
  { body: 0x7c3aed, hair: 0x2b2118, accent: 0xfda4af, skin: 0xffe3b3 },
  { body: 0xb45309, hair: 0x111827, accent: 0xa7f3ea, skin: 0xffd9b3 },
  { body: 0xbe185d, hair: 0x3b2f2f, accent: 0xfef3c7, skin: 0xfff0d8 },
  { body: 0x0369a1, hair: 0xe8dcc4, accent: 0xfbbf24, skin: 0xffe3b3 },
];
function outfitOf(id: string) {
  const known = OUTFIT[id];
  if (known) return known;
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length] ?? PALETTE[0]!;
}

function rand(seed: number) {
  const x = Math.sin(seed * 127.1) * 43758.5453;
  return x - Math.floor(x);
}

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement("canvas");
  cv.width = w; cv.height = h;
  const c = cv.getContext("2d");
  if (c) draw(c);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const woodTexture = () => {
  const tex = canvasTexture(512, 512, (c) => {
    const tones = ["#8a5c33", "#7d5229", "#94663a", "#835831"];
    for (let i = 0; i < 8; i++) {
      c.fillStyle = tones[i % 4] ?? "#835831";
      c.fillRect(0, i * 64, 512, 64);
      c.fillStyle = "rgba(60,35,15,0.55)";
      c.fillRect(0, i * 64, 512, 3);
      c.fillRect(((i * 197) % 512), i * 64, 3, 64);
      c.strokeStyle = "rgba(255,214,150,0.10)";
      for (let g = 0; g < 5; g++) {
        c.beginPath();
        const y = i * 64 + 10 + rand(i * 10 + g) * 46;
        c.moveTo(0, y);
        c.bezierCurveTo(170, y + 4, 340, y - 4, 512, y + 2);
        c.stroke();
      }
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2.2);
  return tex;
};

const cityTexture = (seedBase: number) => canvasTexture(512, 384, (c) => {
  const g = c.createLinearGradient(0, 0, 0, 384);
  g.addColorStop(0, "#081426"); g.addColorStop(0.7, "#0d2140"); g.addColorStop(1, "#12294d");
  c.fillStyle = g; c.fillRect(0, 0, 512, 384);
  for (let i = 0; i < 70; i++) {
    c.fillStyle = `rgba(255,255,255,${0.25 + rand(seedBase + i) * 0.6})`;
    c.fillRect(rand(seedBase + i * 3) * 512, rand(seedBase + i * 7) * 170, 2, 2);
  }
  c.fillStyle = "#f5eeda";
  c.beginPath(); c.arc(430, 62, 26, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#0a1830";
  c.beginPath(); c.arc(443, 54, 22, 0, Math.PI * 2); c.fill();
  for (let b = 0; b < 11; b++) {
    const bw = 34 + rand(seedBase + b * 13) * 30;
    const bh = 110 + rand(seedBase + b * 17) * 210;
    const bx = b * 47 - 8;
    c.fillStyle = b % 2 ? "#060d1e" : "#0a1526";
    c.fillRect(bx, 384 - bh, bw, bh);
    for (let k = 0; k < 26; k++) {
      if (rand(seedBase + b * 100 + k) < 0.45) continue;
      c.fillStyle = rand(k + b) > 0.35 ? "rgba(255,196,96,0.95)" : "rgba(165,220,255,0.9)";
      c.fillRect(bx + 5 + rand(k * 3 + b) * (bw - 12), 384 - bh + 10 + rand(k * 7) * (bh - 24), 5, 7);
    }
  }
});

const screenTexture = () => canvasTexture(256, 160, (c) => {
  c.fillStyle = "#0b1c2e"; c.fillRect(0, 0, 256, 160);
  c.fillStyle = "#12293f"; c.fillRect(0, 0, 256, 22);
  ["#f87171", "#fbbf24", "#34d399"].forEach((col, i) => {
    c.fillStyle = col; c.beginPath(); c.arc(14 + i * 16, 11, 5, 0, Math.PI * 2); c.fill();
  });
  const cols = ["#7dd3fc", "#5eead4", "#fcd34d", "#c4b5fd", "#fda4af"];
  for (let ln = 0; ln < 9; ln++) {
    let x = 14 + (ln % 3) * 18;
    const y = 38 + ln * 13;
    for (let seg = 0; seg < 4; seg++) {
      const wdt = 22 + rand(ln * 10 + seg) * 52;
      if (x + wdt > 242) break;
      c.fillStyle = cols[(ln + seg) % cols.length] ?? "#7dd3fc";
      c.globalAlpha = 0.85;
      c.fillRect(x, y, wdt, 6);
      x += wdt + 10;
    }
  }
  c.globalAlpha = 1;
});

const plateTexture = (text: string, bg: string, fg: string, big = false) =>
  canvasTexture(big ? 1024 : 512, big ? 192 : 128, (c) => {
    const w = big ? 1024 : 512, h = big ? 192 : 128;
    c.fillStyle = bg;
    c.beginPath(); c.roundRect(2, 2, w - 4, h - 4, 26); c.fill();
    c.strokeStyle = "rgba(255,255,255,0.35)"; c.lineWidth = 4;
    c.beginPath(); c.roundRect(8, 8, w - 16, h - 16, 20); c.stroke();
    c.fillStyle = fg;
    c.font = `700 ${big ? 84 : 56}px "PingFang SC","Microsoft YaHei",sans-serif`;
    c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText(text, w / 2, h / 2 + 3, w - 48);
  });

const whiteboardTexture = () => canvasTexture(512, 384, (c) => {
  c.fillStyle = "#eef2f7"; c.fillRect(0, 0, 512, 384);
  c.fillStyle = "#1e3a5f";
  c.font = `700 44px "PingFang SC","Microsoft YaHei",sans-serif`;
  c.fillText("本周目标", 36, 66);
  c.font = `34px "PingFang SC","Microsoft YaHei",sans-serif`;
  c.fillStyle = "#475569";
  c.fillText("额度 ✓   视频额度 ✓", 36, 140);
  c.fillText("派活 → 讨论 → 回写进度", 36, 205);
  c.fillText("汇总 → 总裁审核", 36, 270);
  c.strokeStyle = "#e8b25a"; c.lineWidth = 7;
  c.beginPath(); c.moveTo(36, 88); c.lineTo(240, 88); c.stroke();
  c.fillStyle = "#f59e0b"; c.fillRect(408, 292, 66, 66);
  c.fillStyle = "#fda4af"; c.fillRect(330, 292, 66, 66);
});

const rugTexture = () => canvasTexture(512, 384, (c) => {
  c.fillStyle = "#26355c"; c.fillRect(0, 0, 512, 384);
  c.strokeStyle = "#c9963f"; c.lineWidth = 6;
  c.strokeRect(22, 22, 468, 340);
  c.strokeStyle = "rgba(201,150,63,0.45)"; c.lineWidth = 3;
  c.strokeRect(44, 44, 424, 296);
  c.fillStyle = "rgba(255,255,255,0.05)";
  for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) {
    c.beginPath();
    c.arc(96 + i * 64, 84 + j * 72, 15, 0, Math.PI * 2);
    c.fill();
  }
});

type Rig = {
  id: string;
  group: THREE.Group;
  armL: THREE.Group; armR: THREE.Group;
  shinL: THREE.Group; shinR: THREE.Group;
  head: THREE.Group;
  ringMat: THREE.MeshBasicMaterial;
  screenMat: THREE.MeshBasicMaterial;
  anchor: THREE.Vector3;
  phase: number;
};

const mat = (color: number, roughness = 0.8, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });

function box(w: number, h: number, d: number, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function rbox(w: number, h: number, d: number, r: number, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, r), material);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function cyl(rt: number, rb: number, h: number, material: THREE.Material, x = 0, y = 0, z = 0, seg = 20) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), material);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function ball(r: number, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 28, 22), material);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function buildPlant(scale = 1) {
  const g = new THREE.Group();
  g.add(cyl(0.26, 0.2, 0.46, mat(0x8a4b2a, 0.9), 0, 0.23, 0));
  g.add(cyl(0.05, 0.07, 0.5, mat(0x5b3d24, 0.95), 0, 0.66, 0));
  const greens = [0x22c55e, 0x16a34a, 0x2f9e5f];
  for (let i = 0; i < 9; i++) {
    const leaf = ball(0.3, mat(greens[i % 3] ?? 0x22c55e, 0.9),
      Math.cos(i * 2.4) * 0.3, 1.05 + rand(i * 3) * 0.45, Math.sin(i * 2.4) * 0.3);
    leaf.scale.set(1, 0.72, 1);
    g.add(leaf);
  }
  g.scale.setScalar(scale);
  return g;
}

function buildChair(color: number) {
  const g = new THREE.Group();
  const m = mat(color, 0.75);
  g.add(rbox(0.82, 0.14, 0.78, 0.06, m, 0, 0.56, 0));
  const back = rbox(0.82, 1.0, 0.14, 0.06, m, 0, 1.12, -0.4);
  back.rotation.x = -0.1;
  g.add(back);
  g.add(cyl(0.05, 0.05, 0.5, mat(0x64748b, 0.35, 0.8), 0, 0.28, 0));
  for (let i = 0; i < 5; i++) {
    const leg = box(0.5, 0.05, 0.08, mat(0x475569, 0.4, 0.7), Math.cos(i * 1.257) * 0.24, 0.05, Math.sin(i * 1.257) * 0.24);
    leg.rotation.y = -i * 1.257;
    g.add(leg);
  }
  return g;
}

function buildCharacter(id: string) {
  const outfit = outfitOf(id);
  const g = new THREE.Group();
  const bodyMat = mat(outfit.body, 0.72);
  const skinMat = mat(outfit.skin, 0.6);
  // torso
  g.add(rbox(0.74, 0.8, 0.48, 0.2, bodyMat, 0, 1.02, 0));
  // collar / tie accent
  const tie = box(0.16, 0.42, 0.04, mat(outfit.accent, 0.55), 0, 1.12, 0.25);
  tie.rotation.x = 0.06;
  g.add(tie);
  // head group
  const head = new THREE.Group();
  head.position.set(0, 1.74, 0.02);
  head.add(ball(0.38, skinMat));
  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.405, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.52),
    mat(outfit.hair, 0.85));
  hair.position.set(0, 0.045, -0.03);
  hair.rotation.x = -0.22;
  hair.castShadow = true;
  head.add(hair);
  if (id === "employee-2") { // 小揪揪
    head.add(ball(0.13, mat(outfit.hair, 0.85), 0, 0.42, -0.08));
  }
  if (id === "employee-3") { // 两侧发团
    head.add(ball(0.15, mat(outfit.hair, 0.85), -0.36, 0.18, -0.05));
    head.add(ball(0.15, mat(outfit.hair, 0.85), 0.36, 0.18, -0.05));
  }
  const eyeMat = mat(id === "employee-4" ? 0x2e7d32 : 0x1f2937, 0.35);
  head.add(ball(0.045, eyeMat, -0.13, 0.0, 0.355));
  head.add(ball(0.045, eyeMat, 0.13, 0.0, 0.355));
  const cheekMat = new THREE.MeshStandardMaterial({ color: 0xfb7185, roughness: 0.8, transparent: true, opacity: 0.55 });
  const chL = ball(0.075, cheekMat, -0.22, -0.12, 0.3); chL.scale.set(1, 0.6, 0.5);
  const chR = ball(0.075, cheekMat, 0.22, -0.12, 0.3); chR.scale.set(1, 0.6, 0.5);
  head.add(chL, chR);
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.016, 8, 18, Math.PI),
    mat(0x9a3412, 0.6));
  mouth.position.set(0, -0.13, 0.36);
  mouth.rotation.z = Math.PI;
  head.add(mouth);
  if (id === "manager") { // 总管耳麦
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.035, 8, 28, Math.PI), mat(0x111827, 0.5));
    band.rotation.z = 0;
    band.position.y = 0.02;
    head.add(band);
    head.add(rbox(0.12, 0.2, 0.2, 0.04, mat(0x111827, 0.5), -0.4, -0.02, 0));
    const mic = cyl(0.018, 0.018, 0.34, mat(0x111827, 0.5), -0.3, -0.22, 0.18);
    mic.rotation.z = 1.1; mic.rotation.x = 0.4;
    head.add(mic);
    head.add(ball(0.045, mat(0xe8b25a, 0.4, 0.4), -0.16, -0.27, 0.3));
  }
  g.add(head);
  // arms (shoulder pivots)
  const mkArm = (side: 1 | -1) => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.42, 1.3, 0.04);
    const upper = cyl(0.105, 0.09, 0.52, bodyMat, 0, -0.26, 0);
    pivot.add(upper);
    pivot.add(ball(0.1, skinMat, 0, -0.56, 0.02));
    pivot.rotation.z = side * 0.16;
    g.add(pivot);
    return pivot;
  };
  const armL = mkArm(-1);
  const armR = mkArm(1);
  // legs: thigh forward + shin pivot at knee
  const mkLeg = (side: 1 | -1) => {
    const thigh = cyl(0.13, 0.11, 0.5, mat(0x2b3550, 0.8), side * 0.19, 0.6, 0.28);
    thigh.rotation.x = Math.PI / 2 - 0.12;
    g.add(thigh);
    const shin = new THREE.Group();
    shin.position.set(side * 0.19, 0.57, 0.52);
    shin.add(cyl(0.095, 0.08, 0.5, mat(0x2b3550, 0.8), 0, -0.25, 0));
    shin.add(rbox(0.17, 0.1, 0.3, 0.04, mat(0x111827, 0.6), 0, -0.52, 0.07));
    g.add(shin);
    return shin;
  };
  const shinL = mkLeg(-1);
  const shinR = mkLeg(1);
  return { group: g, armL, armR, shinL, shinR, head };
}

function buildWorkstation(person: OfficePerson, spot: Spot) {
  const g = new THREE.Group();
  g.position.set(spot.x, 0, spot.z);
  g.scale.setScalar(spot.scale);
  const wood = mat(0x7a4f2a, 0.72);
  const woodTop = mat(0x96683c, 0.62);
  // desk
  g.add(rbox(2.3, 0.12, 1.05, 0.04, woodTop, 0, 0.82, 0.42));
  g.add(box(0.12, 0.78, 0.9, wood, -1.02, 0.39, 0.42));
  g.add(box(0.62, 0.72, 0.88, wood, 0.78, 0.38, 0.42)); // drawer unit
  g.add(box(0.5, 0.04, 0.04, mat(0xe8b25a, 0.35, 0.7), 0.78, 0.58, 0.88));
  g.add(box(0.5, 0.04, 0.04, mat(0xe8b25a, 0.35, 0.7), 0.78, 0.34, 0.88));
  // chair + character
  const chair = buildChair(person.id === "manager" ? 0x312e4a : 0x334155);
  chair.position.set(0.14, 0, -0.62);
  g.add(chair);
  const ch = buildCharacter(person.id);
  ch.group.position.set(0.14, 0.06, -0.58);
  ch.group.traverse((o) => { o.userData.personId = person.id; });
  g.add(ch.group);
  // invisible hit cylinder
  const hit = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 2.5, 10),
    new THREE.MeshBasicMaterial({ visible: false }));
  hit.position.set(0.14, 1.25, -0.3);
  hit.userData.personId = person.id;
  g.add(hit);
  // monitor (offset left, screen angled toward viewer)
  const mon = new THREE.Group();
  mon.position.set(-0.55, 0.88, 0.28);
  mon.rotation.y = 0.24;
  mon.add(rbox(1.0, 0.64, 0.06, 0.02, mat(0x111827, 0.45), 0, 0.42, 0));
  const screenMat = new THREE.MeshBasicMaterial({ map: screenTexture() });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.56), screenMat);
  screen.position.set(0, 0.42, 0.035);
  mon.add(screen);
  mon.add(box(0.1, 0.24, 0.08, mat(0x1f2937, 0.5), 0, 0.02, -0.03));
  mon.add(rbox(0.44, 0.04, 0.26, 0.02, mat(0x1f2937, 0.5), 0, -0.08, 0.02));
  g.add(mon);
  // keyboard + mug + papers + desk lamp for manager
  const kb = rbox(0.78, 0.045, 0.3, 0.02, mat(0xe2e8f0, 0.55), 0.22, 0.9, 0.62);
  kb.rotation.y = -0.05;
  g.add(kb);
  const outfit = outfitOf(person.id);
  g.add(cyl(0.085, 0.075, 0.17, mat(outfit.accent, 0.5), 0.92, 0.97, 0.35));
  const paper = box(0.5, 0.02, 0.36, mat(0xf8fafc, 0.9), -0.88, 0.9, 0.66);
  paper.rotation.y = 0.3;
  g.add(paper);
  if (person.id === "manager") {
    g.add(cyl(0.03, 0.1, 0.06, mat(0x334155, 0.4, 0.6), 1.0, 0.91, 0.05));
    const stem = cyl(0.025, 0.025, 0.62, mat(0x64748b, 0.35, 0.8), 0.94, 1.2, 0.05);
    stem.rotation.z = 0.25;
    g.add(stem);
    const shade = cyl(0.09, 0.16, 0.2, mat(0xe8b25a, 0.45, 0.3), 0.82, 1.5, 0.08);
    shade.rotation.z = 0.5;
    g.add(shade);
    const bulb = ball(0.06, new THREE.MeshBasicMaterial({ color: 0xffe2a8 }), 0.78, 1.44, 0.08);
    g.add(bulb);
  }
  // nameplate on desk front
  const plate = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.27),
    new THREE.MeshBasicMaterial({ map: plateTexture(person.plate ?? person.name, "#c9963f", "#2b1c08") }));
  plate.position.set(0, 0.5, 0.96);
  plate.rotation.x = -0.08;
  g.add(plate);
  // status ring on floor
  const ringMat = new THREE.MeshBasicMaterial({
    color: STATUS_COLOR[person.status], transparent: true, opacity: 0.85, side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.28, 1.42, 48), ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(0, 0.02, 0.1);
  g.add(ring);
  const anchor = new THREE.Vector3(spot.x + 0.14 * spot.scale, 2.62 * spot.scale, spot.z - 0.58 * spot.scale);
  return {
    group: g, hit,
    rig: {
      id: person.id, group: ch.group, armL: ch.armL, armR: ch.armR,
      shinL: ch.shinL, shinR: ch.shinR, head: ch.head,
      ringMat, screenMat, anchor, phase: spot.x * 1.3,
    } satisfies Rig,
  };
}

export function Office3D({
  people,
  selectedId,
  onSelect,
}: {
  people: OfficePerson[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const mountRef = useRef<HTMLDivElement>(null);
  const bubbleRefs = useRef(new Map<string, HTMLButtonElement>());
  const peopleRef = useRef(people);
  peopleRef.current = people;
  const selectedRef = useRef(selectedId);
  selectedRef.current = selectedId;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const apiRef = useRef<{ goPreset: (name: "all" | "boss" | "patrol") => void } | null>(null);
  const [patrol, setPatrol] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      setError("当前设备无法开启 WebGL 3D，请用下方员工卡查看详情。");
      return;
    }
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    mount.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.touchAction = "none";
    renderer.domElement.setAttribute("aria-label", "3D muse kk园区：拖动旋转，滚轮或双指缩放，点击员工小人查看详情");

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a1122);
    scene.fog = new THREE.Fog(0x0a1122, 34, 60);
    const camera = new THREE.PerspectiveCamera(36, 1.4, 0.1, 120);
    camera.position.set(12.5, 11, 14.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.9, -0.3);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = false;
    controls.minDistance = 6;
    controls.maxDistance = 34;
    controls.maxPolarAngle = 1.32;
    controls.minPolarAngle = 0.25;
    controls.autoRotateSpeed = 1.1;

    // lights: warm key + fill + rim
    scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x4a3220, 0.75));
    const key = new THREE.DirectionalLight(0xffe3b3, 2.4);
    key.position.set(9, 15, 8);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -13; key.shadow.camera.right = 13;
    key.shadow.camera.top = 13; key.shadow.camera.bottom = -13;
    key.shadow.camera.far = 45;
    key.shadow.bias = -0.0004;
    scene.add(key);
    const fill = new THREE.DirectionalLight(0x9db8e8, 0.55);
    fill.position.set(-10, 8, 6);
    scene.add(fill);
    const warm = new THREE.PointLight(0xffbe5a, 55, 20, 1.8);
    warm.position.set(0, 4.6, 1.5);
    scene.add(warm);
    const bossLight = new THREE.PointLight(0xffd9a0, 26, 11, 1.8);
    bossLight.position.set(0, 3.6, -4.6);
    scene.add(bossLight);

    const room = new THREE.Group();
    scene.add(room);
    // floor + rug
    const floor = new THREE.Mesh(new THREE.BoxGeometry(17.4, 0.3, 12.4),
      new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.78 }));
    floor.position.y = -0.15;
    floor.receiveShadow = true;
    room.add(floor);
    const rug = new THREE.Mesh(new THREE.PlaneGeometry(11.6, 7.6),
      new THREE.MeshStandardMaterial({ map: rugTexture(), roughness: 0.95 }));
    rug.rotation.x = -Math.PI / 2;
    rug.position.set(0, 0.012, 1.15);
    rug.receiveShadow = true;
    room.add(rug);
    // walls (back + left, cutaway isometric)
    const wallMat = mat(0x1b2947, 0.92);
    const backWall = box(17.4, 5.6, 0.3, wallMat, 0, 2.8, -6.2);
    backWall.castShadow = false;
    room.add(backWall);
    const leftWall = box(0.3, 5.6, 12.4, mat(0x16223c, 0.92), -8.7, 2.8, 0);
    leftWall.castShadow = false;
    room.add(leftWall);
    // wainscot trim
    room.add(box(17.4, 0.18, 0.36, mat(0xc9963f, 0.5, 0.4), 0, 1.05, -6.18));
    room.add(box(0.36, 0.18, 12.4, mat(0xc9963f, 0.5, 0.4), -8.68, 1.05, 0));
    // windows with city night (left/right of glass office)
    for (const wx of [-6.1, 6.1]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 3.1),
        new THREE.MeshBasicMaterial({ map: cityTexture(wx > 0 ? 500 : 90) }));
      win.position.set(wx, 3.05, -6.03);
      room.add(win);
      const frameMat = mat(0x2c3a5c, 0.5, 0.4);
      room.add(box(4.06, 0.12, 0.1, frameMat, wx, 4.66, -6.0));
      room.add(box(4.06, 0.12, 0.1, frameMat, wx, 1.44, -6.0));
      room.add(box(0.12, 3.3, 0.1, frameMat, wx - 2.0, 3.05, -6.0));
      room.add(box(0.12, 3.3, 0.1, frameMat, wx + 2.0, 3.05, -6.0));
      room.add(box(0.08, 3.1, 0.08, frameMat, wx, 3.05, -6.0));
      room.add(box(3.9, 0.08, 0.08, frameMat, wx, 3.05, -6.0));
    }
    // ceiling light panels (emissive, no ceiling slab so camera sees in)
    for (const [lx, lz] of [[-4.5, 0.5], [4.5, 0.5], [0, 3.2], [-4.5, -4.4], [4.5, -4.4]] as const) {
      const panel = box(2.4, 0.08, 0.9, new THREE.MeshBasicMaterial({ color: 0xffe9c4 }), lx, 5.45, lz);
      panel.castShadow = false;
      room.add(panel);
      room.add(box(2.55, 0.06, 1.05, mat(0x334155, 0.5, 0.5), lx, 5.52, lz));
    }

    // ---- glass president office (back center) ----
    const boss = new THREE.Group();
    room.add(boss);
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xbfe3ff, transparent: true, opacity: 0.16, roughness: 0.06, metalness: 0,
      depthWrite: false, side: THREE.DoubleSide,
    });
    const alu = mat(0x9fb0c9, 0.3, 0.85);
    const glassFront = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 3.9), glassMat);
    glassFront.position.set(0, 1.95, -3.35);
    glassFront.renderOrder = 6;
    boss.add(glassFront);
    for (const sx of [-3.3, 3.3]) {
      const side = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 3.9), glassMat);
      side.position.set(sx, 1.95, -4.7);
      side.rotation.y = Math.PI / 2;
      side.renderOrder = 6;
      boss.add(side);
      boss.add(box(0.1, 3.9, 0.1, alu, sx, 1.95, -3.35));
      boss.add(box(0.1, 0.12, 2.75, alu, sx, 3.92, -4.7));
      boss.add(box(0.1, 0.12, 2.75, alu, sx, 0.06, -4.7));
    }
    for (const mx of [-1.65, 0, 1.65]) boss.add(box(0.08, 3.9, 0.08, alu, mx, 1.95, -3.35));
    boss.add(box(6.7, 0.14, 0.12, alu, 0, 3.94, -3.35));
    boss.add(box(6.7, 0.12, 0.12, alu, 0, 0.06, -3.35));
    // shine stripes on glass
    for (const [sx, sw] of [[-2.2, 0.55], [1.9, 0.34]] as const) {
      const shine = new THREE.Mesh(new THREE.PlaneGeometry(sw, 3.7),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.07, depthWrite: false }));
      shine.position.set(sx, 1.95, -3.33);
      shine.rotation.z = 0.32;
      shine.renderOrder = 7;
      boss.add(shine);
    }
    // president desk + throne chair + nameplate (no person: 总裁是用户本人)
    boss.add(rbox(3.9, 0.16, 1.35, 0.05, mat(0x8a5c33, 0.55), 0, 1.02, -4.85));
    boss.add(box(3.6, 0.92, 1.1, mat(0x5f3c1f, 0.7), 0, 0.5, -4.85));
    const bossPlate = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.42),
      new THREE.MeshBasicMaterial({ map: plateTexture("👑 总裁", "#e8b25a", "#2b1c08") }));
    bossPlate.position.set(0, 0.58, -4.28);
    boss.add(bossPlate);
    const throne = buildChair(0x3b3757);
    throne.scale.setScalar(1.35);
    throne.position.set(0, 0, -5.75);
    boss.add(throne);
    // desk monitor / papers / gold mug / trophy
    const bmon = new THREE.Group();
    bmon.position.set(-1.15, 1.1, -5.05);
    bmon.rotation.y = 0.3;
    bmon.add(rbox(1.15, 0.72, 0.06, 0.02, mat(0x111827, 0.45), 0, 0.46, 0));
    const bscreen = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.62),
      new THREE.MeshBasicMaterial({ map: screenTexture() }));
    bscreen.position.set(0, 0.46, 0.035);
    bmon.add(bscreen);
    bmon.add(box(0.1, 0.2, 0.08, mat(0x1f2937, 0.5), 0, 0.0, -0.03));
    boss.add(bmon);
    boss.add(box(0.72, 0.03, 0.5, mat(0xf8fafc, 0.9), 0.7, 1.12, -4.7));
    boss.add(cyl(0.1, 0.09, 0.2, mat(0xe8b25a, 0.35, 0.6), 1.5, 1.2, -5.05));
    const trophy = new THREE.Group();
    trophy.position.set(2.55, 0, -5.5);
    trophy.add(box(0.55, 1.0, 0.55, mat(0x334155, 0.6), 0, 0.5, 0));
    trophy.add(cyl(0.09, 0.16, 0.34, mat(0xf2c230, 0.25, 0.85), 0, 1.32, 0));
    trophy.add(cyl(0.045, 0.045, 0.2, mat(0xf2c230, 0.25, 0.85), 0, 1.08, 0));
    boss.add(trophy);
    const bossPlant = buildPlant(0.95);
    bossPlant.position.set(-2.7, 0, -5.55);
    boss.add(bossPlant);
    // sign above glass + avatar medallion on glass
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.86),
      new THREE.MeshBasicMaterial({ map: plateTexture("muse kk园区", "#16213c", "#fcd34d", true), transparent: true }));
    sign.position.set(0, 4.55, -3.3);
    boss.add(sign);
    const medallion = new THREE.Mesh(new THREE.CircleGeometry(0.52, 40),
      new THREE.MeshBasicMaterial({
        map: canvasTexture(256, 256, (c) => {
          const g = c.createRadialGradient(128, 100, 20, 128, 128, 130);
          g.addColorStop(0, "#f6d488"); g.addColorStop(1, "#c9963f");
          c.fillStyle = g; c.beginPath(); c.arc(128, 128, 126, 0, Math.PI * 2); c.fill();
          c.font = "118px sans-serif"; c.textAlign = "center"; c.textBaseline = "middle";
          c.fillText("👑", 128, 104);
          c.fillStyle = "#2b1c08";
          c.font = `700 40px "PingFang SC","Microsoft YaHei",sans-serif`;
          c.fillText("总裁", 128, 196);
        }),
        transparent: true,
      }));
    medallion.position.set(2.62, 2.95, -3.32);
    medallion.renderOrder = 8;
    boss.add(medallion);

    // ---- props: server rack / bookshelf / whiteboard / water cooler / meeting table / sofa ----
    const blinkers: THREE.MeshBasicMaterial[] = [];
    const rack = new THREE.Group();
    rack.position.set(7.55, 0, -4.7);
    rack.rotation.y = -0.35;
    rack.add(rbox(1.25, 3.1, 0.85, 0.05, mat(0x1c2739, 0.45, 0.5), 0, 1.55, 0));
    for (let u = 0; u < 7; u++) {
      rack.add(box(1.08, 0.34, 0.04, mat(u % 2 ? 0x27364f : 0x22304a, 0.4, 0.5), 0, 0.42 + u * 0.4, 0.44));
      for (let led = 0; led < 5; led++) {
        const lm = new THREE.MeshBasicMaterial({ color: [0x34d399, 0x60a5fa, 0xfbbf24][(u + led) % 3] });
        const dot = new THREE.Mesh(new THREE.CircleGeometry(0.032, 10), lm);
        dot.position.set(-0.42 + led * 0.16, 0.42 + u * 0.4, 0.465);
        rack.add(dot);
        blinkers.push(lm);
      }
    }
    room.add(rack);

    const shelf = new THREE.Group();
    shelf.position.set(-7.85, 0, -4.55);
    shelf.rotation.y = 0.5;
    shelf.add(box(1.9, 2.9, 0.5, mat(0x4a3220, 0.8), 0, 1.45, 0));
    const bookCols = [0xb91c1c, 0x1d4ed8, 0x047857, 0xb45309, 0x6d28d9, 0x0e7490, 0xbe185d];
    for (let sh = 0; sh < 3; sh++) {
      shelf.add(box(1.74, 0.07, 0.44, mat(0x6f4525, 0.75), 0, 0.42 + sh * 0.86, 0.06));
      for (let bk = 0; bk < 7; bk++) {
        const bh = 0.52 + rand(sh * 20 + bk) * 0.2;
        shelf.add(box(0.17, bh, 0.34, mat(bookCols[(sh * 7 + bk) % 7] ?? 0x888888, 0.8),
          -0.72 + bk * 0.24, 0.46 + sh * 0.86 + bh / 2, 0.08));
      }
    }
    room.add(shelf);

    const board = new THREE.Group();
    board.position.set(-8.5, 2.35, 0.6);
    board.rotation.y = Math.PI / 2;
    board.add(rbox(3.3, 2.2, 0.09, 0.03, mat(0x64748b, 0.4, 0.6)));
    const boardFace = new THREE.Mesh(new THREE.PlaneGeometry(3.12, 2.02),
      new THREE.MeshBasicMaterial({ map: whiteboardTexture() }));
    boardFace.position.z = 0.055;
    board.add(boardFace);
    room.add(board);

    const cooler = new THREE.Group();
    cooler.position.set(7.85, 0, -1.15);
    cooler.add(rbox(0.62, 1.25, 0.62, 0.06, mat(0xe2e8f0, 0.5), 0, 0.63, 0));
    const bottle = cyl(0.24, 0.27, 0.72, new THREE.MeshPhysicalMaterial({
      color: 0x7dd3fc, transparent: true, opacity: 0.55, roughness: 0.15, depthWrite: false,
    }), 0, 1.62, 0);
    bottle.renderOrder = 4;
    cooler.add(bottle);
    cooler.add(box(0.1, 0.08, 0.06, mat(0x2563eb, 0.5), -0.13, 1.05, 0.32));
    cooler.add(box(0.1, 0.08, 0.06, mat(0xdc2626, 0.5), 0.13, 1.05, 0.32));
    room.add(cooler);

    const meeting = new THREE.Group();
    meeting.position.set(-5.9, 0, 3.9);
    meeting.add(cyl(1.35, 1.35, 0.1, mat(0x96683c, 0.6), 0, 0.82, 0, 36));
    meeting.add(cyl(0.14, 0.2, 0.8, mat(0x5f3c1f, 0.7), 0, 0.4, 0));
    meeting.add(cyl(0.55, 0.62, 0.08, mat(0x4e3018, 0.7), 0, 0.04, 0, 28));
    const laptop = rbox(0.62, 0.04, 0.44, 0.02, mat(0x334155, 0.45, 0.4), -0.35, 0.9, 0.25);
    laptop.rotation.y = 0.5;
    meeting.add(laptop);
    const lapScreen = rbox(0.62, 0.44, 0.03, 0.01, mat(0x1f2937, 0.45), -0.47, 1.1, 0.08);
    lapScreen.rotation.y = 0.5; lapScreen.rotation.x = -0.25;
    meeting.add(lapScreen);
    meeting.add(cyl(0.08, 0.07, 0.16, mat(0xfda4af, 0.5), 0.55, 0.96, -0.3));
    meeting.add(box(0.46, 0.02, 0.34, mat(0xf8fafc, 0.9), 0.4, 0.89, 0.45));
    for (let i = 0; i < 4; i++) {
      const ang = i * (Math.PI / 2) + 0.4;
      const c = buildChair(0x2c4a5e);
      c.position.set(Math.cos(ang) * 1.85, 0, Math.sin(ang) * 1.85);
      c.rotation.y = -ang - Math.PI / 2 + Math.PI;
      meeting.add(c);
    }
    room.add(meeting);

    const sofa = new THREE.Group();
    sofa.position.set(6.1, 0, 3.9);
    sofa.rotation.y = -0.5;
    sofa.add(rbox(2.7, 0.55, 1.05, 0.16, mat(0x2c4a5e, 0.9), 0, 0.45, 0));
    sofa.add(rbox(2.7, 0.85, 0.3, 0.14, mat(0x24404f, 0.9), 0, 0.95, -0.42));
    sofa.add(rbox(0.34, 0.62, 1.05, 0.14, mat(0x24404f, 0.9), -1.32, 0.72, 0));
    sofa.add(rbox(0.34, 0.62, 1.05, 0.14, mat(0x24404f, 0.9), 1.32, 0.72, 0));
    sofa.add(rbox(0.55, 0.5, 0.16, 0.08, mat(0xe8b25a, 0.9), -0.7, 0.82, -0.22));
    sofa.add(rbox(0.55, 0.5, 0.16, 0.08, mat(0xfda4af, 0.9), 0.65, 0.82, -0.22));
    room.add(sofa);

    const floorLamp = new THREE.Group();
    floorLamp.position.set(7.7, 0, 2.2);
    floorLamp.add(cyl(0.26, 0.3, 0.07, mat(0x334155, 0.45, 0.6), 0, 0.04, 0));
    floorLamp.add(cyl(0.035, 0.035, 1.9, mat(0x64748b, 0.35, 0.8), 0, 1.0, 0));
    floorLamp.add(cyl(0.3, 0.42, 0.55, mat(0xf59e0b, 0.7), 0, 2.1, 0));
    floorLamp.add(ball(0.13, new THREE.MeshBasicMaterial({ color: 0xffe2a8 }), 0, 2.0, 0));
    room.add(floorLamp);

    for (const [px, pz, ps] of [[-7.9, 5.2, 1.25], [7.95, 5.3, 1.1], [-7.95, -1.9, 0.95], [4.6, -5.5, 0.9], [-4.6, -5.5, 0.9]] as const) {
      const p = buildPlant(ps);
      p.position.set(px, 0, pz);
      room.add(p);
    }

    // ---- people ----
    const rigs = new Map<string, Rig>();
    const hits: THREE.Object3D[] = [];
    const spots = layoutPeople(peopleRef.current);
    for (const person of peopleRef.current) {
      const ws = buildWorkstation(person, spots.get(person.id) ?? { x: 0, z: 0, scale: 1 });
      scene.add(ws.group);
      rigs.set(person.id, ws.rig);
      hits.push(ws.hit);
    }

    // camera presets + tween
    let aspect = 1.4;
    const preset = (name: "all" | "boss") => {
      const f = aspect < 0.85 ? 1.5 : aspect < 1.2 ? 1.22 : 1;
      return name === "all"
        ? { pos: new THREE.Vector3(12.5 * f, 11 * f, 14.5 * f), tg: new THREE.Vector3(0, 0.9, -0.3) }
        : { pos: new THREE.Vector3(0, 4.6, 5.2), tg: new THREE.Vector3(0, 1.5, -4.4) };
    };
    let tween: { p0: THREE.Vector3; p1: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3; start: number } | null = null;
    apiRef.current = {
      goPreset: (name) => {
        if (name === "patrol") {
          controls.autoRotate = !controls.autoRotate;
          setPatrol(controls.autoRotate);
          return;
        }
        controls.autoRotate = false;
        setPatrol(false);
        const p = preset(name);
        tween = {
          p0: camera.position.clone(), p1: p.pos,
          t0: controls.target.clone(), t1: p.tg,
          start: performance.now(),
        };
      },
    };
    // initial framing by aspect once sized
    let framed = false;

    const resize = () => {
      const w = Math.max(300, mount.clientWidth);
      const h = Math.max(300, mount.clientHeight);
      aspect = w / h;
      renderer.setSize(w, h);
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      if (!framed) {
        framed = true;
        const p = preset("all");
        camera.position.copy(p.pos);
        controls.target.copy(p.tg);
      }
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(mount);

    // tap-to-select (drag rotates, tap picks)
    const ray = new THREE.Raycaster();
    let downAt: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => { downAt = { x: e.clientX, y: e.clientY }; };
    const onUp = (e: PointerEvent) => {
      if (!downAt) return;
      const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
      downAt = null;
      if (moved > 7) return;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const found = ray.intersectObjects(hits, false)[0];
      const id = found?.object.userData.personId as string | undefined;
      if (id) onSelectRef.current(id);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    const clock = new THREE.Clock();
    let raf = 0;
    const projV = new THREE.Vector3();
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const t = clock.getElapsedTime();
      if (tween) {
        const k = Math.min(1, (performance.now() - tween.start) / 950);
        const ease = 1 - Math.pow(1 - k, 3);
        camera.position.lerpVectors(tween.p0, tween.p1, ease);
        controls.target.lerpVectors(tween.t0, tween.t1, ease);
        if (k >= 1) tween = null;
      }
      controls.update();

      // server LEDs blink
      blinkers.forEach((lm, i) => {
        const on = reduced || Math.sin(t * 3.2 + i * 1.71) > -0.25;
        lm.color.setHex(on ? [0x34d399, 0x60a5fa, 0xfbbf24][i % 3] ?? 0x34d399 : 0x1e293b);
      });

      const w = mount.clientWidth;
      const h = mount.clientHeight;
      for (const person of peopleRef.current) {
        const rig = rigs.get(person.id);
        if (!rig) continue;
        const busy = person.status === "busy";
        const idle = person.status === "idle";
        // breathing / typing / leg swing
        rig.group.position.y = 0.06 + (reduced ? 0 : Math.sin(t * (busy ? 6 : 1.9) + rig.phase) * (busy ? 0.012 : 0.02));
        rig.head.rotation.z = reduced ? 0 : Math.sin(t * 0.9 + rig.phase) * 0.045;
        rig.head.rotation.x = busy ? 0.14 : idle ? Math.sin(t * 0.7 + rig.phase) * 0.05 : 0.08;
        const reach = busy ? -1.02 : idle ? -0.55 : -0.3;
        const tapL = busy && !reduced ? Math.sin(t * 13 + rig.phase) * 0.17 : 0;
        const tapR = busy && !reduced ? Math.sin(t * 13 + rig.phase + Math.PI) * 0.17 : 0;
        rig.armL.rotation.x += (reach + tapL - rig.armL.rotation.x) * 0.35;
        rig.armR.rotation.x += (reach + tapR - rig.armR.rotation.x) * 0.35;
        const swing = idle && !reduced ? Math.sin(t * 2.7 + rig.phase) * 0.34 : 0;
        rig.shinL.rotation.x += (swing - rig.shinL.rotation.x) * 0.2;
        rig.shinR.rotation.x += (-swing - rig.shinR.rotation.x) * 0.2;
        // status ring + screen tint
        const col = person.blocked ? "#f87171" : STATUS_COLOR[person.status];
        rig.ringMat.color.set(col);
        rig.ringMat.opacity = selectedRef.current === person.id
          ? 0.65 + Math.sin(t * 4) * 0.3
          : 0.8;
        rig.screenMat.color.set(busy ? "#a7f3ea" : idle ? "#cfe4ff" : "#5b6b82");
        // project bubble
        const el = bubbleRefs.current.get(person.id);
        if (el) {
          projV.copy(rig.anchor).project(camera);
          const behind = projV.z > 1;
          const x = (projV.x * 0.5 + 0.5) * w;
          const y = (-projV.y * 0.5 + 0.5) * h;
          el.style.transform = `translate(-50%,-100%) translate(${x.toFixed(1)}px,${(y - 8).toFixed(1)}px)`;
          el.style.opacity = behind ? "0" : "1";
          el.style.pointerEvents = behind ? "none" : "auto";
        }
      }
      renderer.render(scene, camera);
    };
    frame();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      controls.dispose();
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          const m = o.material as THREE.Material | THREE.Material[];
          (Array.isArray(m) ? m : [m]).forEach((mm) => {
            const withMap = mm as THREE.MeshBasicMaterial;
            withMap.map?.dispose();
            mm.dispose();
          });
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
      apiRef.current = null;
    };
    // scene built once; people status/work flow through peopleRef each frame
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0a1122]">
      <div ref={mountRef} className="absolute inset-0" />
      {error && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-slate-300">
          {error}
        </div>
      )}
      {/* head bubbles: status + current work + progress, tap to open detail */}
      {people.map((p) => {
        const col = p.blocked ? "#f87171" : STATUS_COLOR[p.status];
        return (
          <button
            key={p.id}
            type="button"
            ref={(el) => {
              if (el) bubbleRefs.current.set(p.id, el);
              else bubbleRefs.current.delete(p.id);
            }}
            aria-label={`查看 ${p.name} 详情（${STATUS_LABEL[p.status]}）`}
            onClick={() => onSelect(p.id)}
            className="absolute top-0 left-0 z-10 w-[118px] rounded-xl border bg-[#0d1426]/95 px-2.5 py-1.5 text-left shadow-lg will-change-transform sm:w-[168px]"
            style={{ borderColor: col, opacity: 0 }}
          >
            <span className="flex items-center gap-1.5 text-xs font-bold text-slate-50">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: col }} />
              <span className="truncate">{p.name} · {STATUS_LABEL[p.status]}{p.blocked ? " · 视频受限" : ""}</span>
            </span>
            <span className="mt-0.5 block truncate text-[11px] text-slate-300">{p.work}</span>
            {p.progress !== null && p.progress !== undefined && (
              <span className="mt-1 flex items-center gap-1.5">
                <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-700">
                  <span className="block h-full rounded-full" style={{ width: `${p.progress}%`, background: col }} />
                </span>
                <span className="text-[11px] font-bold text-slate-100 tabular-nums">{p.progress}%</span>
              </span>
            )}
          </button>
        );
      })}
      <div className="absolute top-3 left-3 z-10 flex gap-1.5">
        <button type="button" aria-label="全景视角" onClick={() => apiRef.current?.goPreset("all")}
          className="rounded-full bg-black/55 px-3.5 py-2 text-sm font-bold text-amber-100 backdrop-blur">
          全景
        </button>
        <button type="button" aria-label="总裁视角" onClick={() => apiRef.current?.goPreset("boss")}
          className="rounded-full bg-black/55 px-3.5 py-2 text-sm font-bold text-amber-100 backdrop-blur">
          总裁视角
        </button>
        <button type="button" aria-label={patrol ? "停止巡查环绕" : "巡查环绕"} aria-pressed={patrol}
          onClick={() => apiRef.current?.goPreset("patrol")}
          className={`rounded-full px-3.5 py-2 text-sm font-bold backdrop-blur ${patrol ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-black/55 text-amber-100"}`}>
          {patrol ? "巡查中…" : "巡查"}
        </button>
      </div>
      <div className="pointer-events-none absolute bottom-3 left-3 z-10 hidden rounded-full bg-black/45 px-3 py-1.5 text-xs text-slate-200 backdrop-blur sm:block">
        拖动旋转 · 滚轮/双指缩放 · 点小人或气泡看详情
      </div>
    </div>
  );
}
