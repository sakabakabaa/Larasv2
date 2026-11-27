import React, { useEffect, useRef } from 'react';

/**
 * Interactive dotted world map background for the LARAS login screen.
 * Adapted from the LARAS world map canvas spec with React lifecycle cleanup,
 * Light/Dark theme synchronization, and keep-out zones for coordinate tags.
 */

const WORLD_MASK =
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOAfAP8HAAAAAAAAAAAAAAAAAAAAAADo//z//wcAAAAAAAACAAAAAAAAAAAAhvvw//8PAPABAAAAwAMAAAAAAAAAwADkw////wEABAAAAABgAAAAAAAAAADAUT8A/v8PAAAAAAwA/j8AuAEAAAAAcBHtDcD/fwAAAAAwAPz/fwMAABCAAQD5w/wD8P8FAAAcAIL7//9//xOAAP/ff0668QD/HwAA+A8At///////v3/w/////x8++B8AAOD/1//7////////jP////+/+AE/gAcAn9f//////////w/w/////wEs4AEAAHz+////////////gL////8HeAAcAADg5///////////9ADgAf7/f4AnAAAAAH78////////H0QAAAiA//8f8AcAAIBB4////////38ADwAQAOD//5//AQAAHAT/////////A3AAAAAA/v//+T8AAGDz//////////8DAQAAAMD/////AwAAsP//////////LwAAAAAA6P///2IAAAD+//////////8CAAAAAAD///8/CAAA4P//////////JwAAAAAA8P///wYAAAD+/unz/////z8AAAAAAAD///8HAAAA/pgPPP//////MQAAAAAA8P//PwAAAMBD9v7n/////wcBAAAAAAD///8AAAAAPkD7f/7///8hEAAAAAAA4P//DwAAAIDhAv/n////f8YAAAAAAAD8//8AAAAA+AdE//////8jDwAAAAAAgP//AwAAAMD/APD/////PxgAAAAAAADw/x8AAAAA/n/v//////8HAAAAAAAAAPwDAgAAAOD////7////fwAAAAAAAACgHyAAAACA//9/f/7///8DAAAAAAAAAPQBAAAAAPj//+cv+P//PwAAAAAAAAAAHjAAAADA/////g/+//8EAAAAAAAAAOBhCAAAAP7//99/4D//AAAAAAAAAAAAPAMEAADA////+Qf84BcAAAAAAAAAAAA/AAAAAPz//58fgAf+QAAAAAAAAAAAAA8AAADg////ewA4gA8EAAAAAAAAAADAAAAAAPz//38BgAP4QQAAAAAAAAAAAAgPAADA////zwAwgAwQAAAAAAAAAAAA9Q8AAPj///8HAAVIAAAAAAAAAAAAAID/AQAA////fwBAAAAQAAAAAAAAAAAA+P8AAGDh//8DAAA0GAAAAAAAAAAAAID/HwAAAPj/HwAAgMIBAAAAAAAAAAAA/P8BAACA//8AAAAYXgAAAAAAAAAAAMD/fwAAAPz/BwAAAOOBAQAAAAAAAAAA/P8/AACA/z8AAABgbtQBAAAAAAAAAOD//w8AAPD/AwAAAAQIeAAAAAAAAAAA/P//AQAA/z8AAACAA4APAQAAAAAAAID//w8AAPD/AwAAAAARsEAAAAAAAAAA+P9/AAAA/j8AAAAAAAAAAAAAAAAAAAD//wcAAPD/QwAAAACAIwAAAAAAAAAA8P9/AAAA/z8EAAAAAD8GIAAAAAAAAAD8/wMAAPD/cQAAAAD4ZwAAAAAAAAAAgP8/AAAA/w8HAAAAgP8HAAAAAAAAAAD4/wMAAOD/MAAAAAD//wEBAAAAAAAAgP8PAAAA/g8DAAAA+P8fAAAAAAAAAAD4PwAAAOB/EAAAAID//wMAAAAAAAAAgP8DAAAA/AMAAAAA+P9/AAAAAAAAAAD8HwAAAMA/AAAAAID//wcAAAAAAAAAwP8BAAAA+AEAAAAA8P9/AAAAAAAAAAD8DwAAAIAPAAAAAAAP/gMAAAAAAAAAwB8AAAAAAAAAAAAAEIAfAAEAAAAAAAD+AwAAAAAAAAAAAAAA8AEgAAAAAAAA4AcAAAAAAAAAAAAAAAAAAAYAAAAAAABeAAAAAAAAAAAAAAAAwAAwAAAAAAAAwAMAAAAAAAAAAAAAAAAIgAEAAAAAAAAeAAAAAAAAAAAAAAAAAAAMAAAAAAAA4AEAAAAAAAAAAAAAAAAAAAAAAAAAAAAPAAAAAAAAAAABAAAAAAAAAAAAAAAAcAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAOAAAAAAAAAAAAAAAAAAAAAAAAAAAAwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMAAAAAAAB4AEDwn/8HAAAAAAAAAAAwAAAAAACA/P/h/////w8AAAAAAAAAwAcAAAD4////z///////PwAAAAAAHALwAACA//////////////8HAADw/y///wMAAP7/////////////HwAA+P///38AAID///////////////8AAPL/////BwAO////////////////DwAA8P////8HEPD//////////////z8AAOD/////////////////////////H/AfwP//////////////////////////////////////////////////////////////////////////////////////';

interface MapPoint {
  hx: number;
  hy: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  lat: number;
  lon: number;
  n: number;
  g: number;
  i: number;
  j: number;
  idx: number;
  depth: number;
  kd: boolean;
  /** Dot lies on Indonesian territory: it stays drawn when the rest of the map melts away. */
  idn: boolean;
}

interface Annotation {
  p: MapPoint;
  lat: number;
  lon: number;
  side: 1 | -1;
  born: number;
  life: number;
  nb?: number;
}

