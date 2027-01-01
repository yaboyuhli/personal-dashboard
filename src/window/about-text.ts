export default {
  heading: 'About',
  version: (version: string) => `Personal Dashboard ${version}`,
  check: 'Check for a new version',
  automatic: 'Check once a day when the app opens',
  note: 'The app asks GitHub for the newest version. Nothing about you is sent and nothing is downloaded.',
  newest: 'You have the newest version.',
  available: (version: string) => `Version ${version} is available.`,
  open: 'Open the download page',
  unreachable: 'GitHub could not be reached.',
  navAvailable: (version: string) => `Version ${version} is available`,
};
