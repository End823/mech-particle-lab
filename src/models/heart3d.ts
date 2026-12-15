import { MechanicalModelDef, MechanicalPartMeta, ParticleGeometryData } from '../types';
import { multiplyMat4, setIdentity, setRotationX, setRotationY } from '../math/mat4';
import { ParticleWriter, RGB, brightenRGB, mixRGB } from './primitives';
import { HEART_NAME_POINTS, HEART_LOVE_POINTS } from './heartNamePoints';

/**
 * 立体爱心 · 3D Valentine Heart
 * ------------------------------------------------------------------
 * A genuine 3D heart surface sampled from the classic implicit heart
 *   (x² + 9/4·z² + y² − 1)³ − x²·y³ − 9/80·z²·y³ = 0
 * remapped so +y is up (two lobes on top, cusp at the bottom) to match
 * the engine's world frame. Particles are distributed by radial
 * ray-marching from an interior centre, giving an even surface shell.
 * Colour is a vertical gradient: light pink at the lobes → deep red
 * at the cusp, with a subtle front-face sparkle and a soft inner fill.
 */

// Gradient stops (pink → red)
const COL_LIGHT_PINK: RGB = [1.00, 0.74, 0.86];
const COL_HOT_PINK:   RGB = [1.00, 0.34, 0.58];
const COL_DEEP_RED:   RGB = [0.88, 0.06, 0.20];
const COL_GLINT:      RGB = [1.00, 0.94, 0.97];
// Luminous golden ink: high contrast against the pink/red heart for legibility.
const COL_NAME_TOP:   RGB = [1.00, 0.94, 0.62];
const COL_NAME_BOT:   RGB = [1.00, 0.72, 0.22];
const COL_LOVE_TOP:   RGB = [1.00, 0.90, 0.55];
const COL_LOVE_BOT:   RGB = [0.98, 0.66, 0.18];
// Amber / bronze shadows for the extruded sides and back (keep real volume).
const COL_INK_SIDE:   RGB = [0.64, 0.38, 0.08];
const COL_INK_BACK:   RGB = [0.42, 0.24, 0.05];
// Flowing tassels: soft rose → warm gold, echoing the heart and the golden ink.
const COL_TASSEL_TOP: RGB = [1.00, 0.66, 0.80];
const COL_TASSEL_BOT: RGB = [1.00, 0.82, 0.42];
// Pale water sheen on the crests of the ripple ribbons.
const COL_TASSEL_GLINT: RGB = [1.00, 0.96, 0.99];

// Matrix slots: 20..26 hold the seven glyphs (one slot each, so the shader can
// reveal them one by one); slot 28 holds the flowing tassel ribbons.
const INK_SLOT_BASE = 20;
const INK_GLYPH_COUNT = 7;
const TASSEL_SLOT = 28;

