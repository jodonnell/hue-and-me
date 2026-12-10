/**
 * Networking layer: PeerJS connection (and a same-browser tab transport for testing), the typed
 * message protocol and snapshot/input sync.
 * May import `sim` only (see Layer rules in docs/hue-and-me-build-plan.md). Only this layer imports
 * `peerjs`; everything else uses the `Transport` interface.
 */
export * from './broadcastTransport'
export * from './browser'
export * from './config'
export * from './connectionErrors'
export * from './diagnostics'
export * from './fakeTransport'
export * from './gameCodec'
export * from './heartbeat'
export * from './listeners'
export * from './peerOptions'
export * from './peerTransport'
export * from './protocol'
export * from './rooms'
export * from './transport'
