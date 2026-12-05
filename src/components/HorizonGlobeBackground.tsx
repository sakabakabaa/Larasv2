import React, { useEffect, useRef, useState } from 'react';
import { Minus, Pause, Play, Plus, RotateCcw } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useMotionPreference } from '../context/MotionContext';

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

const CONFIG = {
  /** Compact bottom horizon dome that stays well within the content width. */
  topCrownRatio: 0.76,
  maxRadiusPx: 330,
  minRadiusPx: 190,
  focusDepthRatio: 0.24,

  initialLatDeg: -6.21,
  initialLonDeg: 106.85,

  angularSpeedDegPerSec: 2.0,
  ringStepDeg: 1.85,
  dotMinRadius: 1.0,
  dotMaxRadius: 1.45,
  minFrontZ: 0.04,

  blinkActiveFraction: 0.17,
  blinkCrimsonFraction: 0.12,
  blinkMinPeriodSec: 5.5,
  blinkMaxPeriodSec: 10.5,
  blinkPulseDurationSec: 3.8,
  blinkRadiusSwell: 0.42,

  hysteresisFactor: 0.9,
  pulseSpeed: 1.15,
};

const FOCUS_ELEVATION_RAD = Math.asin(1 - CONFIG.focusDepthRatio);

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface LandDot extends Vec3 {
  canBlink: boolean;
  blinkPeriodSec: number;
  blinkPhaseSec: number;
  isCrimson: boolean;
  isIvory: boolean;
  softDip: boolean;
}

interface NationDef {
  country: string;
  capital: string;
  iso2: string;
  flag: string;
  lat: number;
  lon: number;
}

interface NationPoint extends NationDef {
  vec: Vec3;
}

function latLonToVec3(latDeg: number, lonDeg: number): Vec3 {
  const phi = latDeg * DEG2RAD;
  const lam = lonDeg * DEG2RAD;
  const cosPhi = Math.cos(phi);
  return {
    x: cosPhi * Math.sin(lam),
    y: Math.sin(phi),
    z: cosPhi * Math.cos(lam),
  };
}

