# @gudex/sdk 1.0.0
Node/Electron main-process ESM library, no runtime dependencies. Install locally from this directory (`npm install <path-to-sdk/javascript>`) or use `npm pack` locally. Not published to npm. TypeScript declarations provided; consuming TypeScript project needs Node types. Only call in trusted application main process, never Renderer. The application must reserve stdin/stdout for SDK transport (logs to stderr or file). When not launched via Gudex Labs, `connect()` rejects UNAVAILABLE and the editor should continue offline. `GUDEX_SDK_TRANSPORT` is only a transport hint, not a secret. `disconnect()` closes owned streams; if injecting custom streams, they must belong exclusively to this client. Reconnect requires a new launch; no auto-replay.

```js
import {GudexSdk} from '@gudex/sdk';
const sdk = new GudexSdk();
try {
  const hello = await sdk.connect();
  console.error(hello.app);
  if (hello.permissions.includes('settings.read')) {
    sdk.on('event', (name, data) => console.error(name, data));
    await sdk.request('system.subscribe');
    console.error(await sdk.request('settings.get'));
  }
} catch (e) { console.error('Offline SDK:', e.message); }
// Continue normal application work; disconnect at exit when desired.
```
See `../protocol/PROTOCOL.md` and `../../docs/SDK-STAGE10.md` in the full source repository. The local example is a developer-only real subprocess test, not published in the catalog.
