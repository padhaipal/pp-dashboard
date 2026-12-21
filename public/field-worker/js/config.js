// TEMPORARY(field-worker): part of the temporary worker dashboard. Remove with public/field-worker.
// Settings an admin changes per deployment. Everything else lives in the app.
export const CONFIG = {
  // Clock-in matches a school when the user is within this many metres of it.
  MATCH_RADIUS_M: 50,
  // Silent location ping interval while the app is open (ms).
  PING_INTERVAL_MS: 15 * 60 * 1000,
  // Google Maps Platform key with the Routes API enabled. Leave empty to use
  // straight-line distance x ROAD_FACTOR as an estimate.
  GOOGLE_MAPS_KEY: '',
  ROAD_FACTOR: 1.35,          // straight line -> road distance estimate
  AVG_SPEED_KMH: 28,          // used for travel-time estimates without Google
  RATE_PER_KM: 4.0,           // reimbursement, rupees per km
  CLAIM_AUTO_SUBMIT: { weekday: 0, hour: 20 }, // Sunday 8:00 pm
  PLAN_OPENS_HOUR: 18,        // tomorrow's plan appears at 6:00 pm
  PLAN_CONFIRM_BY_HOUR: 21,   // and must be confirmed by 9:00 pm
  // Where records are copied up to (src/app/field-worker/api/records).
  API_BASE: 'api',
};
