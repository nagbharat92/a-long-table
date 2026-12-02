import './lighting-panel.css';
import { el } from '../pilot/ui';
import type { LandCamera, LandTriangle } from '../world-family/core/landform-study';
import type { SunSettings } from '../world-family/render/island-sun';

const controls = {
  'Sun direction': ['Where the sun is', '', '', 'Move the sun around the island without changing its height.'],
  'Sun elevation': ['Sun height', 'Low sun', 'High sun', 'Lower sun makes longer shadows.'],
  'Sun intensity': ['Direct sunlight', 'Dimmer', 'Brighter', 'Watch the brightness of sunlit grass and sand.'],
  'Sky fill': ['Light from the sky', 'Less', 'More', 'More sky light makes rock details easier to see in shade.'],
  'Sun warmth': ['Sunlight color', 'Neutral', 'Golden', 'Watch the color of the sunlit sand and grass.'],
  'Sky coolness': ['Sky light color', 'Neutral', 'Cooler', 'Watch the rock in shade, not the sky or water.'],
  'Shadow strength': ['Cast shadow depth', 'Faint', 'Deep', 'Changes how dark cast shadows are, not how far they reach.'],
  'Shadow softness': ['Cast shadow edges', 'Crisp', 'Soft', 'Watch the shadow edge farther from the cliff.'],
  'AO strength': ['Recess shading', 'Off', 'Stronger', 'Watch rock notches and tight folds, not open slopes.'],
  'AO multiplier': ['Recess shading boost', '1×', '5×', 'Deepens shading in the same recesses.'],
  'Bounce strength': ['Light reflected off the ground', 'Off', 'More', 'Watch shaded rock next to sunlit sand.'],
} as const;

export function explainLightingSlider(label: string, root: HTMLLabelElement) {
  if (!Object.hasOwn(controls, label)) throw new Error(`Missing Lighting panel copy for ${label}.`);
  const [name, low, high, description] = controls[label as keyof typeof controls];
  const input = root.querySelector('input')!;
  root.querySelector('b')!.textContent = name;
  root.classList.add('lighting-slider');
  input.setAttribute('aria-label', name);
  if (low && high) {
    const ends = el('span', 'lighting-scale');
    ends.setAttribute('aria-hidden', 'true');
    ends.append(el('span', '', low), el('span', '', high));
    root.append(ends);
  }
  const hint = el('span', 'lighting-hint', description);
  hint.id = `lighting-${label.toLowerCase().replaceAll(' ', '-')}-hint`;
  input.setAttribute('aria-describedby', hint.id);
  root.append(hint);
  return (reason?: string) => {
    const text = reason ?? description;
    if (hint.textContent !== text) hint.textContent = text;
  };
}

const size = 128, center = size / 2, orbit = 50;
const sides = ['Sun on the right', 'Sun at front right', 'Sun in front', 'Sun at front left',
  'Sun on the left', 'Sun at back left', 'Sun behind the island', 'Sun at back right'];