interface PlanItem {
  p: MapPoint;
  lat: number;
  lon: number;
  at: number;
}

interface CycleVariant {
  wT: Float32Array;
  wV: Float32Array;
  vMax: number;
  meltStart: number;
  tpl: Array<{ p: MapPoint; lat: number; lon: number; rel: number }>;
}

interface KeepRect {
  l: number;
  t: number;
  r: number;
  b: number;
}

interface CanvasPalette {
  dot: string;
  pin: string;
  pinHalo: string;
  tagBg: string;
  tagBorder: string;
}

const H_GRID = { S: 240, gap: 7, g0: (240 - 7 * Math.floor(240 / 7)) / 2 + 3.5 };
const LAT0 = 80;
const LAT1 = -58;
const TOP_SCATTER = 9;
const KEEP_GAP = 18;
const MONO = '11px "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const MAX_LABELS = 60;
const LW = 168;
const W_DELAY = 380;
const W_SPREAD = 2100;
const W_JIT = 380;
// Visible time (spread + hold) is now clearly longer than the gone time (melt tail + gap).
const W_HOLD = 9500;
const W_GAP = 2000;
const MELT = 18;
const W_SHRINK = 650;
const D_KEEP = 0.89;

// Rough outlines (lon, lat) of Indonesian land. Dots are ~1 degree apart, so island-level
// polygons are enough; they deliberately exclude Malaysian Borneo, Timor-Leste and PNG.
const INDONESIA_POLYGONS: Array<Array<[number, number]>> = [
  // Sumatra
  [[95.2, 5.7], [98.5, 4.0], [100.5, 1.8], [103.5, -0.8], [104.8, -2.5], [106.0, -3.2], [105.9, -5.9], [104.5, -5.5], [102.0, -4.0], [99.8, -1.5], [98.8, 0.5], [97.5, 2.5]],
  // Bangka-Belitung
  [[105.0, -1.6], [108.2, -2.5], [108.3, -3.3], [105.8, -3.3]],
  // Java, Bali and Nusa Tenggara
  [[105.2, -5.9], [114.5, -6.8], [116.0, -8.0], [119.5, -8.2], [123.5, -8.0], [125.1, -9.0], [125.0, -10.4], [123.3, -10.4], [120.0, -9.9], [115.5, -8.9], [112.0, -8.5], [108.0, -7.9], [105.5, -6.8]],
  // Kalimantan (Indonesian part of Borneo)
  [[108.9, 1.9], [110.0, 1.2], [112.5, 1.5], [114.5, 1.5], [115.5, 3.8], [117.0, 4.3], [117.9, 3.0], [118.0, 1.0], [117.5, -1.0], [116.5, -3.2], [114.5, -4.0], [111.0, -3.1], [110.2, -2.8], [109.9, -1.5], [109.0, -0.2], [108.9, 1.0]],
  // Sulawesi
  [[119.5, 0.8], [124.5, 1.5], [125.0, 1.2], [123.0, 0.3], [121.5, 0.4], [122.0, -0.8], [123.4, -0.9], [123.2, -3.0], [123.0, -4.5], [122.2, -5.6], [121.2, -4.7], [121.0, -3.0], [120.4, -3.0], [120.5, -5.6], [119.4, -5.6], [118.9, -3.5], [119.3, -1.0], [118.8, 0.5]],
  // Halmahera
  [[127.4, 2.3], [128.7, 1.6], [128.3, -0.6], [127.5, -0.9], [127.3, 0.6]],
  // Seram and Buru
  [[125.9, -3.2], [128.5, -2.8], [131.0, -3.2], [130.2, -4.0], [127.5, -4.0], [125.9, -3.7]],
  // Tanimbar
  [[130.6, -7.0], [132.2, -7.0], [132.0, -8.4], [130.8, -8.3]],
  // Papua (Indonesian half of New Guinea)
  [[131.0, -0.8], [132.0, -0.4], [133.5, -1.8], [132.5, -3.2], [133.5, -3.7], [134.0, -4.0], [135.5, -4.4], [137.5, -7.0], [138.0, -8.2], [139.5, -8.1], [141.0, -9.1], [141.0, -2.6], [138.0, -1.8], [135.0, -3.3], [134.0, -0.8]],
];

const pointInPolygon = (lon: number, lat: number, poly: Array<[number, number]>): boolean => {
  let inside = false;
  for (let a = 0, b = poly.length - 1; a < poly.length; b = a++) {
    const [xa, ya] = poly[a];
    const [xb, yb] = poly[b];
    if (ya > lat !== yb > lat && lon < ((xb - xa) * (lat - ya)) / (yb - ya) + xa) inside = !inside;
  }
  return inside;
};

const inIndonesia = (lat: number, lon: number): boolean =>
  lat > -11.5 && lat < 6.5 && lon > 94.5 && lon < 141.5 &&
  INDONESIA_POLYGONS.some((poly) => pointInPolygon(lon, lat, poly));

