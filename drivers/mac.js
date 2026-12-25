// Couch Remote — macOS volume + status (JavaScript for Automation, runs via `osascript -l JavaScript`).
// Usage: osascript -l JavaScript drivers/mac.js <status|volup|voldown|volume|mute> [value]
// Prints the current status as JSON. Key presses are done by drivers/mac-keys.swift.
ObjC.import('ApplicationServices');

function run(argv) {
  const [command, value] = argv;
  const app = Application.currentApplication();
  app.includeStandardAdditions = true;
  const vol = app.getVolumeSettings();
  const clamp = (n) => Math.max(0, Math.min(100, n));

  switch (command) {
    case 'volup': app.setVolume(null, { outputVolume: clamp(vol.outputVolume + 6), outputMuted: false }); break;
    case 'voldown': app.setVolume(null, { outputVolume: clamp(vol.outputVolume - 6) }); break;
    case 'volume': app.setVolume(null, { outputVolume: clamp(Number(value) || 0), outputMuted: false }); break;
    case 'mute': app.setVolume(null, { outputMuted: !vol.outputMuted }); break;
  }

  const now = app.getVolumeSettings();
  return JSON.stringify({ volume: now.outputVolume, muted: now.outputMuted, needsPermission: !$.AXIsProcessTrusted() });
}
