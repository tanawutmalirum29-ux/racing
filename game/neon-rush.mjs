// Distances and widths are in metres along the road. Positive offsets are driver's right.
export const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const lerp = (a, b, t) => a + (b - a) * t;
export const wrap = angle => Math.atan2(Math.sin(angle), Math.cos(angle));
export const TAU = 2 * Math.PI;
export const ROAD_WIDTH = 20;
const ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

const sectorStarts = [
  [0, 'downtown', 'DOWNTOWN LAUNCH'], [145, 'ramp-up', 'SKYLINE RAMP'],
  [420, 'express', 'SKYLINE EXPRESS'], [993, 'bridge', 'AURORA BRIDGE'],
  [1240, 'ramp-down', 'DESCENT HAIRPIN'], [1725, 'city', 'HARBOR DISTRICT'],
  [2120, 'tunnel', 'METRO TUNNEL'], [2335, 'city-return', 'DOWNTOWN FINAL RUSH']
];
export const SECTORS = sectorStarts.map(([start, id, name], i) => ({
  start, id, name, end: sectorStarts[i + 1]?.[0] ?? Infinity
}));
export function sectorAt(s, length) {
  const station = (s % length + length) % length;
  return SECTORS.find(sector => station < sector.end);
}
export function roadHeight(s, length) {
  if(s<0 || s>=length) s=(s%length+length)%length;
  const up = 27 * ease((s - 130) / 300);
  const down = 18 * ease((s - 1220) / 215) + 9 * ease((s - 1575) / 150);
  return .52 + up - down + .14 * Math.sin(TAU * 4 * s / length);
}

// Three usable racing lanes in the city; generous run-out at the two hairpins.
// The tunnel keeps two full corridors around its separator instead of pinching
// eight cars into a one-car slot. Width remains the single physics/render source.
const widths = [[0,22],[135,22],[210,20],[530,20],[580,19],[755,19],[825,19],
  [975,22],[1220,22],[1360,20],[1580,20],[1670,20],[1800,22],[2010,20],
  [2110,20],[2150,18],[2195,18],[2230,24],[2270,24],[2305,18],[2340,20],[2440,22]];
export function mainWidth(s) {
  const next = widths.findIndex(([at]) => at > s);
  if (next < 1) return 22;
  const [from, a] = widths[next - 1], [to, b] = widths[next];
  return lerp(a, b, ease((s - from) / (to - from)));
}

// Each vertex has a circular fillet radius. The two pairs of quarter turns
// 53 metres apart form the descent and container-yard hairpins.
const corners = [
  // Clear launch boulevard: one readable 430 m acceleration/braking corridor.
  // Technical turns are concentrated after the ramp, not hidden grid wiggles.
  [-170,-255,0],[303,-255,42],[303,-112,36],[250,-68,34],[299,-12,35],[317,75,51],
  [285,125,56],[319,173,40],[319,235,34],[42,235,145],[-25,265,138],
  [-197,265,26],[-197,212,26],[-78,212,32],[-62,151,33],[-151,119,50],
  [-297,150,25],[-308,98,25],[-230,79,31],[-215,26,42],[-298,-34,34],
  [-306,-127,55],[-323,-177,43],[-313,-255,35]
];
export function mainSpine() {
  const raw = [];
  for (let i = 0; i < corners.length; i++) {
    const [x, z, radius] = corners[i], prev = corners.at(i - 1), next = corners[(i + 1) % corners.length];
    const yaw = Math.atan2(x - prev[0], z - prev[1]);
    const turn = wrap(Math.atan2(next[0] - x, next[1] - z) - yaw);
    const tangent = radius * Math.tan(Math.abs(turn) / 2), signedRadius = Math.sign(turn) * radius;
    const cx = x - tangent * Math.sin(yaw) + signedRadius * Math.cos(yaw);
    const cz = z - tangent * Math.cos(yaw) - signedRadius * Math.sin(yaw);
    const steps = Math.max(1, Math.ceil(Math.abs(turn * radius)));
    for (let j = 0; j <= steps; j++) {
      const angle = yaw + turn * j / steps;
      raw.push({x:cx - signedRadius * Math.cos(angle), z:cz + signedRadius * Math.sin(angle)});
    }
  }
  return [...raw, raw[0]];
}

export const CUTS = [
  {id:'sky-link', name:'SKY LINK', entry:607, exit:704, width:7.8, grip:.96, arm:21, angle:.18, side:1},
  {id:'inside-cut', name:'INSIDE CUT', entry:1431, exit:1564, width:6.8, grip:.94, arm:46, angle:.24, side:-1},
  {id:'cargo-alley', name:'CARGO ALLEY', entry:1989, exit:2110, width:7.4, grip:.90, arm:38, angle:.18, side:1, bulge:8}
];
export function cutSpine(main, cut) {
  const a = main.at(cut.entry), d = main.at(cut.exit);
  const entryYaw = a.yaw + cut.side * cut.angle, exitYaw = d.yaw - cut.side * cut.angle;
  const b = {x:a.x + cut.arm * Math.sin(entryYaw), z:a.z + cut.arm * Math.cos(entryYaw)};
  const c = {x:d.x - cut.arm * Math.sin(exitYaw), z:d.z - cut.arm * Math.cos(exitYaw)};
  return Array.from({length:121}, (_, i) => {
    const t = i / 120, u = 1 - t;
    const blend = k => u ** 3 * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t ** 3 * d[k];
    return {x:blend('x'), z:blend('z')};
  });
}

export const SPEED_PADS = [
  [171,-3.8,4.2,16], [246,3.8,4.2,16], [1022,3.8,4.6,18],
  [1792,-4.1,4.2,14], [2239,4.1,3.6,14], [2455,-4,4.4,16]
].map(([start, offset, width, length], id) => ({id, start, offset, width, length}));
export const ISLAND = {start:2216, end:2263, halfWidth:1.25, taper:6};
export function islandWidth(s) {
  return ISLAND.halfWidth * clamp(Math.min(s - ISLAND.start, ISLAND.end - s) / ISLAND.taper, 0, 1);
}
export const JUMP = {start:1052, end:1070, offset:3.8, halfWidth:2.7, height:1.35};
export function rampProfile(s, offset) {
  if (s < JUMP.start || s > JUMP.end) return 0;
  const across = clamp((JUMP.halfWidth - Math.abs(offset - JUMP.offset)) / .7, 0, 1);
  return JUMP.height * across * ((s - JUMP.start) / (JUMP.end - JUMP.start)) ** 2;
}
