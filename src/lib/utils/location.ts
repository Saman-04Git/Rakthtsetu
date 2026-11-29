export interface GeoJsonPoint {
  type: 'Point';
  coordinates: [number, number];
}

export function isValidGeoCoordinates(value: unknown): value is [number, number] {
  if (!Array.isArray(value) || value.length !== 2) return false;

  const [longitude, latitude] = value;
  return (
    typeof longitude === 'number' &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180 &&
    typeof latitude === 'number' &&
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90
  );
}

export function getValidGeoLocation(value: unknown): GeoJsonPoint | null {
  if (!value || typeof value !== 'object') return null;

  const location = value as Record<string, unknown>;
  if (location.type !== 'Point' || !isValidGeoCoordinates(location.coordinates)) return null;

  return { type: 'Point', coordinates: location.coordinates };
}

export class InvalidGeoLocationError extends Error {
  constructor() {
    super('Hospital location is unavailable or invalid. Update the hospital profile location before creating an emergency.');
    this.name = 'InvalidGeoLocationError';
  }
}

export function requireGeoLocation(value: unknown): GeoJsonPoint {
  const location = getValidGeoLocation(value);
  if (!location) throw new InvalidGeoLocationError();
  return location;
}

export function formatDistanceKm(value: unknown): string {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? `${value.toFixed(1)} km`
    : 'Distance unavailable';
}
