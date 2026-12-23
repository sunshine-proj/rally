/**
 * A MapDef is pure data. Everything visual and physical about a stage is
 * derived from it procedurally — there are no binary assets. To add a map,
 * create a new file in this folder and register it in `index.ts`
 * (see docs/ADDING_A_MAP.md).
 */

export type SurfaceKind = 'tarmac' | 'gravel' | 'snow' | 'dirt' | 'asphalt';
export type PropSet = 'alpine' | 'nordic' | 'savanna' | 'city' | 'countryside';
export type WeatherKind = 'none' | 'snow' | 'dust' | 'rain' | 'pollen';

export interface SurfaceDef {
  kind: SurfaceKind;
  /** Lateral grip multiplier on the road (tarmac = 1). */
  grip: number;
  /** Lateral grip multiplier off the road. */
  offroadGrip: number;
  /** Extra linear drag off the road (1/s). */
  offroadDrag: number;
  /** Particle colour kicked up by the wheels. */
  spray: string;
}

export interface TrackDef {
  /** Base radius of the loop in metres. */
  radius: number;
  /** Number of random control points around the loop. */
  controlPoints: number;
  /** Radial noise 0..0.45 (higher = twistier; too high may self-intersect). */
  wobble: number;
  /** Ellipse stretch along x/z. */
  stretch: [number, number];
  /** Road half width in metres. */
  halfWidth: number;
  /** Peak-to-peak road elevation amplitude in metres. */
  elevation: number;
  /** How many hills around the loop (frequency of elevation noise). */
  hills: number;
}

export interface TerrainDef {
  /** Rolling noise amplitude near the track (m). */
  amplitude: number;
  /** Noise frequency (1/m). */
  frequency: number;
  /** Extra height that rises with distance from the road — valley walls (m). */
  valley: number;
  /** Vertex colour ramp: low ground, high ground, accent patches. */
  colors: { low: string; high: string; accent: string; peak?: string };
  /** Height above which `peak` colour (snow) appears. */
  peakLine?: number;
}

export interface AtmosphereDef {
  /** Sun elevation in degrees (negative = after sunset). */
  sunElevation: number;
  sunAzimuth: number;
  /** Haze; folded into the mie coefficient (r188 Sky deprecates turbidity). */
  turbidity: number;
  rayleigh: number;
  mieCoefficient: number;
  mieDirectionalG: number;
  /** Volumetric cloud coverage 0..1 (disabled on low quality). */
  clouds: number;
  sunColor: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  fogColor: string;
  fogDensity: number;
  exposure: number;
  bloom: number;
  /** Turn on car headlights / street lights glow. */
  night: boolean;
  aurora?: boolean;
  stars?: boolean;
  /** Distant mountain ring height (m), 0 disables. */
  mountains: number;
  mountainColor: string;
}

export interface RoadStyle {
  base: string;
  grain: string;
  edgeLine?: string;
  centerLine?: string;
  /** Dashed center line? */
  dashed?: boolean;
  roughness: number;
}

export interface MapDef {
  id: string;
  name: string;
  region: string;
  tagline: string;
  /** UI accent gradient [from, to]. */
  accent: [string, string];
  difficulty: 1 | 2 | 3 | 4 | 5;
  laps: number;
  seed: number;
  surface: SurfaceDef;
  track: TrackDef;
  terrain: TerrainDef;
  atmosphere: AtmosphereDef;
  road: RoadStyle;
  props: PropSet;
  weather: WeatherKind;
  /** Car paint for this stage's showroom preview. */
  carColor: string;
}