function vec3ToLatLon(v: Vec3): { lat: number; lon: number } {
  const clampedY = Math.max(-1, Math.min(1, v.y));
  return {
    lat: Math.asin(clampedY) * RAD2DEG,
    lon: Math.atan2(v.x, v.z) * RAD2DEG,
  };
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function dotVec3(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function slerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  const dot = Math.max(-1, Math.min(1, dotVec3(a, b)));
  if (dot > 0.9995) {
    return normalizeVec3({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
    });
  }
  const theta = Math.acos(dot);
  const sinTheta = Math.sin(theta);
  const w1 = Math.sin((1 - t) * theta) / sinTheta;
  const w2 = Math.sin(t * theta) / sinTheta;
  return {
    x: a.x * w1 + b.x * w2,
    y: a.y * w1 + b.y * w2,
    z: a.z * w1 + b.z * w2,
  };
}

function rotateVec3(v: Vec3, rotY: number, rotX: number): Vec3 {
  const cosY = Math.cos(rotY);
  const sinY = Math.sin(rotY);
  const x1 = v.x * cosY + v.z * sinY;
  const z1 = -v.x * sinY + v.z * cosY;
  const y1 = v.y;

  const cosX = Math.cos(rotX);
  const sinX = Math.sin(rotX);
  const y2 = y1 * cosX - z1 * sinX;
  const z2 = y1 * sinX + z1 * cosX;

  return { x: x1, y: y2, z: z2 };
}

function hashUnit(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453123;
  return s - Math.floor(s);
}

const WORLD_LAND_POLYGONS: Array<Array<[number, number]>> = [
  // North & Central America
  [[-166,60],[-164,66],[-156,71],[-141,70],[-128,70],[-112,68],[-95,68],[-82,63],[-78,53],[-66,60],[-56,52],[-60,46],[-67,45],[-70,41],[-75,36],[-81,31],[-80,25],[-82,25],[-84,30],[-90,29],[-97,26],[-97,19],[-90,21],[-87,21],[-88,16],[-83,15],[-83,10],[-78,8],[-80,7],[-85,10],[-92,14],[-105,19],[-110,24],[-114,31],[-117,32],[-122,37],[-124,43],[-125,49],[-131,55],[-138,59],[-148,60],[-156,57],[-162,55]],
  // Canadian Arctic, Greenland, Iceland, Cuba
  [[-85,73],[-68,70],[-62,64],[-72,62],[-80,66]],
  [[-52,60],[-42,60],[-32,68],[-18,77],[-25,82],[-45,83],[-62,81],[-70,76],[-56,70]],
  [[-24,64],[-19,66],[-13,65],[-15,63.5],[-22,63.5]],
  [[-84.9,21.8],[-82,23.2],[-77.5,21.5],[-74.2,20.2],[-77,19.8],[-81,22]],
  // South America
  [[-78,9],[-72,11],[-62,10],[-52,5],[-49,0],[-40,-3],[-35,-6],[-35,-10],[-39,-15],[-41,-22],[-48,-26],[-53,-34],[-58,-38],[-65,-42],[-66,-48],[-68,-54],[-73,-53],[-75,-46],[-73,-38],[-71,-30],[-70,-18],[-77,-12],[-81,-5],[-80,1]],
  // UK & Ireland
  [[-5.5,50.1],[-1.5,50.7],[1.7,52.5],[0,54.5],[-2,57.7],[-5.2,58.6],[-5.8,55.2],[-3.2,53.3],[-5.2,51.7]],
  [[-10.2,51.8],[-6.2,52.2],[-5.8,54.8],[-8.5,55.2],[-10,53.5]],
  // Continental Europe & Scandinavia
  [[-9.5,37],[-9,43],[-1.8,43.4],[-4.5,48.4],[2,51],[6,53.4],[8.5,54],[9,57],[11,54.5],[14,54],[19,54.8],[24,57],[28,60],[32,60],[38,55],[40,48],[38,45],[30,46],[28,41.5],[24,40.5],[23,37],[20,39.5],[18,42.5],[14,45.5],[13,44],[18,40.5],[15.5,38],[12,42],[9,44.4],[5,43.3],[3,42.4],[0,39],[-5.5,36]],
  [[5,59],[8,58],[11,59],[13,55.5],[18,59],[21,64],[25,65.5],[22,60.5],[28,60.5],[30,69],[25,71],[16,69],[11,64],[5.5,62]],
  // Africa & Madagascar
  [[-17,15],[-13,28],[-6,35.8],[3,36.8],[11,37],[11,33],[16,31],[25,31.8],[32.5,31.2],[35,26],[39,18],[43,12],[51,11.8],[45,2],[40,-5],[40.5,-15],[35,-24],[30,-31],[20,-34.8],[18,-33],[14.5,-22],[12,-12],[9,-2],[9,4],[2,6.2],[-8,4.5],[-15,11]],
  [[44,-25],[47,-25],[50,-15],[49.2,-12],[45,-16],[43.5,-21]],
  // Middle East & Mainland Asia
  [[26.5,39.5],[36,41.8],[44,40],[48,30],[56,26],[59.8,22.5],[53,16.5],[43.5,12.6],[39,21.5],[34.5,29.5],[35.5,36],[27,36.8]],
  [[38,45],[40,55],[32,60],[40,66],[60,70],[75,73],[104,77],[135,72],[170,69],[178,65],[164,59],[156,51],[141,53],[135,44],[129,35],[126,38],[122,40],[120,35],[122,31],[119,25],[114,22.2],[108,21.5],[109,12],[105,9],[101,13.5],[103.8,1.3],[100,6],[98,16],[92,21],[88,22],[80,14],[77.5,8],[73,19],[68,24],[61,25],[50,29.5],[48,37],[44,40]],
  // Sri Lanka, Taiwan, Japan, Philippines
  [[79.8,9.5],[81.8,7.5],[80.6,5.9],[79.7,7.5]],
  [[120.2,22.5],[121.8,25.2],[121.6,22.8]],
  [[130,31.5],[131.5,34],[136,34.5],[140.5,35.5],[141.8,41],[145.5,43.5],[141.5,45.2],[139.5,40],[136.5,37],[131,34.5]],
  [[120,14],[120.5,18.5],[122.5,18],[124,13],[122,12.5]],
  [[122,7],[124,8.5],[126.4,9.5],[126.2,6.2],[123.5,6.5]],
  // Indonesia
  [[95.3,5.5],[99,3.5],[103.5,0],[105.8,-5.8],[103.8,-5.2],[100,-1],[96.5,3.5]],
  [[105.5,-6.2],[109,-6.8],[114.4,-7.8],[114.2,-8.6],[110,-8],[106,-7]],
  [[109,1.5],[114.5,4.5],[118.5,6.5],[118.5,1.5],[116.5,-3.5],[111.5,-3.2],[109.5,-1]],
  [[119,-5.5],[120.5,-2.5],[122,-4.5],[123,-3.5],[121.5,-1],[125,1.5],[121,1],[119.2,-1]],
  [[131,-1.5],[135,-2],[141,-2.6],[147,-6],[150.5,-10],[147,-9.8],[141,-8.5],[137,-5],[132.5,-3]],
  // Australia, Tasmania, New Zealand
  [[114,-22],[122,-18],[130,-12],[136,-12],[137,-15],[142.5,-11],[146,-18],[153.5,-26],[150,-37],[141,-38.5],[135,-34],[129,-31.8],[115,-34],[113.5,-26]],
  [[144.8,-41],[148.2,-41],[147.2,-43.5],[145.5,-42.8]],
  [[173,-35],[178,-37.8],[175.5,-41.4],[174,-39]],
  [[171,-41.5],[174,-42],[170.5,-46],[167,-46],[168.5,-43.5]],
];

const NATIONS: NationDef[] = [
  { country: 'Indonesia', capital: 'Jakarta', iso2: 'id', flag: '🇮🇩', lat: -6.21, lon: 106.85 },
  { country: 'Singapore', capital: 'Singapore', iso2: 'sg', flag: '🇸🇬', lat: 1.35, lon: 103.82 },
  { country: 'Malaysia', capital: 'Kuala Lumpur', iso2: 'my', flag: '🇲🇾', lat: 3.14, lon: 101.69 },
  { country: 'Thailand', capital: 'Bangkok', iso2: 'th', flag: '🇹🇭', lat: 13.76, lon: 100.5 },
  { country: 'Vietnam', capital: 'Hanoi', iso2: 'vn', flag: '🇻🇳', lat: 21.03, lon: 105.85 },
  { country: 'Philippines', capital: 'Manila', iso2: 'ph', flag: '🇵🇭', lat: 14.6, lon: 120.98 },
  { country: 'Cambodia', capital: 'Phnom Penh', iso2: 'kh', flag: '🇰🇭', lat: 11.56, lon: 104.92 },
  { country: 'Myanmar', capital: 'Naypyidaw', iso2: 'mm', flag: '🇲🇲', lat: 19.76, lon: 96.07 },
  { country: 'Laos', capital: 'Vientiane', iso2: 'la', flag: '🇱🇦', lat: 17.97, lon: 102.63 },
  { country: 'Brunei', capital: 'Bandar Seri Begawan', iso2: 'bn', flag: '🇧🇳', lat: 4.9, lon: 114.94 },
  { country: 'Japan', capital: 'Tokyo', iso2: 'jp', flag: '🇯🇵', lat: 35.68, lon: 139.65 },
  { country: 'South Korea', capital: 'Seoul', iso2: 'kr', flag: '🇰🇷', lat: 37.57, lon: 126.98 },
  { country: 'China', capital: 'Beijing', iso2: 'cn', flag: '🇨🇳', lat: 39.9, lon: 116.41 },
  { country: 'Taiwan', capital: 'Taipei', iso2: 'tw', flag: '🇹🇼', lat: 25.03, lon: 121.57 },
  { country: 'Mongolia', capital: 'Ulaanbaatar', iso2: 'mn', flag: '🇲🇳', lat: 47.89, lon: 106.91 },
  { country: 'India', capital: 'New Delhi', iso2: 'in', flag: '🇮🇳', lat: 28.61, lon: 77.21 },
  { country: 'Pakistan', capital: 'Islamabad', iso2: 'pk', flag: '🇵🇰', lat: 33.68, lon: 73.05 },
  { country: 'Bangladesh', capital: 'Dhaka', iso2: 'bd', flag: '🇧🇩', lat: 23.81, lon: 90.41 },
  { country: 'Sri Lanka', capital: 'Colombo', iso2: 'lk', flag: '🇱🇰', lat: 6.93, lon: 79.86 },
  { country: 'Nepal', capital: 'Kathmandu', iso2: 'np', flag: '🇳🇵', lat: 27.72, lon: 85.32 },
  { country: 'Kazakhstan', capital: 'Astana', iso2: 'kz', flag: '🇰🇿', lat: 51.16, lon: 71.47 },
  { country: 'Uzbekistan', capital: 'Tashkent', iso2: 'uz', flag: '🇺🇿', lat: 41.3, lon: 69.24 },
  { country: 'UAE', capital: 'Abu Dhabi', iso2: 'ae', flag: '🇦🇪', lat: 24.45, lon: 54.38 },
  { country: 'Saudi Arabia', capital: 'Riyadh', iso2: 'sa', flag: '🇸🇦', lat: 24.71, lon: 46.68 },
  { country: 'Qatar', capital: 'Doha', iso2: 'qa', flag: '🇶🇦', lat: 25.29, lon: 51.53 },
  { country: 'Turkey', capital: 'Ankara', iso2: 'tr', flag: '🇹🇷', lat: 39.93, lon: 32.86 },
  { country: 'Iran', capital: 'Tehran', iso2: 'ir', flag: '🇮🇷', lat: 35.69, lon: 51.39 },
  { country: 'Iraq', capital: 'Baghdad', iso2: 'iq', flag: '🇮🇶', lat: 33.31, lon: 44.37 },
  { country: 'Jordan', capital: 'Amman', iso2: 'jo', flag: '🇯🇴', lat: 31.95, lon: 35.93 },
  { country: 'Oman', capital: 'Muscat', iso2: 'om', flag: '🇴🇲', lat: 23.59, lon: 58.38 },
  { country: 'Germany', capital: 'Berlin', iso2: 'de', flag: '🇩🇪', lat: 52.52, lon: 13.41 },
  { country: 'Austria', capital: 'Vienna', iso2: 'at', flag: '🇦🇹', lat: 48.21, lon: 16.37 },
  { country: 'Switzerland', capital: 'Bern', iso2: 'ch', flag: '🇨🇭', lat: 46.95, lon: 7.45 },
  { country: 'France', capital: 'Paris', iso2: 'fr', flag: '🇫🇷', lat: 48.86, lon: 2.35 },
  { country: 'United Kingdom', capital: 'London', iso2: 'gb', flag: '🇬🇧', lat: 51.51, lon: -0.13 },
  { country: 'Ireland', capital: 'Dublin', iso2: 'ie', flag: '🇮🇪', lat: 53.35, lon: -6.26 },
  { country: 'Netherlands', capital: 'Amsterdam', iso2: 'nl', flag: '🇳🇱', lat: 52.37, lon: 4.9 },
  { country: 'Belgium', capital: 'Brussels', iso2: 'be', flag: '🇧🇪', lat: 50.85, lon: 4.35 },
  { country: 'Spain', capital: 'Madrid', iso2: 'es', flag: '🇪🇸', lat: 40.42, lon: -3.7 },
  { country: 'Portugal', capital: 'Lisbon', iso2: 'pt', flag: '🇵🇹', lat: 38.72, lon: -9.14 },
  { country: 'Italy', capital: 'Rome', iso2: 'it', flag: '🇮🇹', lat: 41.9, lon: 12.5 },
  { country: 'Poland', capital: 'Warsaw', iso2: 'pl', flag: '🇵🇱', lat: 52.23, lon: 21.01 },
  { country: 'Czechia', capital: 'Prague', iso2: 'cz', flag: '🇨🇿', lat: 50.08, lon: 14.44 },
  { country: 'Hungary', capital: 'Budapest', iso2: 'hu', flag: '🇭🇺', lat: 47.5, lon: 19.04 },
  { country: 'Sweden', capital: 'Stockholm', iso2: 'se', flag: '🇸🇪', lat: 59.33, lon: 18.07 },
  { country: 'Norway', capital: 'Oslo', iso2: 'no', flag: '🇳🇴', lat: 59.91, lon: 10.75 },
  { country: 'Denmark', capital: 'Copenhagen', iso2: 'dk', flag: '🇩🇰', lat: 55.68, lon: 12.57 },
  { country: 'Finland', capital: 'Helsinki', iso2: 'fi', flag: '🇫🇮', lat: 60.17, lon: 24.94 },
  { country: 'Iceland', capital: 'Reykjavik', iso2: 'is', flag: '🇮🇸', lat: 64.15, lon: -21.94 },
  { country: 'Greece', capital: 'Athens', iso2: 'gr', flag: '🇬🇷', lat: 37.98, lon: 23.73 },
  { country: 'Romania', capital: 'Bucharest', iso2: 'ro', flag: '🇷🇴', lat: 44.43, lon: 26.1 },
  { country: 'Ukraine', capital: 'Kyiv', iso2: 'ua', flag: '🇺🇦', lat: 50.45, lon: 30.52 },
  { country: 'Russia', capital: 'Moscow', iso2: 'ru', flag: '🇷🇺', lat: 55.76, lon: 37.62 },
  { country: 'Croatia', capital: 'Zagreb', iso2: 'hr', flag: '🇭🇷', lat: 45.82, lon: 15.98 },
  { country: 'Serbia', capital: 'Belgrade', iso2: 'rs', flag: '🇷🇸', lat: 44.79, lon: 20.45 },
  { country: 'Egypt', capital: 'Cairo', iso2: 'eg', flag: '🇪🇬', lat: 30.04, lon: 31.24 },
  { country: 'Morocco', capital: 'Rabat', iso2: 'ma', flag: '🇲🇦', lat: 34.02, lon: -6.84 },
  { country: 'Algeria', capital: 'Algiers', iso2: 'dz', flag: '🇩🇿', lat: 36.75, lon: 3.06 },
  { country: 'Tunisia', capital: 'Tunis', iso2: 'tn', flag: '🇹🇳', lat: 36.81, lon: 10.18 },
  { country: 'Nigeria', capital: 'Abuja', iso2: 'ng', flag: '🇳🇬', lat: 9.08, lon: 7.4 },
  { country: 'Ghana', capital: 'Accra', iso2: 'gh', flag: '🇬🇭', lat: 5.6, lon: -0.19 },
  { country: 'Senegal', capital: 'Dakar', iso2: 'sn', flag: '🇸🇳', lat: 14.72, lon: -17.47 },
  { country: 'Kenya', capital: 'Nairobi', iso2: 'ke', flag: '🇰🇪', lat: -1.29, lon: 36.82 },
  { country: 'Ethiopia', capital: 'Addis Ababa', iso2: 'et', flag: '🇪🇹', lat: 9.03, lon: 38.74 },
  { country: 'Tanzania', capital: 'Dodoma', iso2: 'tz', flag: '🇹🇿', lat: -6.16, lon: 35.75 },
  { country: 'South Africa', capital: 'Pretoria', iso2: 'za', flag: '🇿🇦', lat: -25.75, lon: 28.23 },
  { country: 'Angola', capital: 'Luanda', iso2: 'ao', flag: '🇦🇴', lat: -8.84, lon: 13.23 },
  { country: 'Madagascar', capital: 'Antananarivo', iso2: 'mg', flag: '🇲🇬', lat: -18.88, lon: 47.51 },
  { country: 'United States', capital: 'Washington, D.C.', iso2: 'us', flag: '🇺🇸', lat: 38.91, lon: -77.04 },
  { country: 'Canada', capital: 'Ottawa', iso2: 'ca', flag: '🇨🇦', lat: 45.42, lon: -75.7 },
  { country: 'Mexico', capital: 'Mexico City', iso2: 'mx', flag: '🇲🇽', lat: 19.43, lon: -99.13 },
  { country: 'Cuba', capital: 'Havana', iso2: 'cu', flag: '🇨🇺', lat: 23.11, lon: -82.37 },
  { country: 'Guatemala', capital: 'Guatemala City', iso2: 'gt', flag: '🇬🇹', lat: 14.63, lon: -90.51 },
  { country: 'Costa Rica', capital: 'San José', iso2: 'cr', flag: '🇨🇷', lat: 9.93, lon: -84.09 },
  { country: 'Panama', capital: 'Panama City', iso2: 'pa', flag: '🇵🇦', lat: 8.98, lon: -79.52 },
  { country: 'Dominican Republic', capital: 'Santo Domingo', iso2: 'do', flag: '🇩🇴', lat: 18.49, lon: -69.93 },
  { country: 'Brazil', capital: 'Brasília', iso2: 'br', flag: '🇧🇷', lat: -15.79, lon: -47.88 },
  { country: 'Argentina', capital: 'Buenos Aires', iso2: 'ar', flag: '🇦🇷', lat: -34.6, lon: -58.38 },
  { country: 'Chile', capital: 'Santiago', iso2: 'cl', flag: '🇨🇱', lat: -33.45, lon: -70.67 },
  { country: 'Colombia', capital: 'Bogotá', iso2: 'co', flag: '🇨🇴', lat: 4.71, lon: -74.07 },
  { country: 'Peru', capital: 'Lima', iso2: 'pe', flag: '🇵🇪', lat: -12.05, lon: -77.04 },
  { country: 'Ecuador', capital: 'Quito', iso2: 'ec', flag: '🇪🇨', lat: -0.18, lon: -78.47 },
  { country: 'Uruguay', capital: 'Montevideo', iso2: 'uy', flag: '🇺🇾', lat: -34.9, lon: -56.16 },
  { country: 'Bolivia', capital: 'La Paz', iso2: 'bo', flag: '🇧🇴', lat: -16.5, lon: -68.12 },
  { country: 'Venezuela', capital: 'Caracas', iso2: 've', flag: '🇻🇪', lat: 10.48, lon: -66.9 },
  { country: 'Australia', capital: 'Canberra', iso2: 'au', flag: '🇦🇺', lat: -35.28, lon: 149.13 },
  { country: 'New Zealand', capital: 'Wellington', iso2: 'nz', flag: '🇳🇿', lat: -41.29, lon: 174.78 },
  { country: 'Papua New Guinea', capital: 'Port Moresby', iso2: 'pg', flag: '🇵🇬', lat: -9.44, lon: 147.18 },
];

const ORBIT_WAYPOINTS: Array<[number, number]> = [
  [-6.21, 106.85],   // Jakarta
  [1.35, 103.82],    // Singapore
  [13.76, 100.5],    // Bangkok
  [28.61, 77.21],    // New Delhi
  [25.2, 55.27],     // Dubai
  [41.01, 28.98],    // Istanbul
  [52.52, 13.41],    // Berlin
  [48.86, 2.35],     // Paris
  [51.51, -0.13],    // London
  [40.42, -3.7],     // Madrid
  [64.15, -21.94],   // Reykjavik
  [40.71, -74.01],   // New York
  [19.43, -99.13],   // Mexico City
  [4.71, -74.07],    // Bogotá
  [-23.55, -46.63],  // São Paulo
  [-34.6, -58.38],   // Buenos Aires
  [-33.92, 18.42],   // Cape Town
  [-1.29, 36.82],    // Nairobi
  [30.04, 31.24],    // Cairo
  [24.71, 46.68],    // Riyadh
  [19.08, 72.88],    // Mumbai
  [39.9, 116.41],    // Beijing
  [37.57, 126.98],   // Seoul
  [35.68, 139.65],   // Tokyo
  [14.6, 120.98],    // Manila
  [-33.87, 151.21],  // Sydney
];

// Precompute immutable geometry once per module load
const NATION_POINTS: NationPoint[] = NATIONS.map((n) => ({
  ...n,
  vec: latLonToVec3(n.lat, n.lon),
}));

const ORBIT_TRACK = (() => {
  const waypoints = ORBIT_WAYPOINTS.map(([lat, lon]) => latLonToVec3(lat, lon));
  const n = waypoints.length;
  const denseVecs: Vec3[] = [];
  const samplesPerLeg = 22;

  for (let i = 0; i < n; i++) {
    const prev = waypoints[(i - 1 + n) % n];
    const curr = waypoints[i];
    const next = waypoints[(i + 1) % n];

    const inMid = slerpVec3(prev, curr, 0.82);
    const outMid = slerpVec3(curr, next, 0.18);
    const nextInMid = slerpVec3(curr, next, 0.82);

    for (let s = 0; s < 8; s++) {
      const u = s / 8;
      const a = slerpVec3(inMid, curr, u);
      const b = slerpVec3(curr, outMid, u);
      denseVecs.push(slerpVec3(a, b, u));
    }

    for (let s = 0; s < samplesPerLeg; s++) {
      const u = s / samplesPerLeg;
      denseVecs.push(slerpVec3(outMid, nextInMid, u));
    }
  }

  const cumDeg = [0];
  let totalDeg = 0;
  for (let i = 1; i <= denseVecs.length; i++) {
    const a = denseVecs[i - 1];
    const b = denseVecs[i % denseVecs.length];
    const angleDeg = Math.acos(Math.max(-1, Math.min(1, dotVec3(a, b)))) * RAD2DEG;
    totalDeg += angleDeg;
    cumDeg.push(totalDeg);
  }

  return { vecs: denseVecs, cumDeg, totalDeg };
})();

const ORBIT_ISO_SEQUENCE: string[] = ORBIT_WAYPOINTS.map((wp) => {
  const wpVec = latLonToVec3(wp[0], wp[1]);
  let bestDot = -2;
  let bestIso = 'id';
  for (let i = 0; i < NATION_POINTS.length; i++) {
    const d = dotVec3(wpVec, NATION_POINTS[i].vec);
    if (d > bestDot) {
      bestDot = d;
      bestIso = NATION_POINTS[i].iso2;
    }
  }
  return bestIso;
});

function sampleOrbitAtDeg(deg: number): { lat: number; lon: number } {
  const wrapped =
    ((deg % ORBIT_TRACK.totalDeg) + ORBIT_TRACK.totalDeg) % ORBIT_TRACK.totalDeg;
  const cum = ORBIT_TRACK.cumDeg;
  let lo = 0;
  let hi = cum.length - 2;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= wrapped) lo = mid + 1;
    else hi = mid - 1;
  }
  const idx = Math.max(0, lo - 1);
  const segLen = cum[idx + 1] - cum[idx] || 1;
  const t = (wrapped - cum[idx]) / segLen;
  const a = ORBIT_TRACK.vecs[idx];
  const b = ORBIT_TRACK.vecs[(idx + 1) % ORBIT_TRACK.vecs.length];
  return vec3ToLatLon(slerpVec3(a, b, t));
}

