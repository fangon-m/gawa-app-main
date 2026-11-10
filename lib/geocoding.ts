import * as Location from "expo-location";

export type GeocodedPoint = {
  latitude: number;
  longitude: number;
};

function getAddressQueries(address: string): string[] {
  const normalizedAddress = address.replace(/\s+/g, " ").trim();
  if (!normalizedAddress) return [];

  const queries = [normalizedAddress];
  if (!/\bphilippines\b/i.test(normalizedAddress)) {
    queries.push(`${normalizedAddress}, Philippines`);
  }

  return queries;
}

export async function geocodeAddress(address: string): Promise<GeocodedPoint | null> {
  for (const query of getAddressQueries(address)) {
    try {
      const results = await Location.geocodeAsync(query);
      const location = results[0];
      if (
        location &&
        Number.isFinite(location.latitude) &&
        Number.isFinite(location.longitude)
      ) {
        return {
          latitude: location.latitude,
          longitude: location.longitude,
        };
      }
    } catch {
      // A failed native lookup should not prevent trying the country-qualified address.
    }
  }

  return null;
}
