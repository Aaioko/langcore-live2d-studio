#!/usr/bin/env node
/**
 * Build script for the blonde-tpose schema 2 Live2D character pack.
 * Reads full-canvas 1152x1536 native RGBA sheets + high-res 1024x1024 facial crops
 * and derives analytic head/jaw/mouth/physics parameters via rigkit/anatomy.mjs.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PNG } from 'pngjs';
import {
  assertSourcesExist,
  createAtomicPackWriter,
  extractLayerAlpha,
  loadRequiredPng,
} from '../rigkit/index.mjs';
import { deriveAnatomyRigPatch } from '../rigkit/anatomy.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const PACK_ID = 'blonde-tpose';
const SRC_DIR =
  process.env.BLONDE_TPOSE_SRC_DIR ||
  '/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/8dd49739-c528-4dd0-968b-dcb03aec836e/scratch/assembled_parts';
const HI_DIR = path.join(SRC_DIR, 'hi_res');
const TARGET_DIR = path.join(REPO_ROOT, 'public', 'characters', PACK_ID);

const W = 1152;
const H = 1536;
const EC_BOUNDS = { x: 516, y: 326, w: 120, h: 120 };

const EYE_R = [544.6, 375.0];
const EYE_L = [586.0, 375.0];
const MOUTH_C = [565.3, 412.2];
const HEAD_PIVOT = [565.5, 428.0];
const NECK_PIVOT = [565.5, 448.0];

const FULL_PARTS = [
  { id: 'back_hair', name: 'Back Hair', nameZh: '后发', group: 'hair', meshCols: 16, meshRows: 14, pivot: [565.5, 345] },
  { id: 'body_inner', name: 'Body', nameZh: '身体', group: 'body', meshCols: 16, meshRows: 36, pivot: [565.5, 780] },
  { id: 'neck_shadow', name: 'Neck Shadow', nameZh: '颈部阴影', group: 'body', meshCols: 6, meshRows: 4, pivot: NECK_PIVOT, clipBy: 'body_inner' },
  { id: 'arm_R', name: 'Right Arm', nameZh: '右臂', group: 'body', meshCols: 10, meshRows: 10, pivot: [494, 486], side: 'R' },
  { id: 'arm_L', name: 'Left Arm', nameZh: '左臂', group: 'body', meshCols: 10, meshRows: 10, pivot: [640, 486], side: 'L' },
  { id: 'ear_R', name: 'Right Ear', nameZh: '右耳', group: 'head', meshCols: 4, meshRows: 4, pivot: [528, 390], side: 'R' },
  { id: 'ear_L', name: 'Left Ear', nameZh: '左耳', group: 'head', meshCols: 4, meshRows: 4, pivot: [603, 390], side: 'L' },
  { id: 'face_base', name: 'Face Base', nameZh: '脸底', group: 'head', meshCols: 18, meshRows: 18, pivot: HEAD_PIVOT },
];

const HI_FACE_PARTS = [
  { id: 'nose', name: 'Nose', nameZh: '鼻子', group: 'face', meshCols: 2, meshRows: 2, pivot: [566.0, 393.5] },
  { id: 'eye_R_sclera', name: 'Right Sclera', nameZh: '右眼白', group: 'face', meshCols: 8, meshRows: 4, pivot: EYE_R },
  { id: 'eye_L_sclera', name: 'Left Sclera', nameZh: '左眼白', group: 'face', meshCols: 8, meshRows: 4, pivot: EYE_L },
  { id: 'eye_R_iris', name: 'Right Iris', nameZh: '右虹膜', group: 'face', meshCols: 6, meshRows: 6, pivot: EYE_R, clipBy: 'eye_R_sclera' },
  { id: 'eye_L_iris', name: 'Left Iris', nameZh: '左虹膜', group: 'face', meshCols: 6, meshRows: 6, pivot: EYE_L, clipBy: 'eye_L_sclera' },
  { id: 'eye_R_highlight_main', name: 'Right Highlight', nameZh: '右高光', group: 'face', meshCols: 4, meshRows: 4, pivot: EYE_R, clipBy: 'eye_R_sclera' },
  { id: 'eye_L_highlight_main', name: 'Left Highlight', nameZh: '左高光', group: 'face', meshCols: 4, meshRows: 4, pivot: EYE_L, clipBy: 'eye_L_sclera' },
  { id: 'eye_R_lashes_lower', name: 'Right Lower Lash', nameZh: '右下睫毛', group: 'face', meshCols: 6, meshRows: 2, pivot: EYE_R },
  { id: 'eye_L_lashes_lower', name: 'Left Lower Lash', nameZh: '左下睫毛', group: 'face', meshCols: 6, meshRows: 2, pivot: EYE_L },
  { id: 'eye_R_lashes_upper', name: 'Right Upper Lash', nameZh: '右上睫毛', group: 'face', meshCols: 8, meshRows: 4, pivot: EYE_R },
  { id: 'eye_L_lashes_upper', name: 'Left Upper Lash', nameZh: '左上睫毛', group: 'face', meshCols: 8, meshRows: 4, pivot: EYE_L },
  { id: 'eye_R_crease', name: 'Right Crease', nameZh: '右双眼皮', group: 'face', meshCols: 6, meshRows: 2, pivot: EYE_R },
  { id: 'eye_L_crease', name: 'Left Crease', nameZh: '左双眼皮', group: 'face', meshCols: 6, meshRows: 2, pivot: EYE_L },
  { id: 'eye_R_closed', name: 'Right Closed Eye', nameZh: '右闭眼', group: 'face', meshCols: 8, meshRows: 4, pivot: EYE_R },
  { id: 'eye_L_closed', name: 'Left Closed Eye', nameZh: '左闭眼', group: 'face', meshCols: 8, meshRows: 4, pivot: EYE_L },
  { id: 'mouth_cavity', name: 'Mouth Cavity', nameZh: '口腔内壁', group: 'face', meshCols: 8, meshRows: 6, pivot: MOUTH_C },
  { id: 'mouth_tongue', name: 'Tongue', nameZh: '舌头', group: 'face', meshCols: 6, meshRows: 4, pivot: MOUTH_C, clipBy: 'mouth_cavity' },
  { id: 'mouth_teeth', name: 'Upper Teeth', nameZh: '上齿', group: 'face', meshCols: 6, meshRows: 2, pivot: MOUTH_C, clipBy: 'mouth_cavity' },
  { id: 'mouth_lip_open', name: 'Open Lips', nameZh: '张嘴唇线', group: 'face', meshCols: 8, meshRows: 6, pivot: MOUTH_C },
  { id: 'mouth_pout', name: 'Pout Mouth', nameZh: '嘟嘴口型', group: 'face', meshCols: 6, meshRows: 6, pivot: MOUTH_C },
  { id: 'mouth_closed', name: 'Closed Mouth', nameZh: '闭嘴微笑', group: 'face', meshCols: 8, meshRows: 4, pivot: MOUTH_C },
  { id: 'brow_R', name: 'Right Brow', nameZh: '右眉', group: 'face', meshCols: 8, meshRows: 2, pivot: [544.6, 362.5] },
  { id: 'brow_L', name: 'Left Brow', nameZh: '左眉', group: 'face', meshCols: 8, meshRows: 2, pivot: [585.5, 362.8] },
];

const FRONT_HAIR_PARTS = [
  { id: 'hair_side_R', name: 'Right Side Hair', nameZh: '右鬓发', group: 'hair', meshCols: 10, meshRows: 14, pivot: [517, 355], side: 'R', hairMode: 'hang' },
  { id: 'hair_side_L', name: 'Left Side Hair', nameZh: '左鬓发', group: 'hair', meshCols: 10, meshRows: 14, pivot: [614, 355], side: 'L', hairMode: 'hang' },
  { id: 'hair_bangs', name: 'Front Bangs', nameZh: '前发刘海', group: 'hair', meshCols: 14, meshRows: 12, pivot: [565.5, 305], hairMode: 'hang' },
];

const ANATOMY = {
  schemaVersion: 1,
  proportions: 'tall',
  headRange: { x: 0.58, y: 0.55, z: 0.6 },
  hairHang: 0.88,
  jaw: { enabled: false },
  mouth: { style: 'standard' },
};

assertSourcesExist(SRC_DIR, [
  'avatar.png',
  ...FULL_PARTS.map((p) => `${p.id}.png`),
  ...FRONT_HAIR_PARTS.map((p) => `${p.id}.png`),
]);
assertSourcesExist(
  HI_DIR,
  HI_FACE_PARTS.map((p) => `${p.id}.png`)
);

const fullSheets = new Map();
for (const spec of [...FULL_PARTS, ...FRONT_HAIR_PARTS]) {
  const src = loadRequiredPng(SRC_DIR, `${spec.id}.png`, W, H);
  fullSheets.set(spec.id, extractLayerAlpha(src, { mode: 'native', label: `${spec.id}.png` }));
}

const hiSheets = new Map();
for (const spec of HI_FACE_PARTS) {
  const src = loadRequiredPng(HI_DIR, `${spec.id}.png`, 1024, 1024);
  hiSheets.set(spec.id, extractLayerAlpha(src, { mode: 'native', label: `hi_res/${spec.id}.png` }));
}

const avatarSrc = loadRequiredPng(SRC_DIR, 'avatar.png', 320, 320);
const avatar = extractLayerAlpha(avatarSrc, { mode: 'native', label: 'avatar.png' });

const face = fullSheets.get('face_base');
const rear = fullSheets.get('back_hair');
for (let i = 3; i < face.data.length; i += 4) {
  if (face.data[i] > 128 && rear.data[i] < 128) {
    const px = (i - 3) / 4;
    throw new Error(`Missing rear hair under face at (${px % W}, ${Math.floor(px / W)})`);
  }
}

const writer = createAtomicPackWriter(TARGET_DIR, PACK_ID, W, H);
try {
  for (const spec of FULL_PARTS) {
    writer.registerPart({
      ...spec,
      png: fullSheets.get(spec.id),
      pivotPx: spec.pivot,
      cleanDust: true,
      includeInSanity: false,
    });
  }
  for (const spec of HI_FACE_PARTS) {
    writer.registerPart({
      ...spec,
      nativePng: hiSheets.get(spec.id),
      bounds: EC_BOUNDS,
      autoCropNative: true,
      pivotPx: spec.pivot,
      cleanDust: true,
      includeInSanity: false,
    });
  }
  for (const spec of FRONT_HAIR_PARTS) {
    writer.registerPart({
      ...spec,
      png: fullSheets.get(spec.id),
      pivotPx: spec.pivot,
      cleanDust: true,
      includeInSanity: false,
    });
  }

  const baseHeader = {
    modelName: 'blonde-tpose-studio',
    version: '1.0.0',
    headPivot: HEAD_PIVOT,
    neckPivot: NECK_PIVOT,
    eyeLCenter: EYE_L,
    eyeRCenter: EYE_R,
    mouthCenter: MOUTH_C,
    bust: {
      left: [608, 560],
      right: [528, 560],
      radius: [42, 42],
      amount: 0.75,
    },
    canvasWidth: W,
    canvasHeight: H,
  };

  // Build temporary rig snapshot with bounds so deriveAnatomyRigPatch measures exact geometry
  const draftRig = {
    schema: 2,
    ...baseHeader,
    parts: [
      ...FULL_PARTS.map((p, i) => ({
        ...p,
        zIndex: i,
        bounds: { x: 0, y: 0, w: W, h: H },
      })),
    ],
  };
  // Use actual face_base alpha bounds for jawMesh width/bottom derivation
  const fBounds = (() => {
    let minX = W, minY = H, maxX = -1, maxY = -1;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (face.data[(y * W + x) * 4 + 3] > 6) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  })();
  draftRig.parts.find((p) => p.id === 'face_base').bounds = fBounds;
  draftRig.parts.find((p) => p.id === 'back_hair').bounds = { x: 445, y: 297, w: 249, h: 420 };

  const anatomyPatch = deriveAnatomyRigPatch(ANATOMY, draftRig);
  writer.writeAvatar(avatar);
  writer.commit({
    ...baseHeader,
    ...anatomyPatch,
  });
} catch (err) {
  writer.abort();
  throw err;
}

const licenseMarkdown = `# Blonde T-Pose Character Pack Assets License / 角色包美术资产协议

All layered PNG artwork, portrait, and character-specific rig data under \`public/characters/${PACK_ID}/**\` (\`rig.json\`, \`avatar.png\`, \`parts/**\`) are **excluded from GNU AGPL-3.0** in accordance with [ASSETS_LICENSE.md](../../../docs/ASSETS_LICENSE.md).

- **Non-commercial promotion / 非商业宣传**：Capsule characters may be used with attribution to the original creator for non-commercial promotion.
- **Commercial use / 商业使用**：Commercial promotion and any other commercial use require prior written permission from the original creator.
`;
fs.writeFileSync(path.join(TARGET_DIR, 'LICENSE.md'), licenseMarkdown, 'utf8');

// Also write anatomy.json into scratch for audit-layers.mjs validation
fs.writeFileSync(path.join(SRC_DIR, 'anatomy.json'), JSON.stringify(ANATOMY, null, 2) + '\n', 'utf8');
console.log(`OK ${PACK_ID}: built 34 parts into public/characters/${PACK_ID}`);