function findNearestOrbitDeg(latDeg: number, lonDeg: number): number {
  const target = latLonToVec3(latDeg, lonDeg);
  let bestDot = -2;
  let bestIdx = 0;
  for (let i = 0; i < ORBIT_TRACK.vecs.length; i++) {
    const d = dotVec3(target, ORBIT_TRACK.vecs[i]);
    if (d > bestDot) {
      bestDot = d;
      bestIdx = i;
    }
  }
  return ORBIT_TRACK.cumDeg[bestIdx];
}

let cachedLandDots: LandDot[] | null = null;
function getLandDots(): LandDot[] {
  if (cachedLandDots) return cachedLandDots;
  const maskW = 512;
  const maskH = 256;
  const off = document.createElement('canvas');
  off.width = maskW;
  off.height = maskH;
  const octx = off.getContext('2d');
  if (!octx) return [];

  octx.fillStyle = '#000000';
  octx.fillRect(0, 0, maskW, maskH);
  octx.fillStyle = '#ffffff';
  for (const poly of WORLD_LAND_POLYGONS) {
    if (poly.length < 3) continue;
    octx.beginPath();
    for (let i = 0; i < poly.length; i++) {
      const x = ((poly[i][0] + 180) / 360) * maskW;
      const y = ((90 - poly[i][1]) / 180) * maskH;
      if (i === 0) octx.moveTo(x, y);
      else octx.lineTo(x, y);
    }
    octx.closePath();
    octx.fill();
  }

  const data = octx.getImageData(0, 0, maskW, maskH).data;
  const isLand = (lat: number, lon: number) => {
    const x = Math.max(0, Math.min(maskW - 1, Math.floor(((lon + 180) / 360) * maskW)));
    const y = Math.max(0, Math.min(maskH - 1, Math.floor(((90 - lat) / 180) * maskH)));
    return data[(y * maskW + x) * 4] > 128;
  };

  const dots: LandDot[] = [];
  const step = CONFIG.ringStepDeg;
  let idx = 0;

  for (let lat = -80; lat <= 80; lat += step) {
    const cosLat = Math.cos(lat * DEG2RAD);
    if (cosLat < 0.08) continue;
    const lonStep = step / cosLat;
    const count = Math.max(1, Math.round(360 / lonStep));
    const exactLonStep = 360 / count;

    for (let i = 0; i < count; i++) {
      const lon = -180 + (i + 0.5) * exactLonStep;
      if (isLand(lat, lon)) {
        const v = latLonToVec3(lat, lon);
        const h1 = hashUnit(idx * 1.31 + lat * 0.17 + lon * 0.11);
        const h2 = hashUnit(idx * 2.17 + lat * 0.29 - lon * 0.13);
        const h3 = hashUnit(idx * 3.07 - lat * 0.19 + lon * 0.23);
        const h4 = hashUnit(idx * 4.43 + lat * 0.37 + lon * 0.41);

        const canBlink = h1 < CONFIG.blinkActiveFraction;
        const blinkPeriodSec =
          CONFIG.blinkMinPeriodSec +
          h2 * (CONFIG.blinkMaxPeriodSec - CONFIG.blinkMinPeriodSec);
        const isCrimson = canBlink && h4 < CONFIG.blinkCrimsonFraction;

        dots.push({
          x: v.x,
          y: v.y,
          z: v.z,
          canBlink,
          blinkPeriodSec,
          blinkPhaseSec: h3 * blinkPeriodSec,
          isCrimson,
          isIvory: canBlink && !isCrimson && h4 > 0.56,
          softDip: h4 > 0.72,
        });
        idx++;
      }
    }
  }
  cachedLandDots = dots;
  return dots;
}