const CITIES: Record<string, Array<[number, number]>> = {
  NA: [
    [40.71, -74.01], [34.05, -118.24], [41.88, -87.63], [43.65, -79.38], [19.43, -99.13],
    [37.77, -122.42], [49.28, -123.12], [25.76, -80.19], [45.5, -73.57], [29.76, -95.37],
    [47.61, -122.33], [33.75, -84.39], [39.74, -104.99], [33.45, -112.07], [32.78, -96.8],
    [42.36, -71.06], [39.95, -75.17], [38.91, -77.04], [42.33, -83.05], [44.98, -93.27],
    [36.17, -115.14], [51.05, -114.07], [20.66, -103.35], [25.69, -100.32], [23.11, -82.37],
    [8.98, -79.52],
  ],
  SA: [
    [-23.55, -46.63], [-34.6, -58.38], [-12.05, -77.04], [4.71, -74.07], [-33.45, -70.67],
    [-22.91, -43.17], [10.48, -66.9], [-0.18, -78.47], [-34.9, -56.16], [-8.05, -34.88],
    [-15.79, -47.88], [-12.97, -38.5], [-3.73, -38.53], [6.24, -75.58], [-2.19, -79.89],
    [-16.49, -68.12], [-25.26, -57.58], [-19.92, -43.94],
  ],
  EU: [
    [51.51, -0.13], [48.86, 2.35], [52.52, 13.4], [40.42, -3.7], [41.9, 12.5], [54.69, 25.28],
    [52.23, 21.01], [52.37, 4.9], [59.33, 18.07], [50.45, 30.52], [41.01, 28.98], [38.72, -9.14],
    [53.35, -6.26], [59.91, 10.75], [55.68, 12.57], [50.08, 14.44], [48.21, 16.37], [47.5, 19.04],
    [41.39, 2.17], [45.46, 9.19], [37.98, 23.73], [60.17, 24.94], [56.95, 24.11], [48.14, 11.58],
    [50.85, 4.35], [47.38, 8.54], [44.43, 26.1], [53.55, 9.99], [50.11, 8.68], [45.76, 4.84],
    [43.3, 5.37], [53.48, -2.24], [55.95, -3.19], [41.15, -8.61], [37.39, -5.98], [40.85, 14.27],
    [50.06, 19.94], [42.7, 23.32], [44.79, 20.45], [59.44, 24.75], [57.71, 11.97],
  ],
  AF: [
    [30.04, 31.24], [6.52, 3.38], [-1.29, 36.82], [-26.2, 28.05], [33.57, -7.59], [9.03, 38.74],
    [-4.32, 15.31], [14.72, -17.47], [5.6, -0.19], [36.75, 3.06], [-6.79, 39.21], [-33.92, 18.42],
    [5.36, -4.01], [0.35, 32.58], [-8.84, 13.23], [15.5, 32.56], [36.81, 10.18], [-29.86, 31.03],
    [12.0, 8.52], [-15.39, 28.32], [-17.83, 31.05], [31.63, -7.98],
  ],
  AS: [
    [35.68, 139.69], [39.9, 116.41], [31.23, 121.47], [19.08, 72.88], [28.61, 77.21], [1.35, 103.82],
    [37.57, 126.98], [25.2, 55.27], [-6.21, 106.85], [13.76, 100.5], [12.97, 77.59], [13.08, 80.27],
    [22.57, 88.36], [17.39, 78.49], [23.02, 72.57], [18.52, 73.86], [26.91, 75.79], [26.85, 80.95],
    [22.32, 114.17], [24.71, 46.68], [24.86, 67.01], [23.81, 90.41], [14.6, 120.98], [34.69, 135.5],
    [25.29, 51.53], [24.45, 54.38], [23.59, 58.41], [21.49, 39.19], [32.09, 34.78], [31.95, 35.93],
    [39.93, 32.86], [31.55, 74.34], [27.72, 85.32], [6.93, 79.86], [21.17, 72.83], [21.15, 79.09],
    [9.93, 76.27], [41.3, 69.24],
  ],
  OC: [
    [-33.87, 151.21], [-37.81, 144.96], [-36.85, 174.76], [-31.95, 115.86], [-27.47, 153.03],
    [-34.93, 138.6], [-41.29, 174.78],
  ],
};

const BIG = new Set([
  '40.71,-74.01', '34.05,-118.24', '41.88,-87.63', '43.65,-79.38', '19.43,-99.13', '37.77,-122.42',
  '29.76,-95.37', '32.78,-96.8', '25.76,-80.19', '33.75,-84.39', '38.91,-77.04', '42.36,-71.06',
  '39.95,-75.17', '45.5,-73.57', '20.66,-103.35', '25.69,-100.32', '-23.55,-46.63', '-34.6,-58.38',
  '-12.05,-77.04', '4.71,-74.07', '-33.45,-70.67', '-22.91,-43.17', '-19.92,-43.94', '10.48,-66.9',
  '-15.79,-47.88', '6.24,-75.58', '51.51,-0.13', '48.86,2.35', '52.52,13.4', '40.42,-3.7',
  '41.9,12.5', '41.01,28.98', '41.39,2.17', '45.46,9.19', '52.23,21.01', '50.45,30.52',
  '48.21,16.37', '47.5,19.04', '53.55,9.99', '37.98,23.73', '52.37,4.9', '50.85,4.35',
  '38.72,-9.14', '48.14,11.58', '59.33,18.07', '44.43,26.1', '50.08,14.44', '30.04,31.24',
  '6.52,3.38', '-4.32,15.31', '-26.2,28.05', '-1.29,36.82', '-8.84,13.23', '5.36,-4.01',
  '-6.79,39.21', '15.5,32.56', '9.03,38.74', '33.57,-7.59', '5.6,-0.19', '-33.92,18.42',
  '36.75,3.06', '12,8.52', '35.68,139.69', '28.61,77.21', '31.23,121.47', '19.08,72.88',
  '39.9,116.41', '23.81,90.41', '24.86,67.01', '22.57,88.36', '13.76,100.5', '-6.21,106.85',
  '37.57,126.98', '14.6,120.98', '13.08,80.27', '12.97,77.59', '17.39,78.49', '31.55,74.34',
  '23.02,72.57', '22.32,114.17', '24.71,46.68', '1.35,103.82', '18.52,73.86', '25.2,55.27',
  '34.69,135.5', '21.49,39.19', '39.93,32.86', '21.17,72.83', '26.91,75.79', '26.85,80.95',
  '-33.87,151.21', '-37.81,144.96',
]);

const D_ALWAYS = new Set(['54.69,25.28', '52.52,13.4', '59.91,10.75']);

