import youngFarmer from './assets/young-farmer.json';

export type Point = { x: number; y: number };
export type Bounds = { x: number; y: number; width: number; height: number };
export type Contact = Point & { active?: boolean };

/** Source-image pixels, x right and y down; foot labels are image-left/image-right before mirroring. */
export type Registration = {
  root: Point;
  leftFoot: Contact;
  rightFoot: Contact;
  head: Bounds;
};

export type PoseAsset = {
  id: string;
  name: string;
  source: string;
  width: number;
  height: number;
  registration: Registration;
  scaleCorrection: number;
  offset: Point;
  candidate?: boolean;
};
export type PoseDraft = Pick<PoseAsset, 'registration' | 'scaleCorrection' | 'offset'>;
export type CharacterAsset = {
  id: string;
  name: string;
  masterPose: string;
  pixelsPerUnit: number;
  worldScale: number;
  mirrored: boolean;
  poses: PoseAsset[];
};

export type CharacterDefinition = {
  id: string;
  name: string;
  pose: {
    id: string;
    /** Durable source filename, not a transient URL. */
    source: string;
    width: number;
    height: number;
    registration: Registration;
    /** Authored pixels per world unit at scale 1, independent of the canvas and alpha bounds. */
    pixelsPerUnit: number;
    scaleCorrection?: number;
  };
  worldScale: number;
  /** World units, x right and y up, applied after scaling and mirroring. */
  offset: Point;
  /** Flip horizontally about the registration root without moving the root. */
  mirrored: boolean;
};

const pngUrls = import.meta.glob<string>('./assets/*.png', { eager: true, import: 'default', query: '?url' });
export const characterAsset = youngFarmer as CharacterAsset;
export function poseUrl(pose: PoseAsset) {
  const url = pngUrls[`./assets/${pose.source}`];
  if (!url) throw new Error(`Missing artwork for ${pose.name}: ${pose.source}`);
  return url;
}

export function assemblePose(character: Pick<CharacterDefinition, 'id' | 'name' | 'worldScale' | 'mirrored'>,
    pixelsPerUnit: number, pose: PoseAsset, draft?: PoseDraft): CharacterDefinition {
  const current = draft ? { ...pose, ...draft } : pose;
  const { id, source, width, height, registration, scaleCorrection, offset } = current;
  return { id: character.id, name: character.name, worldScale: character.worldScale, mirrored: character.mirrored,
    offset, pose: { id, source, width, height, registration, pixelsPerUnit, scaleCorrection } };
}

export const masterAsset = characterAsset.poses.find(({ id }) => id === characterAsset.masterPose);
if (!masterAsset) throw new Error('The character manifest is missing its canonical master pose.');
export const defaultCharacter = assemblePose(characterAsset, characterAsset.pixelsPerUnit, masterAsset);
export const defaultArtworkUrl = poseUrl(masterAsset);
export const poseUnitScale = ({ pose, worldScale }: CharacterDefinition) =>
  worldScale * (pose.scaleCorrection ?? 1) / pose.pixelsPerUnit;

export function restoreMasterDraft(definition: CharacterDefinition, previousProject: CharacterDefinition): CharacterDefinition {
  const project = defaultCharacter;
  const useDraft = <T>(draft: T, previous: T, current: T) =>
    JSON.stringify(draft) === JSON.stringify(previous) ? current : draft;
  return {
    ...project,
    worldScale: useDraft(definition.worldScale, previousProject.worldScale, project.worldScale),
    mirrored: useDraft(definition.mirrored, previousProject.mirrored, project.mirrored),
    offset: useDraft(definition.offset, previousProject.offset, project.offset),
    pose: {
      ...project.pose,
      registration: useDraft(definition.pose.registration, previousProject.pose.registration, project.pose.registration),
      pixelsPerUnit: useDraft(definition.pose.pixelsPerUnit, previousProject.pose.pixelsPerUnit, project.pose.pixelsPerUnit),
      scaleCorrection: useDraft(definition.pose.scaleCorrection, previousProject.pose.scaleCorrection, project.pose.scaleCorrection),
    },
  };
}

export function poseDraft({ pose, offset }: CharacterDefinition): PoseDraft {
  return { registration: pose.registration, scaleCorrection: pose.scaleCorrection ?? 1, offset };
}

