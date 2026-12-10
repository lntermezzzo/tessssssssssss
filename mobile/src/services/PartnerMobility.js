import { request } from './ApiService';
import { busOnRoute, freshBusUpdate, metersBetween } from '../utils/mobility';

const bisInBase = 'https://bisin.stei.fun/api';
const partnerBase = (process.env.EXPO_PUBLIC_PARTNER_API_URL || '').replace(/\/+$/, '') || undefined;
const referenceTtl = 10 * 60 * 1000;
let reference;

async function records(collection, expand, signal) {
  const items = [];
  let page = 1;
  let totalPages;
  do {
    const data = await request('/collections/' + collection + '/records', {
      base: bisInBase, query: { page, perPage: 100, expand }, signal, timeoutMs: 10000,
    });
    items.push(...data.items);
    totalPages = data.totalPages;
    page += 1;
  } while (page <= totalPages);
  return items;
}

export async function busStops(signal) {
  if (reference?.expires > Date.now()) return reference.items;
  const items = await records('route_stops', 'route,stop', signal);
  reference = { items, expires: Date.now() + referenceTtl };
  return items;
}

export function getOnTimePrediction({ token, origin, destination, vehicle, targetArrival, signal }) {
  return request('/partners/ontime/predict', {
    base: partnerBase, token, method: 'POST', signal, timeoutMs: 34000,
    body: { origin: [origin.lat, origin.lng], destination: [destination.lat, destination.lng], vehicle, targetArrival },
  });
}

export async function busFeed(journey, token, signal) {
  const [positions, loads, eta] = await Promise.allSettled([
    records('bus_locations', 'bus', signal),
    records('occupancy', undefined, signal),
    token ? request('/partners/bisin/arrivals', {
      base: partnerBase, token, query: { stop_id: journey.board.id }, signal, timeoutMs: 12000,
    }) : Promise.resolve(null),
  ]);
  if (positions.status === 'rejected') throw positions.reason;
  const now = Date.now();
  const valid = busOnRoute(positions.value, journey, now);
  const byId = new Map(valid.map(location => [location.bus, location]));
  const arrivals = eta.status === 'fulfilled' ? eta.value?.arrivals || [] : [];
  const first = arrivals
    .filter(item => item.route?.id === journey.route.id && byId.has(item.bus_id) &&
      Number.isFinite(item.eta_minutes) && item.eta_minutes >= 0)
    .sort((a, b) => a.eta_minutes - b.eta_minutes)[0];
  if (first) return { arrival: first, occupancy: first.occupancy, calculatedAt: now, etaAvailable: true };

  let occupancy = null;
  if (loads.status === 'fulfilled') {
    const byBus = new Map(loads.value
      .filter(item => freshBusUpdate(item.updated, now))
      .map(item => [item.bus, item]));
    const closest = valid.filter(location => byBus.has(location.bus))
      .map(location => ({ location, distance: metersBetween(journey.board, { lat: location.latitude, lng: location.longitude }) }))
      .sort((a, b) => a.distance - b.distance)[0]?.location;
    if (closest) occupancy = { ...byBus.get(closest.bus), capacity: closest.expand.bus.capacity };
  }
  return {
    arrival: null, occupancy, calculatedAt: now,
    etaAvailable: eta.status === 'fulfilled' && Boolean(eta.value),
  };
}
