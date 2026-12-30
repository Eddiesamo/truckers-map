// Sunrise and sunset for automatic day and night maps.
// Uses the driver's location when we have it. Without a fix, the
// clock still switches at 7 pm and 6 am.

export function isNightAt(lat, lon, date = new Date()) {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return nightByClock(date);
  const times = sunTimes(lat, lon, date);
  if (!times) return nightByClock(date);
  const utcHours = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
  // A short twilight buffer keeps the map from flipping at the exact minute.
  // Sunset can fall after midnight UTC, so night is not always "before sunrise or after sunset".
  const rise = (times.sunrise - 0.2 + 24) % 24;
  const set = (times.sunset + 0.2) % 24;
  if (rise < set) return utcHours < rise || utcHours > set;
  return utcHours > set && utcHours < rise;
}

export function nightByClock(date = new Date()) {
  const hour = date.getHours();
  return hour >= 19 || hour < 6;
}

function sunTimes(lat, lon, date) {
  const rad = Math.PI / 180;
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const day = Math.floor((Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) - start) / 86400000);
  const lngHour = lon / 15;

  function at(rising) {
    const t = day + ((rising ? 6 : 18) - lngHour) / 24;
    const mean = 0.9856 * t - 3.289;
    let longitude = mean + 1.916 * Math.sin(mean * rad) + 0.02 * Math.sin(2 * mean * rad) + 282.634;
    longitude = (longitude + 360) % 360;
    let rightAscension = Math.atan(0.91764 * Math.tan(longitude * rad)) / rad;
    rightAscension = (rightAscension + 360) % 360;
    const lQuad = Math.floor(longitude / 90) * 90;
    const raQuad = Math.floor(rightAscension / 90) * 90;
    rightAscension = (rightAscension + (lQuad - raQuad)) / 15;
    const sinDec = 0.39782 * Math.sin(longitude * rad);
    const cosDec = Math.cos(Math.asin(sinDec));
    const cosHour = (Math.cos(90.833 * rad) - sinDec * Math.sin(lat * rad)) / (cosDec * Math.cos(lat * rad));
    if (cosHour > 1 || cosHour < -1) return null;
    let hourAngle = rising ? 360 - Math.acos(cosHour) / rad : Math.acos(cosHour) / rad;
    hourAngle /= 15;
    const local = hourAngle + rightAscension - 0.06571 * t - 6.622;
    return (local - lngHour + 24) % 24;
  }

  const sunrise = at(true);
  const sunset = at(false);
  if (sunrise == null || sunset == null) return null;
  return { sunrise, sunset };
}
