// Weather from Open-Meteo (free, no key). Cached for 20 minutes.
let cache = { key: '', at: 0, data: null };

export function codeKind(c) {
  if (c === 0 || c === 1) return 'clear';
  if (c === 2 || c === 3) return 'cloudy';
  if (c === 45 || c === 48) return 'fog';
  if (c >= 51 && c <= 57) return 'drizzle';
  if ((c >= 61 && c <= 67) || (c >= 80 && c <= 82)) return 'rain';
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'snow';
  if (c >= 95) return 'storm';
  return 'cloudy';
}

export async function weather(cfg, force = false) {
  const w = cfg?.weather;
  if (!w || w.lat == null) return null;
  const key = `${w.lat},${w.lon}`;
  if (!force && cache.key === key && Date.now() - cache.at < 15 * 60e3) return cache.data;
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${w.lat}&longitude=${w.lon}`
      + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,is_day,wind_speed_10m'
      + '&hourly=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset'
      + '&timezone=auto&forecast_days=2';
    const j = await (await fetch(u)).json();
    const now = j.current.time;
    const i0 = Math.max(0, j.hourly.time.findIndex((t) => t >= now.slice(0, 13)));
    const data = {
      temp: j.current.temperature_2m,
      feels: j.current.apparent_temperature,
      humidity: j.current.relative_humidity_2m,
      wind: j.current.wind_speed_10m,
      isDay: j.current.is_day === 1,
      code: j.current.weather_code,
      kind: codeKind(j.current.weather_code),
      max: j.daily.temperature_2m_max[0],
      min: j.daily.temperature_2m_min[0],
      hourly: j.hourly.time.slice(i0, i0 + 8).map((t, i) => ({
        hour: t.slice(11, 16), temp: j.hourly.temperature_2m[i0 + i], kind: codeKind(j.hourly.weather_code[i0 + i]), isDay: j.hourly.is_day[i0 + i] === 1,
      })),
      city: w.city,
      at: Date.now(),
    };
    cache = { key, at: Date.now(), data };
    return data;
  } catch {
    return cache.data;
  }
}

export async function geocode(name, lang = 'en') {
  const u = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=6&language=${lang}&format=json`;
  const j = await (await fetch(u)).json();
  return (j.results || []).map((r) => ({ city: r.name, label: [r.name, r.admin1, r.country].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude }));
}
