const endpoint = 'https://routes.googleapis.com/directions/v2:computeRoutes';
const coordinates = ({ latitude, longitude }) => ({ location: { latLng: { latitude, longitude } } });

export async function computeGoogleRoute({ fetcher, key, origin, destination, signal }) {
  const response = await fetcher(endpoint, {
    method: 'POST',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters',
    },
    body: JSON.stringify({
      origin: coordinates(origin),
      destination: coordinates(destination),
      travelMode: 'TWO_WHEELER',
      computeAlternativeRoutes: false,
    }),
    signal,
  });
  if (!response.ok) return null;
  const route = (await response.json())?.routes?.[0];
  const duration = /^(\d{1,5}(?:\.\d{1,9})?)s$/.exec(route?.duration ?? '');
  if (!duration || !Number.isSafeInteger(route.distanceMeters) || route.distanceMeters < 0) return null;
  const seconds = Math.ceil(Number(duration[1]));
  if (seconds > 86400) return null;
  return { duration_seconds: seconds, distance_meters: route.distanceMeters };
}
