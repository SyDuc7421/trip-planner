// Khả năng mưa. Trong 16 ngày tới lấy dự báo theo giờ của Open-Meteo (không cần key, chỉ gửi tọa độ thành phố).
// Xa hơn thì không có dự báo đáng tin, nên dùng tỉ lệ ngày có mưa của tháng đó trong city.rain.

export const PARTS = [["morning", "sáng", 7, 12], ["afternoon", "chiều", 12, 18], ["evening", "tối", 18, 22]];
export const LIKELY = 60; // từ mức này thì mở sẵn phương án trời mưa

/**
 * {"2026-12-26": [phần trăm theo giờ, từ 0 giờ]}. Số ghi lúc 14:00 là của khoảng 13–14 giờ, nên lùi một giờ.
 * Chỉ giữ ngày đủ số liệu từ 0 đến 23 giờ đêm.
 */
export function readForecast(json) {
  const out = {};
  json.hourly.time.forEach((t, i) => {
    const hour = Number(t.slice(11, 13));
    if (hour > 0) (out[t.slice(0, 10)] ??= [])[hour - 1] = json.hourly.precipitation_probability[i];
  });
  for (const [d, hours] of Object.entries(out)) if (hours.length !== 23 || Array.from(hours).some((x) => typeof x !== "number")) delete out[d];
  return out;
}

const peak = (hours, from, to) => Math.max(...hours.slice(from, to));

/** Khả năng mưa của một ngày: {forecast, morning, afternoon, evening}. */
export function rainOn(date, forecast, city) {
  const hours = forecast?.[date];
  if (hours) return { forecast: true, ...Object.fromEntries(PARTS.map(([id, , a, b]) => [id, peak(hours, a, b)])) };
  const usual = city.rain?.months[Number(date.slice(5, 7)) - 1];
  return usual ? { forecast: false, morning: usual[0], afternoon: usual[1], evening: usual[2] } : null;
}

/** Phần trăm cao nhất trong lúc ở một điểm (phút trong ngày); null nếu ngày đó chưa có dự báo. */
export function rainDuring(date, start, end, forecast) {
  const hours = forecast?.[date];
  return hours ? peak(hours, Math.min(22, Math.floor(start / 60)), Math.max(Math.floor(start / 60) + 1, Math.ceil(end / 60))) : null;
}

/** Dự báo, hoặc null nếu chuyến đi nằm ngoài 16 ngày tới hay dịch vụ không trả lời. */
export async function fetchForecast(city, from, to, now = new Date()) {
  const day = (n) => new Date(now.getTime() + n * 864e5 + 7 * 36e5).toISOString().slice(0, 10); // giờ Việt Nam
  if (!city.rain || to < day(0) || from > day(15)) return null;
  const q = new URLSearchParams({ latitude: city.rain.lat, longitude: city.rain.lng, hourly: "precipitation_probability", timezone: "Asia/Ho_Chi_Minh", forecast_days: 16 });
  try {
    const res = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`, { signal: AbortSignal.timeout(6000) });
    return res.ok ? readForecast(await res.json()) : null;
  } catch { return null; }
}
