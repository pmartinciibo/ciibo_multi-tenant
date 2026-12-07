const EARTH_RADIUS_METERS = 6_371_000;

export function distanceMeters(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(a));
}

// Location is best-effort: a missing fix or a project without a site is never flagged.
export function isOutsideSite({ project, latitude, longitude, defaultRadiusMeters }) {
  if (latitude == null || longitude == null) return false;
  if (project.SiteLatitude == null || project.SiteLongitude == null) return false;
  const radius = Number(project.SiteRadiusMeters || defaultRadiusMeters || 150);
  return distanceMeters(Number(project.SiteLatitude), Number(project.SiteLongitude), Number(latitude), Number(longitude)) > radius;
}
