// Pinky's public pages: the privacy policy, terms and support, linked from sign-in, your
// account (Friends > Edit), the Pinky+ paywall and App Store Connect. They're the static pages
// in /site, deployed with EAS Hosting (docs/APP_STORE.md). Move them to Pinky's own domain by
// changing BASE here and in App Store Connect.
const BASE = 'https://pinky.expo.app';

export const LINKS = {
  privacy: `${BASE}/privacy/`,
  terms: `${BASE}/terms/`,
  support: `${BASE}/support/`,
  /** Apple's standard EULA, which covers the app itself (our terms cover the service). */
  appleEula: 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/',
} as const;