const D_EXTRA: Array<[number, number]> = [
  [47.61, -122.33], [33.45, -112.07], [39.74, -104.99], [42.33, -83.05], [44.98, -93.27],
  [32.72, -117.16], [27.95, -82.46], [38.63, -90.2], [35.23, -80.84], [28.54, -81.38],
  [36.17, -115.14], [49.28, -123.12], [51.05, -114.07], [45.42, -75.7], [19.04, -98.21],
  [32.51, -117.04], [23.11, -82.37], [14.63, -90.51], [18.49, -69.93], [8.98, -79.52],
  [18.47, -66.11], [30.27, -97.74], [29.42, -98.49], [45.52, -122.68], [-8.05, -34.88],
  [-12.97, -38.5], [-3.73, -38.53], [-30.03, -51.23], [-25.43, -49.27], [-3.12, -60.02],
  [-1.46, -48.5], [-2.19, -79.89], [-0.18, -78.47], [3.45, -76.53], [-34.9, -56.16],
  [-25.26, -57.58], [-16.49, -68.12], [-17.78, -63.18], [-31.42, -64.18], [10.65, -71.64],
  [10.96, -74.8], [53.48, -2.24], [52.49, -1.89], [55.86, -4.25], [53.35, -6.26],
  [45.76, 4.84], [43.3, 5.37], [50.11, 8.68], [50.94, 6.96], [48.78, 9.18], [40.85, 14.27],
  [45.07, 7.69], [39.47, -0.38], [37.39, -5.98], [41.15, -8.61], [55.68, 12.57], [59.91, 10.75],
  [60.17, 24.94], [47.38, 8.54], [42.7, 23.32], [44.79, 20.45], [50.06, 19.94], [49.99, 36.23],
  [51.92, 4.48], [40.64, 22.94], [38.42, 27.14], [31.2, 29.92], [7.38, 3.95], [9.08, 7.4],
  [14.72, -17.47], [0.35, 32.58], [36.81, 10.18], [-29.86, 31.03], [-25.75, 28.19],
  [-15.39, 28.32], [-17.83, 31.05], [-4.04, 39.67], [4.05, 9.77], [3.85, 11.5], [6.69, -1.62],
  [12.64, -8.0], [12.37, -1.52], [-18.88, 47.51], [2.05, 45.32], [-25.97, 32.57],
  [-11.66, 27.48], [34.02, -6.84], [9.64, -13.58], [29.56, 106.55], [23.13, 113.26],
  [22.54, 114.06], [30.57, 104.07], [39.34, 117.36], [30.59, 114.31], [34.34, 108.94],
  [30.27, 120.16], [32.06, 118.8], [25.03, 121.57], [10.82, 106.63], [21.03, 105.85],
  [3.14, 101.69], [16.84, 96.17], [35.18, 129.08], [35.18, 136.91], [22.36, 91.78],
  [27.72, 85.32], [6.93, 79.86], [31.42, 73.08], [33.68, 73.05], [29.38, 47.99], [25.29, 51.53],
  [24.45, 54.38], [23.59, 58.41], [32.09, 34.78], [31.95, 35.93], [40.41, 49.87], [41.72, 44.79],
  [40.18, 44.51], [43.24, 76.89], [41.3, 69.24], [47.89, 106.91], [43.06, 141.35],
  [33.59, 130.4], [3.6, 98.67], [-7.25, 112.75], [-6.92, 107.62], [10.32, 123.89],
  [11.56, 104.92], [22.72, 75.86], [21.15, 79.09], [25.59, 85.14], [23.26, 77.41],
  [9.93, 76.27], [17.69, 83.22], [11.02, 76.96], [26.45, 80.33], [-31.95, 115.86],
  [-27.47, 153.03], [-36.85, 174.76], [-34.93, 138.6],
];