export function createSunGuide() {
  const root = el('div', 'lighting-sun-guide');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Sun position');
  const diagram = el('div', 'lighting-sun-diagram');
  diagram.setAttribute('aria-hidden', 'true');
  const land = el('canvas');
  land.width = land.height = size * 2;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  const graphic = <K extends keyof SVGElementTagNameMap>(tag: K, attributes: Record<string, string | number>) => {
    const node = document.createElementNS(svg.namespaceURI, tag) as SVGElementTagNameMap[K];
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
    return node;
  };
  const ring = graphic('circle', { cx: center, cy: center, r: orbit, class: 'lighting-sun-orbit' });
  const sunMarker = (className: string) => {
    const group = graphic('g', { class: `lighting-sun-marker ${className}` });
    group.append(graphic('circle', { r: 4.3 }), graphic('path', {
      d: 'M0 -9v2 M0 7v2 M-9 0h2 M7 0h2 M-6.4 -6.4l1.4 1.4 M5 5l1.4 1.4 M-6.4 6.4l1.4 -1.4 M5 -5l1.4 -1.4',
    }));
    return group;
  };
  const marker = sunMarker('lighting-sun-direction-marker');
  svg.append(ring, marker);
  diagram.append(land, svg);
  const camera = el('span', 'lighting-camera-side', 'Camera side');
  const reading = el('span', 'lighting-sun-reading');
  const map = el('div', 'lighting-sun-view');
  map.append(reading, diagram, camera);

  const heightView = el('div', 'lighting-sun-view');
  const elevation = el('span', 'lighting-sun-reading');
  const profile = graphic('svg', { viewBox: '0 0 128 128', 'aria-hidden': 'true', class: 'lighting-sun-profile' });
  const originX = 25, horizonY = 103, profileRadius = 70;
  const beam = graphic('line', { x1: originX, y1: horizonY, class: 'lighting-sun-beam' });
  const heightMarker = sunMarker('lighting-sun-height-marker');
  profile.append(
    graphic('path', {
      d: `M${originX} ${horizonY - profileRadius} A${profileRadius} ${profileRadius} 0 0 1 ${originX + profileRadius} ${horizonY}`,
      class: 'lighting-sun-orbit',
    }),
    graphic('line', { x1: 12, x2: 116, y1: horizonY, y2: horizonY, class: 'lighting-sun-horizon' }),
    beam, heightMarker,
  );
  heightView.append(elevation, profile, el('span', 'lighting-camera-side', 'Horizon'));
  root.append(map, heightView);
  let mesh: readonly LandTriangle[] | undefined;
  let lastAngle: number | undefined, lastHeading: number | undefined;
  let lastHeight: number | undefined, lastWarmth: number | undefined, lastStrength: number | undefined;
  function draw(triangles: readonly LandTriangle[], origin: LandCamera['center'], yaw: number, oblique: boolean,
    sun: Pick<SunSettings, 'azimuth' | 'elevation' | 'intensity' | 'warmth'>, enabled: boolean) {
    // In oblique view screen-right is +X −Y and the near side is +X +Y, after orbit rotation.
    const heading = yaw + (oblique ? Math.PI / 4 : 0);
    if (triangles !== mesh) {
      mesh = triangles;
      const context = land.getContext('2d');
      if (!context) throw new Error('The sun position guide could not draw the island.');
      let radius = 1;
      for (const { vertices } of triangles) for (const { x, y } of vertices) {
        radius = Math.max(radius, Math.hypot(x - origin.x, y - origin.y));
      }
      const scale = 36 / radius;
      const shape = new Path2D();
      for (const { vertices: [a, b, c] } of triangles) {
        const [p, q] = (b.x - a.x) * (c.y - a.y) >= (b.y - a.y) * (c.x - a.x) ? [b, c] : [c, b];
        shape.moveTo(center + (a.x - origin.x) * scale, center + (a.y - origin.y) * scale);
        shape.lineTo(center + (p.x - origin.x) * scale, center + (p.y - origin.y) * scale);
        shape.lineTo(center + (q.x - origin.x) * scale, center + (q.y - origin.y) * scale);
        shape.closePath();
      }
      context.setTransform(2, 0, 0, 2, 0, 0);
      context.clearRect(0, 0, size, size);
      context.fillStyle = getComputedStyle(land).color;
      context.fill(shape);
    }
    const strength = enabled ? sun.intensity : 0;
    if (strength !== lastStrength || sun.warmth !== lastWarmth) {
      root.classList.toggle('is-sun-off', strength === 0);
      root.style.setProperty('--lighting-sun-warmth', `${sun.warmth * 100}%`);
      root.style.setProperty('--lighting-sun-strength', String(strength === 0 ? 0.38 : 0.56 + 0.22 * strength));
      lastStrength = strength;
      lastWarmth = sun.warmth;
    }
    if (sun.elevation !== lastHeight) {
      const angle = sun.elevation * Math.PI / 180;
      const x = originX + profileRadius * Math.cos(angle), y = horizonY - profileRadius * Math.sin(angle);
      heightMarker.setAttribute('transform', `translate(${x} ${y})`);
      beam.setAttribute('x2', String(x));
      beam.setAttribute('y2', String(y));
      elevation.textContent = `Sun height · ${sun.elevation}°`;
      lastHeight = sun.elevation;
    }
    const angle = sun.azimuth * Math.PI / 180 + heading;
    if (lastAngle !== sun.azimuth || lastHeading !== heading) {
      if (lastHeading !== heading) land.style.transform = `rotate(${heading}rad)`;
      marker.setAttribute('transform', `translate(${center + orbit * Math.cos(angle)} ${center + orbit * Math.sin(angle)})`);
      lastAngle = sun.azimuth;
      lastHeading = heading;
    }
    const text = sides[((Math.round(angle / (Math.PI / 4)) % sides.length) + sides.length) % sides.length];
    const label = !enabled ? 'Sun lighting off' : strength === 0 ? 'Direct sunlight off' : text;
    if (reading.textContent !== label) reading.textContent = label;
    const cameraLabel = oblique ? 'Camera side' : 'Bottom of view';
    if (camera.textContent !== cameraLabel) camera.textContent = cameraLabel;
    return `${sun.azimuth} degrees. ${text} in this view.`;
  }
  return { root, draw };
}