const PARTS: MechanicalPartMeta[] = [
  {
    id: 0,
    matrixIndices: [0],
    anchorMatrixIndex: 0,
    anchorLocalPos: [-0.46, 0.62, 0.0],
    labelHint: [-1, 0.72],
    name: '左心叶 · 左心房曲面',
    enName: 'Left Atrial Lobe',
    shortTag: '双叶 · 心尖朝下',
    accentColor: '#ff8fb8',
    principle:
      '心形由两个对称的上叶与向下的心尖构成。此处三个自由度仅为演示用的刚体脉动，并非真实生理结构；粒子沿隐式心形曲面均匀采样，勾勒出圆润的左右心叶轮廓。',
    formula: 'F(x,y,z) = (x² + 9/4·z² + y² − 1)³ − x²·y³ − 9/80·z²·y³ = 0',
    specs: [
      { label: '曲面定义', value: '六次隐式代数曲面 (Sextic Surface)' },
      { label: '采样方式', value: '径向射线求交 + 表面抖动' },
    ],
    courses: ['工程图学', '计算机图形学', '机械设计'],
  },
  {
    id: 1,
    matrixIndices: [1],
    anchorMatrixIndex: 1,
    anchorLocalPos: [0.46, 0.62, 0.0],
    labelHint: [1, 0.72],
    name: '右心叶 · 右心房曲面',
    enName: 'Right Atrial Lobe',
    shortTag: '镜像对称 · 渐变粉',
    accentColor: '#ff6fa5',
    principle:
      '右叶与左叶关于 y-z 平面镜像对称，顶部中央形成标志性的心形凹陷。颜色自叶尖的浅粉向心尖方向逐渐过渡为深红，形成连续的视觉渐变。',
    formula: 'Symmetry:  F(−x, y, z) = F(x, y, z)',
    specs: [
      { label: '对称平面', value: 'y-z 平面 (x = 0)' },
      { label: '配色', value: '浅粉 → 桃红 → 深红（按高度 y 插值）' },
    ],
    courses: ['机械原理', '美学设计', '计算机图形学'],
  },
  {
    id: 2,
    matrixIndices: [2],
    anchorMatrixIndex: 2,
    anchorLocalPos: [0.0, -0.98, 0.0],
    labelHint: [-1, -0.86],
    name: '心尖 · 脉动装配',
    enName: 'Cardiac Apex & Pulse',
    shortTag: '心跳脉动 · 周期性缩放',
    accentColor: '#ff3b63',
    principle:
      '整颗心以双峰脉冲波形做周期性缩放，模拟心室收缩（systole）与舒张（diastole）的「咚—哒」节律。缩放矩阵绕模型中心作用，保持左右叶与心尖同步形变。',
    formula: 's(t) = 1 + A·[e^(−((φ−0.10)/0.07)²) + 0.55·e^(−((φ−0.28)/0.08)²)],  φ = (1.15t) mod 1',
    specs: [
      { label: '搏动频率', value: '≈ 1.15 Hz（约 69 次 / 分钟）' },
      { label: '收缩幅度', value: 'A = 0.05（5% 半径缩放）' },
    ],
    courses: ['机械振动', '理论力学', '生物医学工程'],
  },
  {
    id: 3,
    matrixIndices: [3],
    anchorMatrixIndex: 3,
    anchorLocalPos: [0.0, 0.06, 0.30],
    labelHint: [1, -0.10],
    name: '心体中隔 · 隐藏铭文',
    enName: 'Septum, Inner Glow & Hidden Inscription',
    shortTag: '散开显现 · 两行行书',
    accentColor: '#ff9ec2',
    principle:
      '在表面壳层之外，另有少量粒子填充心体内部，透过 Z-Buffer 深度遮挡隐约发光，赋予心形真实的体积感而非单层薄壳。约 10% 的粒子以华文行楷点阵封存「马若彬 · 我喜欢你」两行铭文：每个字形由明亮正面、琥珀侧壁与深铜背面三层粒子挤出成型。聚合时完全隐藏；放大打开时整颗爱心先如模型切换般涡旋炸开（与切换模型同源的宇宙涡旋力），随后心体粒子径向飞散、中心清空，七个字按左到右、先上后下的顺序逐个浮现，最终定格为高对比度的金黄色立体字。铭文与流苏豁免涡旋，保证字样始终清晰；心体散开后彻底淡出，字区无雾霭遮挡。爱心外围另有约 9% 粒子构成 38 条水纹流苏：每条沿链承载一列正弦波纹，波峰随时间向下传播并伴有粼粼水光，丝带柔顺弯曲而非僵直锥形，上部流苏收短以避开铭文。',
    formula: 'crest = y·5.5 + t·2.4 + strandPh;  rippleₓ = sin(crest)·amp(hang)',
    specs: [
      { label: '内层占比', value: '约 14% 粒子' },
      { label: '隐藏铭文', value: '「马若彬」+「我喜欢你」· 华文行楷 · 约 10% 粒子' },
      { label: '显现方式', value: '逐字渐进 · 左→右、上→下 · 每字间隔 0.095 展开度' },
      { label: '散开方式', value: '涡旋炸开 → 径向飞散 → 彻底淡出（字区零遮挡）' },
      { label: '动态流苏', value: '38 条正弦波纹丝带 · 波峰向下行进 · 约 9% 粒子' },
      { label: '渲染特性', value: '真实深度遮挡 + 加性辉光 + 水光明暗调制' },
    ],
    courses: ['计算机图形学', '机械设计', '材料力学'],
  },
];

/** Implicit heart field. Negative inside, positive outside. +y is up. */
function heartField(x: number, y: number, z: number): number {
  const q = x * x + 2.25 * z * z + y * y - 1;
  return q * q * q - x * x * y * y * y - 0.1125 * z * z * y * y * y;
}