const flagCache = new Map<string, Promise<string | null>>();

function preloadFlag(iso: string): Promise<string | null> {
  const key = String(iso || '').toLowerCase();
  if (!key) return Promise.resolve(null);
  const existing = flagCache.get(key);
  if (existing) return existing;

  const url = `https://flagcdn.com/w40/${key}.png`;
  const promise = new Promise<string | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = url;
    const done = (ok: boolean) => resolve(ok ? url : null);
    if (typeof img.decode === 'function') {
      img.decode().then(
        () => done(true),
        () => done(false)
      );
    } else {
      img.onload = () => done(true);
      img.onerror = () => done(false);
    }
  });

  flagCache.set(key, promise);
  return promise;
}

function prewarmUpcomingOrbitFlags(nationObj: NationPoint) {
  const total = ORBIT_ISO_SEQUENCE.length;
  if (!total) return;
  let startIdx = ORBIT_ISO_SEQUENCE.indexOf(nationObj.iso2);
  if (startIdx === -1) {
    let bestDot = -2;
    for (let i = 0; i < ORBIT_WAYPOINTS.length; i++) {
      const wpVec = latLonToVec3(ORBIT_WAYPOINTS[i][0], ORBIT_WAYPOINTS[i][1]);
      const d = dotVec3(nationObj.vec, wpVec);
      if (d > bestDot) {
        bestDot = d;
        startIdx = i;
      }
    }
  }
  for (let offset = 1; offset <= 3; offset++) {
    const nextIso = ORBIT_ISO_SEQUENCE[(startIdx + offset) % total];
    void preloadFlag(nextIso);
  }
}