export function exportCharacter(character: CharacterDefinition, drafts: Record<string, PoseDraft>): CharacterAsset {
  return { ...characterAsset, pixelsPerUnit: character.pose.pixelsPerUnit, worldScale: character.worldScale,
    mirrored: character.mirrored, poses: characterAsset.poses.map(pose => ({
      ...pose, ...(pose.id === characterAsset.masterPose ? poseDraft(character) : drafts[pose.id]),
    })) };
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

function clamp(value: number, max: number): number {
  return Math.min(max, Math.max(0, value));
}

/** Clamp points and clip the head rectangle to the image edges, without changing valid fractional pixels. */
export function clampRegistration(registration: Registration, width: number, height: number): Registration {
  width = Math.max(0, finiteOrZero(width));
  height = Math.max(0, finiteOrZero(height));
  const point = ({ x, y }: Point): Point => ({ x: clamp(finiteOrZero(x), width), y: clamp(finiteOrZero(y), height) });
  const contact = ({ active, ...p }: Contact): Contact => ({ ...point(p), ...(active !== undefined && { active }) });
  const { root, leftFoot, rightFoot, head } = registration;
  const { x, y } = point(head);
  const right = clamp(finiteOrZero(head.x) + Math.max(0, finiteOrZero(head.width)), width);
  const bottom = clamp(finiteOrZero(head.y) + Math.max(0, finiteOrZero(head.height)), height);
  return {
    root: point(root),
    leftFoot: contact(leftFoot),
    rightFoot: contact(rightFoot),
    head: { x, y, width: right - x, height: bottom - y },
  };
}

function aroundContacts(leftFoot: Point, rightFoot: Point, head: Bounds): Registration {
  return {
    root: { x: (leftFoot.x + rightFoot.x) / 2, y: (leftFoot.y + rightFoot.y) / 2 },
    leftFoot, rightFoot, head,
  };
}

const SOLID_ALPHA = 96;

/**
 * First-pass guides for one upright, isolated sprite on transparency: the upper 23% of
 * its silhouette approximates the head, and the bottom 14% supplies candidate soles.
 * This cannot recognize anatomy, shadows, props, opaque backgrounds, or sprite sheets.
 * If nothing passes the alpha cutoff, use generic in-frame guides.
 */
export function suggestRegistration({ data, width, height }: ImageData): Registration {
  let left = width, right = 0, top = height, bottom = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0, a = 4 * y * width + 3; x < width; x++, a += 4) {
      if (data[a] < SOLID_ALPHA) continue;
      left = Math.min(left, x);
      right = Math.max(right, x + 1);
      top = Math.min(top, y);
      bottom = y + 1;
    }
  }
  if (bottom === 0) {
    return aroundContacts(
      { x: width * 0.375, y: height },
      { x: width * 0.625, y: height },
      { x: width * 0.25, y: 0, width: width * 0.5, height: height * 0.23 },
    );
  }

  const silhouetteHeight = bottom - top;
  const headBottom = top + Math.ceil(silhouetteHeight * 0.23);
  let headLeft = right, headRight = left;
  for (let y = top; y < headBottom; y++) {
    for (let x = left, a = 4 * (y * width + left) + 3; x < right; x++, a += 4) {
      if (data[a] < SOLID_ALPHA) continue;
      headLeft = Math.min(headLeft, x);
      headRight = Math.max(headRight, x + 1);
    }
  }

  const baseTop = bottom - Math.ceil(silhouetteHeight * 0.14);
  const soleRows = new Int32Array(right - left);
  let baseLeft = soleRows.length, baseRight = 0;
  for (let y = baseTop; y < bottom; y++) {
    for (let column = 0, a = 4 * (y * width + left) + 3; column < soleRows.length; column++, a += 4) {
      if (data[a] < SOLID_ALPHA) continue;
      soleRows[column] = y + 1;
      baseLeft = Math.min(baseLeft, column);
      baseRight = Math.max(baseRight, column + 1);
    }
  }

  // Prefer a gap between the soles over an even split, but ignore gaps at the sides.
  const baseWidth = baseRight - baseLeft;
  let split = baseLeft + Math.ceil(baseWidth / 2);
  let widestGap = 0;
  for (let i = baseLeft + 1; i < baseRight; ) {
    if (soleRows[i] !== 0) { i++; continue; }
    const start = i;
    while (i < baseRight && soleRows[i] === 0) i++;
    const middle = (start + i) / 2;
    if (i - start > widestGap && Math.abs(middle - (baseLeft + baseWidth / 2)) <= baseWidth / 4) {
      widestGap = i - start;
      split = Math.floor(middle);
    }
  }

  const tolerance = Math.floor(silhouetteHeight * 0.008);
  function contact(start: number, end: number): Point {
    let y = 0, sum = 0, count = 0;
    for (let i = start; i < end; i++) y = Math.max(y, soleRows[i]);
    for (let i = start; i < end; i++) {
      if (soleRows[i] === 0 || soleRows[i] < y - tolerance) continue;
      sum += i + 0.5;
      count++;
    }
    return { x: left + sum / count, y };
  }

  const leftFoot = contact(baseLeft, split);
  const rightFoot = split < baseRight ? contact(split, baseRight) : { ...leftFoot };
  return aroundContacts(leftFoot, rightFoot, {
    x: headLeft, y: top, width: headRight - headLeft, height: headBottom - top,
  });
}
