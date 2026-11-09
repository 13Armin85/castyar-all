import type { Birth } from "./types";
import { fa } from "./content";
const div = (a: number, b: number) => ~~(a / b),
  mod = (a: number, b: number) => a - ~~(a / b) * b;
const breaks = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192,
  2262, 2324, 2394, 2456, 3178,
];
function jalCal(jy: number) {
  const gy = jy + 621;
  let leapJ = -14,
    jp = breaks[0],
    jump = 0;
  for (let i = 1; i < breaks.length; i++) {
    const jm = breaks[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ += div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ += div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ++;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150,
    march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return { leap, gy, march };
}
function g2d(gy: number, gm: number, gd: number) {
  const d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * mod(gm + 9, 12) + 2, 5) +
    gd -
    34840408;
  return d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
}
function j2d(jy: number, jm: number, jd: number) {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}
export const calendar = {
  monthLen: (jy: number, jm: number) =>
    jm <= 6 ? 31 : jm <= 11 ? 30 : jalCal(jy).leap === 0 ? 30 : 29,
  firstDow: (jy: number, jm: number) => (j2d(jy, jm, 1) + 2) % 7,
  today: (): Birth => {
    const d = new Date(),
      gy = d.getFullYear(),
      jdn = g2d(gy, d.getMonth() + 1, d.getDate());
    let jy = gy - 621,
      start = j2d(jy, 1, 1);
    if (jdn < start) {
      jy--;
      start = j2d(jy, 1, 1);
    }
    let k = jdn - start;
    let jm: number, jd: number;
    if (k < 186) {
      jm = 1 + div(k, 31);
      jd = mod(k, 31) + 1;
    } else {
      k -= 186;
      jm = 7 + div(k, 30);
      jd = mod(k, 30) + 1;
    }
    return { y: jy, m: jm, d: jd };
  },
};
export const MONTHS = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
];
export const longDate = (d: Birth | null) =>
  d ? `${fa(d.d)} ${MONTHS[d.m - 1]} ${fa(d.y)}` : "";