function getPalette(isDark: boolean) {
  if (isDark) {
    return {
      globeFill: '#151921',
      globeRim: 'rgba(238, 242, 247, 0.11)',
      globeGlow: 'rgba(240, 113, 104, 0.085)',
      globeShadow: 'rgba(0, 0, 0, 0.52)',
      dotRGB: '158, 170, 188',
      brandDotRGB: '240, 113, 104',
      lampInkRGB: '238, 242, 247',
      lampWarmRGB: '255, 216, 155',
      lampIvoryRGB: '255, 242, 214',
      pinCore: '#eef2f7',
      pinRing: 'rgba(238, 242, 247, 0.24)',
      pinHalo: 'rgba(21, 25, 33, 0.96)',
      brandAction: '#c9342b',
    };
  }
  return {
    globeFill: '#ffffff',
    globeRim: 'rgba(20, 24, 31, 0.085)',
    globeGlow: 'rgba(179, 38, 30, 0.06)',
    globeShadow: 'rgba(20, 24, 31, 0.075)',
    dotRGB: '108, 118, 134',
    brandDotRGB: '179, 38, 30',
    lampInkRGB: '36, 44, 58',
    lampWarmRGB: '255, 216, 155',
    lampIvoryRGB: '255, 242, 214',
    pinCore: '#14181f',
    pinRing: 'rgba(20, 24, 31, 0.18)',
    pinHalo: 'rgba(255, 255, 255, 0.96)',
    brandAction: '#b3261e',
  };
}

/**
 * Subtle horizon globe backdrop anchored to the bottom of the main content column
 * (used on Courses and Tugas). Uses sticky zero-height framing so it centers
 * automatically against the desktop sidebar and never blocks clicks or scroll.
 */
