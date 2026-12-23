import type { Providers } from "../providers.js";
import { PATIENCE_MS, type Fetch } from "./http.js";

type Hour = { startTime: string; endTime: string; probabilityOfPrecipitation?: { value: number | null } };
const HOUR = 3_600_000;

/** The US National Weather Service: free, no key, about a week ahead. Null when it doesn't know. */
export function nationalWeather(fetch: Fetch, clock: () => number = Date.now): NonNullable<Providers["weather"]> {
  const kept = new Map<string, { until: number; hours: Promise<Hour[] | null> }>();
  const get = async (url: string) => {
    const res = await fetch(url, { headers: { "user-agent": "rally-server", accept: "application/geo+json" }, signal: AbortSignal.timeout(PATIENCE_MS) });
    if (!res.ok) throw new Error(`weather ${res.status}`);
    return (await res.json() as { properties: Record<string, unknown> }).properties;
  };
  const forecast = async (place: string) => (await get(String((await get(`https://api.weather.gov/points/${place}`)).forecastHourly))).periods as Hour[];
  return {
    async chanceOfRain(lat, lon, at) {
      // At most four decimals, or it refuses.
      const place = [lat, lon].map((x) => Number(x.toFixed(4))).join(",");
      let known = kept.get(place);
      if (!known || known.until <= clock()) kept.set(place, known = { until: clock() + HOUR, hours: forecast(place).catch(() => { kept.delete(place); return null; }) });
      const hour = (await known.hours)?.find((h) => Date.parse(h.startTime) <= at.getTime() && at.getTime() < Date.parse(h.endTime));
      return hour?.probabilityOfPrecipitation?.value ?? null;
    },
  };
}
