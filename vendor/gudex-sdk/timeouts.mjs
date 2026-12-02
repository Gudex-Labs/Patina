export const sdkTimeouts = Object.freeze({
  connect: 10000,
  frame: 10000,
  rpc: 10000,
  interactive: 120000,
  longOperation: 60000,
  responseGrace: 2000,
});

const interactive = new Set([
  'apps.openPage', 'apps.openUpdates', 'workspace.open',
  'resources.import', 'fonts.import', 'templates.createProject',
]);
const long = new Set(['apps.checkUpdates', 'extensions.run']);

export function sdkTimeoutKind(method) {
  if (method === 'system.hello') return 'connect';
  if (interactive.has(method)) return 'interactive';
  if (long.has(method)) return 'longOperation';
  return 'rpc';
}