const CENTRE_Y = 0.06;
const MAX_R = 2.4;

/** Radius of the surface along direction (dx,dy,dz) from the interior centre. */
function surfaceRadius(dx: number, dy: number, dz: number): number {
  let lo = 0;
  let hi = MAX_R;
  // bisection: F(lo) < 0 (inside), F(hi) > 0 (outside)
  for (let i = 0; i < 22; i++) {
    const r = (lo + hi) * 0.5;
    const f = heartField(dx * r, CENTRE_Y + dy * r, dz * r);
    if (f < 0) lo = r;
    else hi = r;
  }
  return (lo + hi) * 0.5;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Vertical gradient: deep red at cusp → hot pink → light pink at lobes. */
function heartColor(y: number, glint: boolean): RGB {
  const t = clamp01((y + 1.15) / 2.35);
  const base: RGB =
    t > 0.58
      ? mixRGB(COL_HOT_PINK, COL_LIGHT_PINK, (t - 0.58) / 0.42)
      : mixRGB(COL_DEEP_RED, COL_HOT_PINK, t / 0.58);
  return glint ? mixRGB(base, COL_GLINT, 0.55) : base;
}

/**
 * Extrude a 2D glyph-point cloud into a soft 3D solid: a bright front face,
 * darker side walls and a dim back face. Depth + shading + the heartbeat sway
 * together give the inscription genuine volume rather than a flat decal.
 */
function pushExtrudedGlyphs(
  w: ParticleWriter,
  pts: Float32Array,
  count: number,
  cx: number,
  cy: number,
  scale: number,
  colTop: RGB,
  colBot: RGB,
  yTintLo: number,
  yTintHi: number,
  slotBase: number,
  charCount: number,
  nxMin: number,
  nxMax: number
): void {
  const n = pts.length >> 1;
  const halfDepth = 0.15;
  for (let i = 0; i < count; i++) {
    const j = (i % n) << 1;
    const nx = pts[j];
    const ny = pts[j + 1];
    const x = cx + nx * scale;
    const y = cy + ny * scale;
    const faceTint = clamp01((ny - yTintLo) / (yTintHi - yTintLo));
    const roll = w.rng.next();

    let z: number;
    let col: RGB;
    let size: number;
    if (roll < 0.66) {
      // Front face: bright, dense, slightly forward — carries the readable glyph.
      z = halfDepth + w.rng.range(-0.012, 0.012);
      col = mixRGB(colBot, colTop, faceTint);
      size = 1.42 + w.rng.next() * 0.40;
    } else if (roll < 0.92) {
      // Side wall: spans the full depth, muted amber shadow -> reads as thickness.
      z = w.rng.range(-halfDepth, halfDepth);
      col = mixRGB(colBot, COL_INK_SIDE, 0.62);
      size = 1.06 + w.rng.next() * 0.28;
    } else {
      // Back face: dim, recessed, completes the solid.
      z = -halfDepth + w.rng.range(-0.012, 0.012);
      col = mixRGB(colBot, COL_INK_BACK, 0.68);
      size = 0.92 + w.rng.next() * 0.22;
    }

    // Small in-plane jitter softens the sampled grid without blurring strokes.
    const jitter = roll < 0.66 ? 0.004 : 0.006;
    // Assign one dedicated matrix slot per glyph so the shader can reveal them
    // sequentially. nx is the pre-scale glyph coordinate in [nxMin, nxMax].
    const charIdx = Math.min(charCount - 1, Math.max(0, Math.floor(((nx - nxMin) / (nxMax - nxMin)) * charCount)));
    w.push(
      x + w.rng.range(-jitter, jitter),
      y + w.rng.range(-jitter, jitter),
      z,
      0, 0, 0.16,
      col,
      slotBase + charIdx,
      size
    );
  }
}

/**
 * Water-ripple tassels: strands hung around the heart silhouette, shaped as
 * travelling sine-wave ribbons rather than straight conical fringes. Each
 * particle carries a phase encoded in its sizeSeed so the update shader can
 * advance a crest smoothly down the strand (a real water wave, not a rigid
 * sway). Slot TASSEL_SLOT keeps them independent of the scattering shell.
 */
function pushTassels(w: ParticleWriter, count: number): void {
  const STRANDS = 38;
  const per = Math.max(8, Math.floor(count / STRANDS));
  for (let s = 0; s < STRANDS; s++) {
    const theta = (s / STRANDS) * Math.PI * 2 + 0.18;
    const dx = Math.cos(theta);
    const dy = Math.sin(theta);
    // Anchor further outside the silhouette; upper strands shortened so the
    // fringe never drapes across the two inscription lines in the centre.
    const r = surfaceRadius(dx, dy, 0) * (dy > 0.15 ? 1.16 : 1.06);
    const ax = dx * r;
    const ay = CENTRE_Y + dy * r;
    const hangX = dx * 0.34;
    // Upper strands stay short; lower/side strands form the long flowing veil.
    const len = (dy > 0.15 ? 0.34 : 0.60) + w.rng.next() * (dy > 0.15 ? 0.22 : 0.44);
    const phase = theta * 2.0 + w.rng.range(-0.3, 0.3);
    for (let i = 0; i < per; i++) {
      const t = (i + w.rng.next() * 0.6) / per;
      // In-plane ripple + depth ripple: a sine ribbon with a travelling crest.
      const wave = Math.sin(phase + t * 5.6);
      const x = ax + hangX * t * len + wave * 0.085 * t;
      const y = ay - t * len;
      const z = Math.cos(phase * 1.3 + t * 6.2) * 0.075 * t + w.rng.range(-0.018, 0.018);
      // Water sheen: pale highlight on wave crests, rose-gold in the troughs.
      const sheen = 0.5 + 0.5 * wave;
      const col = mixRGB(
        mixRGB(COL_TASSEL_TOP, COL_TASSEL_BOT, t),
        COL_TASSEL_GLINT,
        0.28 * sheen
      );
      // Taper to a soft point at the free end (no hard conical tip).
      const size = (0.52 + (1 - t) * 0.40) * (0.45 + 0.55 * Math.sin(Math.PI * (0.08 + 0.92 * (1 - t))));
      w.push(x, y, z, 0, 0, 0, col, TASSEL_SLOT, size, 0.035);
    }
  }
}

function buildParticles(count: number): ParticleGeometryData {
  const w = new ParticleWriter(count, 20261402);

  // Hidden inscription "马若彬 / 我喜欢你" sealed inside the heart.
  // Dedicated matrix slot 20: the render shader keeps it invisible while assembled,
  // then reveals it as the heart's particles scatter. A tiny forward offset keeps
  // the two lines just ahead of the dispersing shell, centred with no obstruction.
  // Extruded (3D) calligraphy: bright front + shaded sides + dim back.
  const nameCount = Math.floor(count * 0.058);
  const loveCount = Math.floor(count * 0.044);
  const tasselCount = Math.floor(count * 0.09);
  // 「马若彬」= 3 glyphs → slots 20..22; 「我喜欢你」= 4 glyphs → slots 23..26.
  pushExtrudedGlyphs(
    w, HEART_NAME_POINTS, nameCount, 0, 0.30, 0.52,
    COL_NAME_TOP, COL_NAME_BOT, -0.7, 0.7,
    20, 3, -1.182, 1.218
  );
  pushExtrudedGlyphs(
    w, HEART_LOVE_POINTS, loveCount, 0, -0.36, 0.50,
    COL_LOVE_TOP, COL_LOVE_BOT, -0.6, 0.6,
    23, 4, -0.731, 0.720
  );
  pushTassels(w, tasselCount);

  for (let i = nameCount + loveCount + tasselCount; i < count; i++) {
    // Uniform direction on the unit sphere
    const cz = w.rng.range(-1, 1);
    const phi = w.rng.next() * Math.PI * 2;
    const sr = Math.sqrt(Math.max(0, 1 - cz * cz));
    const dx = sr * Math.cos(phi);
    const dz = sr * Math.sin(phi);
    const dy = cz;

    const rSurf = surfaceRadius(dx, dy, dz);
    const isInner = w.rng.next() < 0.14;
    const r = isInner ? rSurf * w.rng.range(0.45, 0.95) : rSurf * w.rng.range(0.972, 1.006);

    const x = dx * r;
    const y = CENTRE_Y + dy * r;
    const z = dz * r;

    // Region → matrix slot (kept for callout cards & part inspection)
    let slot: number;
    if (y < -0.55) slot = 2;
    else if (x < -0.16) slot = 0;
    else if (x > 0.16) slot = 1;
    else slot = 3;

    // Radial scatter: every shell particle flies outward from its own position,
    // so opening dissolves the heart into a drifting cloud instead of rigid chunks.
    // The centre clears completely, leaving the two inscription lines unobstructed.
    const scatter = (isInner ? 0.85 : 1.0) * w.rng.range(2.05, 3.35);
    const ex = dx * scatter;
    const ey = dy * scatter;
    const ez = dz * scatter;

    const glint = !isInner && w.rng.next() < 0.035;
    let col = heartColor(y, glint);
    if (isInner) col = mixRGB(col, COL_DEEP_RED, 0.35);
    if (glint) col = brightenRGB(col, 1.08);

    const sizeMult = glint ? 1.32 : isInner ? 0.78 : 0.92;
    w.push(x, y, z, ex, ey, ez, col, slot, sizeMult);
  }

  return { data: w.finalizeAndShuffle(), particleCount: count };
}

const mRot = new Float32Array(16);
const mInkYaw = new Float32Array(16);
const mInkTilt = new Float32Array(16);
const mInk = new Float32Array(16);
const mTassel = new Float32Array(16);

function updateKinematics(timeSec: number, _explode: number, out: Float32Array): void {
  // Double-beat pulse ("lub-dub") waveform
  const phase = (timeSec * 1.15) % 1;
  const lub = Math.exp(-Math.pow((phase - 0.10) / 0.07, 2));
  const dub = 0.55 * Math.exp(-Math.pow((phase - 0.28) / 0.08, 2));
  const scale = 1 + 0.05 * (lub + dub);

  // Gentle sway so the depth of the 3D heart is visible
  const sway = Math.sin(timeSec * 0.32) * 0.22;
  setRotationY(mRot, sway);
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) {
      mRot[c * 4 + r] *= scale;
    }
  }

  // All four parts beat together; per-particle explode offsets handle separation.
  for (let p = 0; p < 4; p++) {
    out.set(mRot, p * 16);
  }
  for (let p = 4; p < 32; p++) {
    setIdentity(out, p * 16);
  }
  // Dedicated inscription slot: a wider yaw + gentle tilt reveals the extruded
  // side walls as it turns, while still sharing the heartbeat pulse.
  // A constant bias keeps one side wall visible at all times; the sine adds turn.
  const inkYaw = -0.30 + Math.sin(timeSec * 0.27) * 0.30;
  const inkTilt = 0.12 + Math.sin(timeSec * 0.21 + 1.1) * 0.13;
  setRotationY(mInkYaw, inkYaw);
  setRotationX(mInkTilt, inkTilt);
  multiplyMat4(mInk, mInkYaw, mInkTilt);
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) {
      mInk[c * 4 + r] *= scale;
    }
  }
  // Every glyph slot shares the inscription transform; the shader gates each
  // slot at a different explode threshold to reveal the words one character
  // at a time.
  for (let s = 0; s < INK_GLYPH_COUNT; s++) {
    out.set(mInk, (INK_SLOT_BASE + s) * 16);
  }
  // Tassels rotate gently with the heart; their per-particle sway is applied in
  // the update shader using each particle's own seed.
  setRotationY(mTassel, sway * 0.6);
  out.set(mTassel, TASSEL_SLOT * 16);
}

export const heart3dModel: MechanicalModelDef = {
  id: 'heart-3d',
  name: '立体爱心 · 渐变粉红',
  category: '艺术可视化 · 立体爱心',
  pipeline: '隐式心形曲面 → 径向表面采样 → 粉红→红渐变着色 → 封存行书铭文 → 金黄粒子挤出立体字 → 打开时涡旋散开 → 逐字渐进显现 → 环绕流苏摆动 → 双峰心跳脉动',
  defaultYaw: -0.28,
  defaultPitch: 0.08,
  defaultZoom: 5.7,
  accentDot: '#ff6fa5',
  parts: PARTS,
  buildParticles,
  updateKinematics,
};