function decodeWorldMask(): Uint8Array {
  const bin = atob(WORLD_MASK);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function hash2d(a: number, b: number): number {
  const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

function formatCoord(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(2)}\u00b0${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(2)}\u00b0${lon >= 0 ? 'E' : 'W'}`;
}

function noLabelRegion(lat: number, lon: number): boolean {
  return (
    (lat >= 55 && lon >= 28) ||
    (lat >= 50 && lon >= 37) ||
    (lat >= 45 && lon >= 36.5 && lon <= 50) ||
    (lat >= 43.3 && lat < 45 && lon >= 37.5 && lon <= 41.5 && !(lat < 43.6 && lon > 40)) ||
    (lat >= 54.3 && lat <= 55.3 && lon >= 19.6 && lon <= 22.9) ||
    (lat >= 42.5 && lon >= 130.6 && lon <= 135.5) ||
    (lat >= 45.6 && lon >= 135.5) ||
    (lat >= 51.3 && lat <= 55.8 && lon >= 23.5 && lon <= 32.8 && !(lat > 53.9 && lon < 26.6)) ||
    (lat >= 25.3 &&
      lat <= 39.8 &&
      lon >= 44 &&
      lon <= 63.3 &&
      !(lat < 26.6 && lon > 51 && lon < 57) &&
      !(lat < 31 && lon < 48.5)) ||
    (lat >= 29 && lat <= 37.4 && lon >= 38.8 && lon <= 48.6 && !(lat < 30.1 && lon > 46.5)) ||
    (lat >= 29.4 && lat <= 38.5 && lon >= 60.5 && lon <= 71.3) ||
    (lat >= 36.5 && lat <= 38.5 && lon > 71.3 && lon <= 74.9) ||
    (lat >= 37.7 && lat <= 43.1 && lon >= 124.2 && lon <= 130.8)
  );
}

function readPalette(): CanvasPalette {
  const root = document.documentElement;
  const isDark =
    root.classList.contains('dark') || root.getAttribute('data-theme') === 'dark';
  const styles = getComputedStyle(root);
  if (isDark) {
    return {
      dot: 'rgba(240, 113, 104, 0.24)',
      pin: styles.getPropertyValue('--brand-500').trim() || '#F07168',
      pinHalo: styles.getPropertyValue('--bg-canvas').trim() || '#0F1216',
      tagBg: 'rgba(23, 27, 34, 0.85)',
      tagBorder: 'rgba(240, 113, 104, 0.24)',
    };
  }
  return {
    dot: 'rgba(179, 38, 30, 0.30)',
    pin: styles.getPropertyValue('--brand-900').trim() || '#7F1D16',
    pinHalo: '#FFFFFF',
    tagBg: 'rgba(255, 255, 255, 0.88)',
    tagBorder: 'rgba(179, 38, 30, 0.22)',
  };
}

export const LoginWorldMapBackground: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const maskBytes = decodeWorldMask();
    const isLand = (lat: number, lon: number): number => {
      const i = ((Math.floor((lon + 180) / 2) % 180) + 180) % 180;
      const j = Math.min(89, Math.max(0, Math.floor((90 - lat) / 2)));
      const idx = j * 180 + i;
      return (maskBytes[idx >> 3] >> (idx & 7)) & 1;
    };

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let palette = readPalette();
    let pts: MapPoint[] = [];
    let W = 0;
    let H = 0;
    let dpr = 1;
    let k = 1;
    let R = 2.5;
    let running = false;
    let disposed = false;
    let rafId = 0;
    let wakeTimer = 0;
    let last = 0;
    let lastDraw = 0;
    let dirty = false;
    let keep: KeepRect[] = [];
    const ANN: Annotation[] = [];
    let proj2: { mx: number; my: number; Wm: number; Hm: number; gap: number } | null = null;
    const mouse = { x: -9999, y: -9999 };
    let ORIGINS: Array<[number, number]> = [
      [-6.21, 106.85],
      [30.04, 31.24],
      [52.52, 13.4],
    ];
    let wv:
      | { phase: 'wait'; t0: number }
      | { phase: 'run'; t0: number; hideAt: number; end: number }
      | null = null;
    let wIdx = 0;
    let wT: Float32Array | null = null;
    let wV: Float32Array | null = null;
    let plan: PlanItem[] = [];
    let cycleCache: Array<CycleVariant | null> = [];
    let dotCache: HTMLCanvasElement | null = null;
    let dotCacheKey = -1;
    let blankDrawn = false;

    const measureKeepZones = (): KeepRect[] => {
      const canvasRect = canvas.getBoundingClientRect();
      const rects: KeepRect[] = [];
      const nodes = document.querySelectorAll<HTMLElement>('[data-map-keep]');
      nodes.forEach((node) => {
        const r = node.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) return;
        rects.push({
          l: r.left - canvasRect.left - KEEP_GAP,
          t: r.top - canvasRect.top - KEEP_GAP,
          r: r.right - canvasRect.left + KEEP_GAP,
          b: r.bottom - canvasRect.top + KEEP_GAP,
        });
      });
      return rects;
    };

    const build = (): boolean => {
      W = canvas.clientWidth;
      H = canvas.clientHeight;
      if (!W || !H) return false;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);

      const mr = canvas.getBoundingClientRect();
      const lw = Math.min(240, W * 0.62);
      const lr = { left: mr.left + (W - lw) / 2, top: mr.top + (H - lw) / 2, width: lw };
      k = lr.width / H_GRID.S;
      const gap = H_GRID.gap * k;
      R = 2.5 * k;
      const ox = lr.left - mr.left + H_GRID.g0 * k;
      const oy = lr.top - mr.top + H_GRID.g0 * k;
      const wide = W >= H;
      const lonShift = -(wide ? 60 : 110);
      ORIGINS = wide
        ? [
            [-6.21, 106.85],
            [30.04, 31.24],
            [52.52, 13.4],
          ]
        : [
            [-6.21, 106.85],
            [28.61, 77.21],
            [31.23, 121.47],
          ];

      const Wm = Math.max(W * 1.04, H * 2.2);
      const Hm = (Wm * (LAT0 - LAT1)) / 360;
      const mx = (W - Wm) / 2 + (lonShift / 360) * Wm;
      const my = (H - Hm) / 2;
      proj2 = { mx, my, Wm, Hm, gap };

      pts = [];
      const i0 = Math.ceil(-ox / gap) - 1;
      const i1 = Math.floor((W - ox) / gap);
      const j0 = Math.ceil(-oy / gap);
      const j1 = Math.floor((H - oy) / gap);

      for (let j = j0; j <= j1; j++) {
        const y = oy + j * gap;
        const lat = LAT0 - ((y - my) / Hm) * (LAT0 - LAT1);
        if (lat > Math.min(89.9, LAT0 + TOP_SCATTER) || lat < LAT1) continue;
        for (let i = i0; i <= i1; i++) {
          const x = ox + i * gap;
          const lon = (((-180 + ((x - mx) / Wm) * 360) % 360) + 540) % 360 - 180;
          const g =
            0.65 * hash2d(Math.floor(i / 6), Math.floor(j / 6)) +
            0.35 * hash2d(Math.floor(i / 3) + 101, Math.floor(j / 3) + 37);
          const n = Math.random();
          const top = Math.min(1, Math.max(0, (lat - LAT0) / TOP_SCATTER));
          if (top > 0 && 0.5 * n + 0.5 * g < top * 0.95) continue;
          if (isLand(lat, lon)) {
            pts.push({
              hx: x,
              hy: y,
              x,
              y,
              vx: 0,
              vy: 0,
              lat,
              lon,
              n,
              g,
              i,
              j,
              idx: 0,
              depth: -1,
              kd: false,
              idn: inIndonesia(lat, lon),
            });
          }
        }
      }

      keep = measureKeepZones();
      pts.forEach((p, idx) => {
        p.idx = idx;
        p.depth = -1;
        p.kd = false;
      });

      const at = new Map<string, MapPoint>();
      for (const p of pts) at.set(`${p.i},${p.j}`, p);
      const queue: MapPoint[] = [];
      for (const p of pts) {
        if (
          !at.has(`${p.i + 1},${p.j}`) ||
          !at.has(`${p.i - 1},${p.j}`) ||
          !at.has(`${p.i},${p.j + 1}`) ||
          !at.has(`${p.i},${p.j - 1}`)
        ) {
          p.depth = 0;
          queue.push(p);
        }
      }
      for (let h = 0; h < queue.length; h++) {
        const p = queue[h];
        for (const [di, dj] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const neighbor = at.get(`${p.i + di},${p.j + dj}`);
          if (neighbor && neighbor.depth < 0) {
            neighbor.depth = p.depth + 1;
            queue.push(neighbor);
          }
        }
      }
      for (const p of pts) {
        if (p.depth < 0) p.depth = 0;
      }
      ANN.length = 0;
      return true;
    };

    const clear = (x: number, y: number, w: number, h: number): boolean =>
      keep.every((z) => x + w < z.l || x > z.r || y + h < z.t || y > z.b);

    const drawTag = (x: number, y: number, text: string) => {
      ctx.font = MONO;
      const tw = ctx.measureText(text).width;
      ctx.fillStyle = palette.tagBg;
      ctx.beginPath();
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(x, y, tw + 10, 17, 8.5);
      } else {
        ctx.rect(x, y, tw + 10, 17);
      }
      ctx.fill();
      ctx.strokeStyle = palette.tagBorder;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = palette.pin;
      ctx.fillText(text, x + 5, y + 12);
    };

    const labelBox = (p: MapPoint, side: 1 | -1) =>
      side > 0
        ? { x: p.hx - 4, y: p.hy - 12, w: LW, h: 24 }
        : { x: p.hx - LW + 4, y: p.hy - 12, w: LW, h: 24 };

    const cityDot = (lat: number, lon: number): MapPoint | null => {
      if (!proj2 || lat > LAT0 || lat < LAT1) return null;
      let x = proj2.mx + ((lon + 180) / 360) * proj2.Wm;
      const y = proj2.my + ((LAT0 - lat) / (LAT0 - LAT1)) * proj2.Hm;
      if (x > W) x -= proj2.Wm;
      else if (x < 0) x += proj2.Wm;
      let best: MapPoint | null = null;
      let bd = (proj2.gap * 2.5) ** 2;
      for (const q of pts) {
        const d = (q.hx - x) ** 2 + (q.hy - y) ** 2;
        if (d < bd) {
          bd = d;
          best = q;
        }
      }
      return best;
    };

    const waveReset = () => {
      wv = { phase: 'wait', t0: performance.now() + W_DELAY };
      wIdx = 0;
      plan = [];
      ANN.length = 0;
      cycleCache = [];
      dotCacheKey = -1;
      blankDrawn = false;
    };

    const hitBox = (
      lb: { x: number; y: number; w: number; h: number },
      o: { x: number; y: number; w: number; h: number }
    ) => lb.x < o.x + o.w && lb.x + lb.w > o.x && lb.y < o.y + o.h && lb.y + lb.h > o.y;

    const inView = (lb: { x: number; y: number; w: number; h: number }) =>
      lb.x >= 6 &&
      lb.y >= 24 &&
      lb.x + lb.w <= W - 6 &&
      lb.y + lb.h <= H - 6 &&
      clear(lb.x, lb.y, lb.w, lb.h);

    const placeLabel = (item: PlanItem, now: number, hideAt: number) => {
      const p = item.p;
      if (!wV || ANN.length >= MAX_LABELS || noLabelRegion(item.lat, item.lon)) return;
      const ex = (p.hx - W / 2) / (W * 0.44);
      const ey = (p.hy - H / 2) / (H * (p.hy > H / 2 ? 0.34 : 0.42));
      if (ex * ex + ey * ey > 1) return;
      const free = (lb: { x: number; y: number; w: number; h: number }) =>
        inView(lb) && !ANN.some((a) => hitBox(lb, labelBox(a.p, a.side)));
      const side: 1 | -1 | 0 = free(labelBox(p, 1))
        ? 1
        : free(labelBox(p, -1))
          ? -1
          : 0;
      if (!side) return;
      if (
        ANN.some(
          (a) =>
            (Math.abs(a.p.hx - p.hx) < 34 && Math.abs(a.p.hy - p.hy) < 170) ||
            (Math.abs(a.p.hy - p.hy) < 6 && Math.abs(a.p.hx - p.hx) < 120)
        )
      ) {
        return;
      }
      const lifeLeft = hideAt + wV[p.idx] - now;
      if (lifeLeft < 600) return;
      ANN.push({ p, lat: item.lat, lon: item.lon, side, born: now, life: lifeLeft });
    };

    const buildVariant = (vi: number): CycleVariant | null => {
      if (!proj2) return null;
      const [la, lo] = ORIGINS[vi];
      let origin = cityDot(la, lo);
      const labelOrigin = Boolean(origin);
      if (!origin) {
        const cx0 = proj2.mx + ((lo + 180) / 360) * proj2.Wm;
        const cy0 = proj2.my + ((LAT0 - la) / (LAT0 - LAT1)) * proj2.Hm;
        let bd = Infinity;
        for (const q of pts) {
          const d = (q.hx - cx0) ** 2 + (q.hy - cy0) ** 2;
          if (d < bd) {
            bd = d;
            origin = q;
          }
        }
      }
      if (!origin) return null;

      let maxD = 1;
      for (const p of pts) {
        maxD = Math.max(maxD, Math.hypot(p.hx - origin.hx, p.hy - origin.hy));
      }
      const vT = new Float32Array(pts.length);
      for (const p of pts) {
        vT[p.idx] = (Math.hypot(p.hx - origin.hx, p.hy - origin.hy) / maxD) * W_SPREAD + p.g * W_JIT;
      }

      const vV = new Float32Array(pts.length);
      let vMax = 0;
      const ccx = W - origin.hx;
      const ccy = H - origin.hy;
      let cMax = 1;
      for (const p of pts) {
        cMax = Math.max(cMax, Math.hypot(p.hx - ccx, p.hy - ccy));
      }
      const meltStart = W_SPREAD + W_JIT + W_HOLD;
      for (const p of pts) {
        const rD = Math.hypot(p.hx - ccx, p.hy - ccy) / cMax;
        let v = (1 - rD) * W_SHRINK + p.g * 80 + p.n * 30 + Math.min(p.depth, 6) * MELT;
        v = Math.max(v, vT[p.idx] - meltStart + 450);
        vV[p.idx] = v;
        if (v > vMax) vMax = v;
      }

      const tpl: Array<{ p: MapPoint; lat: number; lon: number; rel: number }> = labelOrigin
        ? [{ p: origin, lat: la, lon: lo, rel: 0 }]
        : [];
      const planned = new Set([`${la},${lo}`]);
      const consider = (cla: number, clo: number, needBig: boolean) => {
        const key = `${cla},${clo}`;
        if (
          planned.has(key) ||
          (needBig && !BIG.has(key) && !D_ALWAYS.has(key)) ||
          Math.random() > D_KEEP
        ) {
          return;
        }
        planned.add(key);
        const q = cityDot(cla, clo);
        if (!q) return;
        tpl.push({ p: q, lat: cla, lon: clo, rel: vT[q.idx] + 100 + Math.random() * 200 });
      };
      for (const region of Object.keys(CITIES)) {
        for (const [cla, clo] of CITIES[region]) consider(cla, clo, true);
      }
      for (const [cla, clo] of D_EXTRA) consider(cla, clo, false);
      tpl.sort((a, b) => a.rel - b.rel);
      return { wT: vT, wV: vV, vMax, meltStart, tpl };
    };

    const startCycle = (now: number) => {
      keep = measureKeepZones();
      const vi = wIdx++ % ORIGINS.length;
      const variant = cycleCache[vi] ?? (cycleCache[vi] = buildVariant(vi));
      if (!variant) return;
      wT = variant.wT;
      wV = variant.wV;
      const hideAt = now + variant.meltStart;
      wv = { phase: 'run', t0: now, hideAt, end: hideAt + variant.vMax + 250 };
      plan = variant.tpl.map((x) => ({ p: x.p, lat: x.lat, lon: x.lon, at: now + x.rel }));
    };

    const waveTick = (now: number) => {
      if (!proj2) {
        if (!build()) return;
        waveReset();
      }
      if (!wv) waveReset();
      if (!wv) return;
      if (wv.phase === 'wait') {
        if (now >= wv.t0) startCycle(now);
        return;
      }
      while (plan.length && plan[0].at <= now) {
        const nextItem = plan.shift();
        if (nextItem) placeLabel(nextItem, now, wv.hideAt);
      }
      if (now >= wv.end) {
        wv = { phase: 'wait', t0: now + W_GAP };
        plan = [];
      }
    };

    const draw = (now: number) => {
      const empty = !reducedMotion && (!wv || wv.phase === 'wait') && !ANN.length && !dirty;
      if (empty && blankDrawn) return;
      blankDrawn = empty;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      if (reducedMotion) {
        const staticPath = new Path2D();
        for (const p of pts) {
          if (!p.kd) {
            staticPath.moveTo(p.x + R, p.y);
            staticPath.arc(p.x, p.y, R, 0, Math.PI * 2);
          }
        }
        ctx.fillStyle = palette.dot;
        ctx.fill(staticPath);
        return;
      }

      // Indonesia is always drawn, also before the first wave and in the gap between waves.
      const idnPath = new Path2D();
      for (const p of pts) {
        if (!p.idn || p.kd) continue;
        idnPath.moveTo(p.x + R, p.y);
        idnPath.arc(p.x, p.y, R, 0, Math.PI * 2);
      }
      ctx.fillStyle = palette.dot;
      ctx.fill(idnPath);

      if (wv && wv.phase === 'run' && wT && wV) {
        const t = now - wv.t0;
        if (!dirty && t >= W_SPREAD + W_JIT && now < wv.hideAt) {
          if (dotCacheKey !== wv.t0) {
            if (!dotCache) dotCache = document.createElement('canvas');
            dotCache.width = canvas.width;
            dotCache.height = canvas.height;
            const dc = dotCache.getContext('2d');
            if (dc) {
              dc.setTransform(dpr, 0, 0, dpr, 0, 0);
              const cachedPath = new Path2D();
              for (const p of pts) {
                cachedPath.moveTo(p.hx + R, p.hy);
                cachedPath.arc(p.hx, p.hy, R, 0, Math.PI * 2);
              }
              dc.fillStyle = palette.dot;
              dc.fill(cachedPath);
            }
            dotCacheKey = wv.t0;
          }
          if (dotCache) {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(dotCache, 0, 0);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          }
        } else {
          const framePath = new Path2D();
          for (const p of pts) {
            const tr = wT[p.idx];
            if (p.idn || t < tr || now > wv.hideAt + wV[p.idx]) continue;
            framePath.moveTo(p.x + R, p.y);
            framePath.arc(p.x, p.y, R, 0, Math.PI * 2);
          }
          ctx.fillStyle = palette.dot;
          ctx.fill(framePath);
        }
      }

      for (let i = ANN.length - 1; i >= 0; i--) {
        const a = ANN[i];
        const age = now - a.born;
        if (age > a.life + 1150) {
          ANN.splice(i, 1);
          continue;
        }
        if (age > a.life) continue;
        const fin = Math.min(1, age / 220);
        let idle = 1;
        if (age > 400 && a.life - age > 400) {
          if (!a.nb) a.nb = a.born + 900 + Math.random() * 2600;
          if (now > a.nb + 260) a.nb = now + 1400 + Math.random() * 3200;
          else if (now >= a.nb) idle = Math.floor((now - a.nb) / 65) % 2 ? 0.35 : 1;
        }
        const flick =
          idle *
          (age < 260 ? (Math.floor(age / 65) % 2 ? 0.35 : 1) : 1) *
          (a.life - age < 260 ? (Math.floor((a.life - age) / 65) % 2 ? 1 : 0.35) : 1);

        ctx.globalAlpha = fin * flick;
        ctx.fillStyle = palette.pinHalo;
        ctx.beginPath();
        ctx.arc(a.p.x, a.p.y, R + 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = palette.pin;
        ctx.beginPath();
        ctx.arc(a.p.x, a.p.y, R + 1.2, 0, Math.PI * 2);
        ctx.fill();

        const txt = formatCoord(a.lat, a.lon);
        ctx.font = MONO;
        const tw = ctx.measureText(txt).width + 10;
        drawTag(
          a.side > 0 ? Math.round(a.p.x) + 9 : Math.round(a.p.x) - 9 - Math.round(tw),
          Math.round(a.p.y) - 8,
          txt
        );
        ctx.globalAlpha = 1;
      }
    };

    const physics = (steps: number): boolean => {
      const reach = 60 * k;
      let moving = false;
      for (let s2 = 0; s2 < steps; s2++) {
        moving = false;
        for (const p of pts) {
          const dx = p.x - mouse.x;
          const dy = p.y - mouse.y;
          if (Math.abs(dx) < reach && Math.abs(dy) < reach) {
            const d = Math.hypot(dx, dy);
            if (d < reach && d > 0.01) {
              const f = (1 - d / reach) * 1.3 * k;
              p.vx += (dx / d) * f;
              p.vy += (dy / d) * f;
            }
          }
          if (p.vx !== 0 || p.vy !== 0 || p.x !== p.hx || p.y !== p.hy) {
            p.vx += (p.hx - p.x) * 0.045;
            p.vy += (p.hy - p.y) * 0.045;
            p.vx *= 0.84;
            p.vy *= 0.84;
            p.x += p.vx;
            p.y += p.vy;
            if (
              Math.abs(p.vx) + Math.abs(p.vy) < 0.004 &&
              Math.abs(p.hx - p.x) + Math.abs(p.hy - p.y) < 0.02
            ) {
              p.x = p.hx;
              p.y = p.hy;
              p.vx = 0;
              p.vy = 0;
            } else {
              moving = true;
            }
          }
        }
      }
      return moving;
    };

    const step = (now: number) => {
      if (disposed || document.hidden) {
        running = false;
        return;
      }
      const dt = last ? Math.min(100, now - last) : 16.7;
      last = now;
      if (dirty) dirty = physics(Math.max(1, Math.min(8, Math.round((dt / 16.7) * 2))));
      waveTick(now);
      if (dirty || now - lastDraw >= 33) {
        draw(now);
        lastDraw = now;
      }
      if (!dirty && wv && wv.phase === 'wait' && !ANN.length) {
        running = false;
        last = 0;
        window.clearTimeout(wakeTimer);
        wakeTimer = window.setTimeout(wake, Math.max(0, wv.t0 - performance.now()) + 20);
        return;
      }
      rafId = requestAnimationFrame(step);
    };

    const wake = () => {
      if (disposed) return;
      dirty = true;
      if (reducedMotion) {
        draw(performance.now());
        return;
      }
      if (!running && !document.hidden) {
        running = true;
        last = 0;
        rafId = requestAnimationFrame(step);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      mouse.x = e.clientX - r.left;
      mouse.y = e.clientY - r.top;
      wake();
    };

    const onPointerLeave = () => {
      mouse.x = -9999;
      mouse.y = -9999;
      wake();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (reducedMotion || performance.now() < 800 || e.button > 0) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.closest(
          'a, button, input, textarea, select, label, [role="dialog"], [data-map-keep]'
        )
      ) {
        return;
      }
      const r = canvas.getBoundingClientRect();
      const qx = e.clientX - r.left;
      const qy = e.clientY - r.top;
      const rad = H_GRID.S * 0.9 * k;
      for (const p of pts) {
        const dx = p.x - qx;
        const dy = p.y - qy;
        if (Math.abs(dx) > rad || Math.abs(dy) > rad) continue;
        const d = Math.hypot(dx, dy) || 1;
        const f = Math.max(0, 1 - d / rad) * 22 * k;
        p.vx += (dx / d) * f;
        p.vy += (dy / d) * f;
      }
      wake();
    };

    const refresh = () => {
      if (disposed) return;
      palette = readPalette();
      if (!build()) return;
      waveReset();
      draw(performance.now());
      wake();
    };

    const onVisibilityChange = () => {
      if (!document.hidden) wake();
    };

    const themeObserver = new MutationObserver(() => {
      palette = readPalette();
      dotCacheKey = -1;
      blankDrawn = false;
      draw(performance.now());
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class', 'data-theme'],
    });

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', refresh, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);

    refresh();

    return () => {
      disposed = true;
      running = false;
      cancelAnimationFrame(rafId);
      window.clearTimeout(wakeTimer);
      themeObserver.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', refresh);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      role="img"
      aria-label="Peta dunia LARAS"
      className="fixed inset-0 z-0 w-full h-full pointer-events-none block opacity-80 dark:opacity-75"
    />
  );
};
