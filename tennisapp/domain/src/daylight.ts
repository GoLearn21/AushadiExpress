/** When a court without lights is playable: sunrise to sunset, by NOAA's solar equations. Good to a minute or two. */
import { localNow, toInstant } from "./zone.js";

const RAD = Math.PI / 180;
const sin = (d: number) => Math.sin(d * RAD), cos = (d: number) => Math.cos(d * RAD), tan = (d: number) => Math.tan(d * RAD);

/** `day` is days since 1970, local. Minutes are on the local wall clock. */
export function daylight(lat: number, lon: number, day: number, timezone: string): { lightAtMinute: number; darkAtMinute: number } {
  const noon = toInstant(day, 720, timezone);
  const century = (noon.getTime() / 86_400_000 + 2440587.5 - 2451545) / 36525;
  const meanLon = (280.46646 + century * 36000.76983) % 360, anomaly = 357.52911 + century * 35999.05029;
  const centre = sin(anomaly) * 1.914602 + sin(2 * anomaly) * 0.019993 + sin(3 * anomaly) * 0.000289;
  const sunLon = meanLon + centre - 0.00569, tilt = 23.439291 - century * 0.0130042, eccentricity = 0.016708634;
  const declination = Math.asin(sin(tilt) * sin(sunLon)) / RAD;
  const y = tan(tilt / 2) ** 2;
  const equationOfTime = 4 / RAD * (y * sin(2 * meanLon) - 2 * eccentricity * sin(anomaly) + 4 * eccentricity * y * sin(anomaly) * cos(2 * meanLon)
    - 0.5 * y * y * sin(4 * meanLon) - 1.25 * eccentricity ** 2 * sin(2 * anomaly));
  // The sun's edge touches the horizon, bent by the air, when its centre is 0.833 degrees below it.
  const hour = (cos(90.833) - sin(lat) * sin(declination)) / (cos(lat) * cos(declination));
  if (hour > 1) return { lightAtMinute: 720, darkAtMinute: 720 };
  if (hour < -1) return { lightAtMinute: 0, darkAtMinute: 1440 };
  const half = 4 * Math.acos(hour) / RAD, highest = 720 - 4 * lon - equationOfTime;
  const utcMidnight = day * 86_400_000;
  // In a northern summer the sun can set after midnight, which is the end of this day.
  const local = (utcMinute: number) => { const t = localNow(new Date(utcMidnight + utcMinute * 60_000), timezone); return t.today > day ? 1440 : t.today < day ? 0 : t.minute; };
  return { lightAtMinute: local(highest - half), darkAtMinute: local(highest + half) };
}
