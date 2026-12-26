import AsyncStorage from '@react-native-async-storage/async-storage';

const WATCH_REGION_KEY = 'watchRegion';
const DEFAULT_REGION = 'US';

// A curated list rather than the full ISO-3166-1 set (~250 entries) — this
// covers the regions TMDb/JustWatch actually has meaningful streaming data
// for. Value is the code passed straight to the TMDb watch/providers call.
export const WATCH_REGIONS = [
  { code: 'US', label: 'United States' },
  { code: 'GB', label: 'United Kingdom' },
  { code: 'CA', label: 'Canada' },
  { code: 'AU', label: 'Australia' },
  { code: 'IN', label: 'India' },
  { code: 'PK', label: 'Pakistan' },
  { code: 'AE', label: 'United Arab Emirates' },
  { code: 'SA', label: 'Saudi Arabia' },
  { code: 'DE', label: 'Germany' },
  { code: 'FR', label: 'France' },
  { code: 'ES', label: 'Spain' },
  { code: 'IT', label: 'Italy' },
  { code: 'NL', label: 'Netherlands' },
  { code: 'BR', label: 'Brazil' },
  { code: 'MX', label: 'Mexico' },
  { code: 'JP', label: 'Japan' },
  { code: 'KR', label: 'South Korea' },
  { code: 'PH', label: 'Philippines' },
  { code: 'ID', label: 'Indonesia' },
  { code: 'ZA', label: 'South Africa' },
];

export async function getWatchRegion() {
  try {
    const stored = await AsyncStorage.getItem(WATCH_REGION_KEY);
    return stored || DEFAULT_REGION;
  } catch {
    return DEFAULT_REGION;
  }
}

export async function setWatchRegion(code) {
  await AsyncStorage.setItem(WATCH_REGION_KEY, code);
}