export const HorizonGlobeBackground: React.FC = () => {
  const { isDark } = useTheme();
  const { reducedMotion } = useMotionPreference();

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const flagCircleRef = useRef<HTMLSpanElement | null>(null);
  const flagImgRef = useRef<HTMLImageElement | null>(null);
  const flagFallbackRef = useRef<HTMLSpanElement | null>(null);
  const countryRef = useRef<HTMLSpanElement | null>(null);
  const capitalRef = useRef<HTMLSpanElement | null>(null);

  const [isPaused, setIsPaused] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const isPausedRef = useRef(isPaused);
  const zoomTargetRef = useRef(zoomScale);
  isPausedRef.current = isPaused;
  zoomTargetRef.current = zoomScale;

  const controlActionsRef = useRef<{
    reset: () => void;
  }>({ reset: () => {} });

  const isDarkRef = useRef(isDark);
  const reducedMotionRef = useRef(reducedMotion);
  isDarkRef.current = isDark;
  reducedMotionRef.current = reducedMotion;

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const landDots = getLandDots();
    void preloadFlag('id');

    let rafId = 0;
    let activeSwapId = 0;
    let disposed = false;

    const state = {
      width: container.clientWidth || window.innerWidth || 1280,
      height: container.clientHeight || window.innerHeight || 720,
      dpr: Math.min(window.devicePixelRatio || 1, 2),
      centerX: (container.clientWidth || 1280) / 2,
      centerY: 1200,
      topOfGlobe: (container.clientHeight || 720) * CONFIG.topCrownRatio,
      baseRadius: 600,
      radius: 600,
      zoom: 1,
      focusLatDeg: CONFIG.initialLatDeg,
      focusLonDeg: CONFIG.initialLonDeg,
      orbitAngleDeg: findNearestOrbitDeg(CONFIG.initialLatDeg, CONFIG.initialLonDeg),
      isDragging: false,
      dragPointerId: -1,
      dragStartX: 0,
      dragStartY: 0,
      dragMoved: false,
      lastPointerX: 0,
      lastPointerY: 0,
      velLonDegPerSec: 0,
      velLatDegPerSec: 0,
      manualIdleSec: 0,
      isManualMode: false,
      flyToLatDeg: null as number | null,
      flyToLonDeg: null as number | null,
      lastVisiblePins: [] as Array<{ nation: NationPoint; sx: number; sy: number }>,
      blinkTime: 0,
      pulsePhase: 0,
      activeNation: null as NationPoint | null,
      lastFrameTime: performance.now(),
    };

    const updateGeometryForZoom = () => {
      state.radius = state.baseRadius * state.zoom;
      state.topOfGlobe = state.height * (CONFIG.topCrownRatio - (state.zoom - 1) * 0.14);
      state.centerX = state.width / 2;
      state.centerY = state.topOfGlobe + state.radius;
    };

    const resize = () => {
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      state.width = w;
      state.height = h;
      state.dpr = Math.min(window.devicePixelRatio || 1, 2);
      state.baseRadius = Math.max(
        CONFIG.minRadiusPx,
        Math.min(w * 0.34, h * 0.48, CONFIG.maxRadiusPx)
      );
      updateGeometryForZoom();

      canvas.width = Math.round(w * state.dpr);
      canvas.height = Math.round(h * state.dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    };

    const applyNationContent = (nationObj: NationPoint, readyUrl: string | null) => {
      if (
        !flagFallbackRef.current ||
        !flagImgRef.current ||
        !flagCircleRef.current ||
        !countryRef.current ||
        !capitalRef.current
      ) {
        return;
      }
      flagFallbackRef.current.textContent = nationObj.flag;
      flagImgRef.current.alt = `${nationObj.country} flag`;
      if (readyUrl) {
        flagImgRef.current.src = readyUrl;
        flagImgRef.current.style.display = 'block';
        flagFallbackRef.current.style.display = 'none';
      } else {
        flagImgRef.current.removeAttribute('src');
        flagImgRef.current.style.display = 'none';
        flagFallbackRef.current.style.display = 'inline-flex';
      }
      countryRef.current.textContent = nationObj.country;
      capitalRef.current.textContent = nationObj.capital;
    };

    const updatePill = async (nationObj: NationPoint | null) => {
      if (state.activeNation === nationObj) return;
      state.activeNation = nationObj;
      const mySwapId = ++activeSwapId;
      const tooltipEl = tooltipRef.current;
      if (!tooltipEl) return;

      if (!nationObj) {
        tooltipEl.style.opacity = '0';
        return;
      }

      prewarmUpcomingOrbitFlags(nationObj);
      const wasVisible = tooltipEl.style.opacity === '1';
      tooltipEl.style.opacity = '0';

      const fadeOutPromise = wasVisible
        ? new Promise<void>((resolve) => window.setTimeout(resolve, 220))
        : Promise.resolve();

      const flagReadyPromise = Promise.race([
        preloadFlag(nationObj.iso2),
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 600)),
      ]);

      const [, readyUrl] = await Promise.all([fadeOutPromise, flagReadyPromise]);
      if (disposed || mySwapId !== activeSwapId) return;

      applyNationContent(nationObj, readyUrl);
      requestAnimationFrame(() => {
        if (disposed || mySwapId !== activeSwapId || !tooltipRef.current) return;
        tooltipRef.current.style.opacity = '1';
      });
    };

    const positionTooltipAbovePin = (pinX: number, pinY: number) => {
      const tooltipEl = tooltipRef.current;
      if (!tooltipEl) return;
      const w = tooltipEl.offsetWidth || 160;
      const h = tooltipEl.offsetHeight || 32;
      const gap = 14;
      const tx = Math.max(12, Math.min(state.width - w - 12, pinX - w / 2));
      const ty = Math.max(12, pinY - h - gap);
      tooltipEl.style.transform = `translate3d(${Math.round(tx)}px, ${Math.round(ty)}px, 0)`;
    };

    const drawFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - state.lastFrameTime) / 1000));
      state.lastFrameTime = now;

      const reduced = reducedMotionRef.current;
      const dark = isDarkRef.current;
      const palette = getPalette(dark);

      const targetZoom = zoomTargetRef.current;
      if (Math.abs(state.zoom - targetZoom) > 0.001) {
        state.zoom += (targetZoom - state.zoom) * Math.min(1, dt * 8);
        updateGeometryForZoom();
      }

      if (!reduced) {
        state.pulsePhase = (state.pulsePhase + dt * CONFIG.pulseSpeed) % (Math.PI * 2);
        state.blinkTime += dt;
      }

      if (state.flyToLatDeg !== null && state.flyToLonDeg !== null) {
        const ease = Math.min(1, dt * 6);
        const dLon = ((state.flyToLonDeg - state.focusLonDeg + 540) % 360) - 180;
        const dLat = state.flyToLatDeg - state.focusLatDeg;
        if (Math.abs(dLon) < 0.15 && Math.abs(dLat) < 0.15) {
          state.focusLonDeg = state.flyToLonDeg;
          state.focusLatDeg = state.flyToLatDeg;
          state.flyToLatDeg = null;
          state.flyToLonDeg = null;
        } else {
          state.focusLonDeg = ((state.focusLonDeg + dLon * ease + 540) % 360) - 180;
          state.focusLatDeg = Math.max(-62, Math.min(65, state.focusLatDeg + dLat * ease));
        }
      } else if (state.isDragging) {
        state.manualIdleSec = 0;
      } else if (state.isManualMode) {
        if (Math.abs(state.velLonDegPerSec) > 0.05 || Math.abs(state.velLatDegPerSec) > 0.05) {
          state.focusLonDeg = ((state.focusLonDeg + state.velLonDegPerSec * dt + 540) % 360) - 180;
          state.focusLatDeg = Math.max(-62, Math.min(65, state.focusLatDeg + state.velLatDegPerSec * dt));
          const damping = Math.exp(-4.5 * dt);
          state.velLonDegPerSec *= damping;
          state.velLatDegPerSec *= damping;
        } else {
          state.velLonDegPerSec = 0;
          state.velLatDegPerSec = 0;
          if (!isPausedRef.current && !reduced) {
            state.manualIdleSec += dt;
            if (state.manualIdleSec >= 4.5) {
              state.orbitAngleDeg = findNearestOrbitDeg(state.focusLatDeg, state.focusLonDeg);
              state.isManualMode = false;
            }
          }
        }
      } else if (!reduced && !isPausedRef.current) {
        state.orbitAngleDeg =
          (state.orbitAngleDeg + CONFIG.angularSpeedDegPerSec * dt) % ORBIT_TRACK.totalDeg;
        const target = sampleOrbitAtDeg(state.orbitAngleDeg);
        state.focusLatDeg = target.lat;
        state.focusLonDeg = target.lon;
      }

      const rotY = -state.focusLonDeg * DEG2RAD;
      const rotX = state.focusLatDeg * DEG2RAD - FOCUS_ELEVATION_RAD;

      const cx = state.centerX;
      const cy = state.centerY;
      const r = state.radius;

      ctx.clearRect(0, 0, state.width, state.height);

      // Subtle radial atmospheric rim glow
      const glowGrad = ctx.createRadialGradient(cx, cy, r * 0.96, cx, cy, r * 1.12);
      glowGrad.addColorStop(0, palette.globeGlow);
      glowGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glowGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.12, Math.PI, Math.PI * 2);
      ctx.fill();

      // Soft outer shadow + clean sphere surface fill
      ctx.save();
      ctx.shadowColor = palette.globeShadow;
      ctx.shadowBlur = 40;
      ctx.shadowOffsetY = -6;
      ctx.fillStyle = palette.globeFill;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Clipped interior: rim shading + landmass dots
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();

      const rimGrad = ctx.createRadialGradient(cx, cy, r * 0.88, cx, cy, r);
      rimGrad.addColorStop(0, 'rgba(0,0,0,0)');
      rimGrad.addColorStop(1, palette.globeShadow);
      ctx.fillStyle = rimGrad;
      ctx.fillRect(0, state.topOfGlobe - 4, state.width, state.height - state.topOfGlobe + 10);

      const blinkActive = !reduced;
      const blinkTime = state.blinkTime;

      for (let i = 0; i < landDots.length; i++) {
        const dot = landDots[i];
        const p = rotateVec3(dot, rotY, rotX);
        if (p.z <= CONFIG.minFrontZ) continue;

        const sx = cx + p.x * r;
        const sy = cy - p.y * r;
        if (
          sy < state.topOfGlobe - 4 ||
          sy > state.height + 4 ||
          sx < -4 ||
          sx > state.width + 4
        ) {
          continue;
        }

        const depthFade = Math.pow(p.z, 0.55);
        let alpha = 0.14 + depthFade * 0.44;
        let dotRadius =
          CONFIG.dotMinRadius + depthFade * (CONFIG.dotMaxRadius - CONFIG.dotMinRadius);
        let rgb = palette.dotRGB;

        if (blinkActive && dot.canBlink) {
          const cyclePos = (blinkTime + dot.blinkPhaseSec) % dot.blinkPeriodSec;
          if (cyclePos < CONFIG.blinkPulseDurationSec) {
            const u = cyclePos / CONFIG.blinkPulseDurationSec;
            const bell = 0.5 - 0.5 * Math.cos(u * Math.PI * 2);
            if (dark) {
              rgb = dot.isCrimson
                ? palette.brandDotRGB
                : dot.isIvory
                  ? palette.lampIvoryRGB
                  : palette.lampWarmRGB;
              if (bell > 0.05) {
                const haloRadius = dotRadius + 2.0 + bell * 3.4;
                const haloAlpha =
                  bell * (dot.isCrimson ? 0.14 : 0.18) * (0.45 + 0.55 * depthFade);
                ctx.fillStyle = `rgba(${rgb}, ${haloAlpha.toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(sx, sy, haloRadius, 0, Math.PI * 2);
                ctx.fill();
              }
              alpha = Math.min(0.92, alpha + bell * 0.44);
              dotRadius += bell * CONFIG.blinkRadiusSwell;
            } else if (dot.isCrimson) {
              rgb = palette.brandDotRGB;
              alpha = Math.min(0.86, alpha + bell * 0.38);
              dotRadius += bell * 0.3;
            } else if (dot.softDip) {
              alpha = Math.max(0.08, alpha * (1 - bell * 0.45));
            } else {
              rgb = palette.lampInkRGB;
              alpha = Math.min(0.8, alpha + bell * 0.32);
              dotRadius += bell * 0.24;
            }
          }
        }

        ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, dotRadius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Crisp 1px horizon rim arc
      ctx.strokeStyle = palette.globeRim;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      // Project visible capitals & select single nearest to center of visible arc
      const targetX = state.width / 2;
      const targetY = state.topOfGlobe + r * CONFIG.focusDepthRatio;

      let nearestCandidate: { nation: NationPoint; sx: number; sy: number } | null = null;
      let nearestDist = Infinity;
      let currentActiveProj: { nation: NationPoint; sx: number; sy: number } | null = null;
      let currentActiveDist = Infinity;
      const visibleNations: Array<{ nation: NationPoint; sx: number; sy: number }> = [];

      for (let i = 0; i < NATION_POINTS.length; i++) {
        const n = NATION_POINTS[i];
        const p = rotateVec3(n.vec, rotY, rotX);
        if (p.z <= 0.12) continue;

        const sx = cx + p.x * r;
        const sy = cy - p.y * r;
        if (
          sy < state.topOfGlobe + 12 ||
          sy > state.height - 16 ||
          sx < 24 ||
          sx > state.width - 24
        ) {
          continue;
        }

        const proj = { nation: n, sx, sy };
        visibleNations.push(proj);

        const dist = Math.hypot(sx - targetX, sy - targetY);
        if (n === state.activeNation) {
          currentActiveProj = proj;
          currentActiveDist = dist;
        }
        if (dist < nearestDist) {
          nearestDist = dist;
          nearestCandidate = proj;
        }
      }

      let selectedProj = nearestCandidate;
      if (currentActiveProj && nearestCandidate) {
        if (
          nearestCandidate.nation !== state.activeNation &&
          nearestDist < currentActiveDist * CONFIG.hysteresisFactor
        ) {
          selectedProj = nearestCandidate;
        } else {
          selectedProj = currentActiveProj;
        }
      }

      state.lastVisiblePins = visibleNations;
      void updatePill(selectedProj ? selectedProj.nation : null);

      // Inactive visible capital dots
      for (const item of visibleNations) {
        if (selectedProj && item.nation === selectedProj.nation) continue;
        ctx.fillStyle = palette.pinRing;
        ctx.beginPath();
        ctx.arc(item.sx, item.sy, 3.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = palette.pinCore;
        ctx.beginPath();
        ctx.arc(item.sx, item.sy, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // Single active capital pin + calm crimson pulse ring
      if (selectedProj) {
        const { sx, sy } = selectedProj;
        positionTooltipAbovePin(sx, sy);

        const pulseT = (Math.sin(state.pulsePhase - Math.PI / 2) + 1) / 2;
        const haloRadius = 6.0 + pulseT * 7.0;
        const haloAlpha = (1 - pulseT) * 0.24;

        ctx.fillStyle = palette.brandAction;
        ctx.globalAlpha = haloAlpha;
        ctx.beginPath();
        ctx.arc(sx, sy, haloRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;

        ctx.fillStyle = palette.pinHalo;
        ctx.beginPath();
        ctx.arc(sx, sy, 5.6, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = palette.brandAction;
        ctx.beginPath();
        ctx.arc(sx, sy, 4.0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = palette.pinCore;
        ctx.beginPath();
        ctx.arc(sx, sy, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    const tick = (now: number) => {
      if (disposed) return;
      if (!document.hidden) {
        drawFrame(now);
      } else {
        state.lastFrameTime = now;
      }
      rafId = requestAnimationFrame(tick);
    };

    const onVisibilityChange = () => {
      if (!document.hidden) {
        state.lastFrameTime = performance.now();
      }
    };

    controlActionsRef.current.reset = () => {
      state.isManualMode = false;
      state.velLonDegPerSec = 0;
      state.velLatDegPerSec = 0;
      state.flyToLatDeg = CONFIG.initialLatDeg;
      state.flyToLonDeg = CONFIG.initialLonDeg;
      state.orbitAngleDeg = findNearestOrbitDeg(CONFIG.initialLatDeg, CONFIG.initialLonDeg);
      setZoomScale(1);
      setIsPaused(false);
    };

    const isInteractiveTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      return Boolean(
        target.closest(
          'button, a, input, textarea, select, label, [role="button"], [role="dialog"], [role="menu"], .bento-card, nav, header, [data-globe-controls]'
        )
      );
    };

    const toLocalPoint = (clientX: number, clientY: number) => {
      const rect = container.getBoundingClientRect();
      return { x: clientX - rect.left, y: clientY - rect.top };
    };

    const isInsideGlobe = (x: number, y: number) => {
      if (y < state.topOfGlobe - 10) return false;
      return Math.hypot(x - state.centerX, y - state.centerY) <= state.radius * 1.04;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0 || isInteractiveTarget(e.target)) return;
      const pt = toLocalPoint(e.clientX, e.clientY);
      if (!isInsideGlobe(pt.x, pt.y)) return;

      state.isDragging = true;
      state.isManualMode = true;
      state.flyToLatDeg = null;
      state.flyToLonDeg = null;
      state.dragPointerId = e.pointerId;
      state.dragStartX = pt.x;
      state.dragStartY = pt.y;
      state.lastPointerX = pt.x;
      state.lastPointerY = pt.y;
      state.dragMoved = false;
      state.velLonDegPerSec = 0;
      state.velLatDegPerSec = 0;
      document.body.style.cursor = 'grabbing';
    };

    const onPointerMove = (e: PointerEvent) => {
      const pt = toLocalPoint(e.clientX, e.clientY);
      if (!state.isDragging) {
        if (!isInteractiveTarget(e.target) && isInsideGlobe(pt.x, pt.y)) {
          document.body.style.cursor = 'grab';
        } else if (document.body.style.cursor === 'grab') {
          document.body.style.cursor = '';
        }
        return;
      }
      if (e.pointerId !== state.dragPointerId) return;

      const dx = pt.x - state.lastPointerX;
      const dy = pt.y - state.lastPointerY;
      state.lastPointerX = pt.x;
      state.lastPointerY = pt.y;
      if (Math.hypot(pt.x - state.dragStartX, pt.y - state.dragStartY) > 4) {
        state.dragMoved = true;
      }

      const degPerPx = 110 / Math.max(180, state.radius);
      const dLon = -dx * degPerPx;
      const dLat = dy * degPerPx * 0.8;
      state.focusLonDeg = ((state.focusLonDeg + dLon + 540) % 360) - 180;
      state.focusLatDeg = Math.max(-62, Math.min(65, state.focusLatDeg + dLat));
      state.velLonDegPerSec = dLon * 45;
      state.velLatDegPerSec = dLat * 45;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!state.isDragging || e.pointerId !== state.dragPointerId) return;
      const pt = toLocalPoint(e.clientX, e.clientY);
      state.isDragging = false;
      state.dragPointerId = -1;
      document.body.style.cursor = '';

      if (!state.dragMoved) {
        let hit: NationPoint | null = null;
        let hitDist = 22;
        for (const pin of state.lastVisiblePins) {
          const d = Math.hypot(pin.sx - pt.x, pin.sy - pt.y);
          if (d < hitDist) {
            hitDist = d;
            hit = pin.nation;
          }
        }
        if (hit) {
          state.flyToLatDeg = hit.lat;
          state.flyToLonDeg = hit.lon;
          state.velLonDegPerSec = 0;
          state.velLatDegPerSec = 0;
          void updatePill(hit);
        }
      }
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp, { passive: true });
    window.addEventListener('pointercancel', onPointerUp, { passive: true });
    state.lastFrameTime = performance.now();
    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      if (document.body.style.cursor === 'grab' || document.body.style.cursor === 'grabbing') {
        document.body.style.cursor = '';
      }
    };
  }, []);

  return (
    <>
      <div aria-hidden="true" className="pointer-events-none sticky top-0 z-0 h-0 w-full">
        <div
          ref={containerRef}
          className="relative h-[100dvh] w-full overflow-hidden select-none opacity-85 dark:opacity-90"
        >
          <canvas ref={canvasRef} className="block h-full w-full" />

          {/* Single Active Nation Pill Tooltip */}
          <div
            ref={tooltipRef}
            style={{
              opacity: 0,
              willChange: 'transform, opacity',
              transition: 'opacity 220ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
            className="pointer-events-none absolute top-0 left-0 inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-white/10 bg-[#14181f]/90 dark:bg-[#20252e]/90 px-3 py-1.5 pl-2 text-white shadow-lg backdrop-blur-xs"
          >
            <span
              ref={flagCircleRef}
              className="relative inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center overflow-hidden rounded-full border border-white/20 bg-white/10"
            >
              <img
                ref={flagImgRef}
                src="https://flagcdn.com/w40/id.png"
                alt="Indonesia flag"
                className="block h-full w-full object-cover"
              />
              <span
                ref={flagFallbackRef}
                style={{ display: 'none' }}
                className="h-full w-full items-center justify-center text-sm leading-none"
              >
                🇮🇩
              </span>
            </span>
            <span ref={countryRef} className="text-[11.5px] font-semibold tracking-tight text-white">
              Indonesia
            </span>
            <span className="text-[10px] text-white/60">·</span>
            <span ref={capitalRef} className="text-[11px] font-normal text-white/70">
              Jakarta
            </span>
          </div>
        </div>
      </div>

      {/* Compact Floating Globe Controls — anchored bottom-left of content column so it never collides with the bottom-right chat dock */}
      <div className="pointer-events-none sticky top-0 z-20 h-0 w-full">
        <div className="relative h-[100dvh] w-full">
          <div
            data-globe-controls
            className="pointer-events-auto absolute bottom-5 left-5 hidden sm:inline-flex items-center gap-0.5 p-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]/85 backdrop-blur-md shadow-md"
          >
            <button
              type="button"
              onClick={() => setIsPaused((p) => !p)}
              title={isPaused ? 'Resume globe orbit' : 'Pause globe orbit'}
              aria-label={isPaused ? 'Resume globe orbit' : 'Pause globe orbit'}
              className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
            >
              {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setZoomScale((z) => Math.max(0.85, Number((z - 0.15).toFixed(2))))}
              disabled={zoomScale <= 0.85}
              title="Zoom out globe"
              aria-label="Zoom out globe"
              className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-40 transition-colors"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoomScale((z) => Math.min(1.45, Number((z + 0.15).toFixed(2))))}
              disabled={zoomScale >= 1.45}
              title="Zoom in globe"
              aria-label="Zoom in globe"
              className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] disabled:opacity-40 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => controlActionsRef.current.reset()}
              title="Reset globe view"
              aria-label="Reset globe view"
              className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--text-ink-2)] hover:text-[var(--text-ink)] hover:bg-[var(--bg-surface-2)] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </>
  );
};
