const radians = Math.PI / 180;
const bisInFreshness = 10 * 60 * 1000;
const maxStopDistance = 1500;
const wibOffset = 7 * 60 * 60 * 1000;

export function validPoint(lat, lng) {
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180;
}

export function metersBetween(a, b) {
  const latitude = (b.lat - a.lat) * radians / 2;
  const longitude = (b.lng - a.lng) * radians / 2;
  const haversine = Math.sin(latitude) ** 2 +
    Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * Math.sin(longitude) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(1, haversine)));
}

export function stopDistance(meters) {
  return meters < 1000 ? Math.round(meters) + ' m' : (meters / 1000).toFixed(1) + ' km';
}

export function wibParts(iso) {
  const date = new Date(new Date(iso).getTime() + wibOffset);
  if (Number.isNaN(date.getTime())) return null;
  const value = date.toISOString();
  return { date: value.slice(0, 10), time: value.slice(11, 16) };
}

export function targetArrival(date, time, now = Date.now()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const iso = date + 'T' + time + ':00+07:00';
  const delta = new Date(iso).getTime() - now;
  return delta > 0 && delta <= 7 * 86400000 && wibParts(iso)?.date === date ? iso : null;
}

export function directBusRoute(records, origin, destination) {
  const groups = new Map();
  for (const record of records) {
    const route = record.expand?.route;
    const stop = record.expand?.stop;
    if (!route?.id || !stop?.id || !Number.isInteger(record.sequence) || !validPoint(stop.latitude, stop.longitude)) continue;
    const point = { lat: stop.latitude, lng: stop.longitude };
    const row = {
      ...point, id: stop.id, name: stop.name, sequence: record.sequence,
      fromOrigin: metersBetween(origin, point), fromDestination: metersBetween(destination, point),
    };
    if (!groups.has(route.id)) groups.set(route.id, { route, stops: [] });
    groups.get(route.id).stops.push(row);
  }
  let best = null;
  for (const { route, stops } of groups.values()) {
    const boarding = stops.filter(stop => stop.fromOrigin <= maxStopDistance);
    const exiting = stops.filter(stop => stop.fromDestination <= maxStopDistance);
    for (const board of boarding) {
      for (const exit of exiting) {
        if (board.id === exit.id || board.sequence === exit.sequence) continue;
        const score = board.fromOrigin + exit.fromDestination;
        if (!best || score < best.score) {
          best = { route, board, exit, score, direction: Math.sign(exit.sequence - board.sequence) };
        }
      }
    }
  }
  return best;
}

export function busOnRoute(locations, journey, now = Date.now()) {
  return locations.filter(location => location.expand?.bus?.route === journey.route.id &&
    location.arah === journey.direction && freshBusUpdate(location.updated, now) &&
    validPoint(location.latitude, location.longitude));
}

export function freshBusUpdate(timestamp, now) {
  const age = now - Date.parse(timestamp?.replace(' ', 'T'));
  return age >= -30000 && age <= bisInFreshness;
}
