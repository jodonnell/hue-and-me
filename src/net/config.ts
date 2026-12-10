/*
 * Connection constants. Game rules live in `src/sim/config.ts`; these only shape how two
 * browsers find and talk to each other.
 */

/**
 * Replaced by Vite (`define` in vite.config.ts): `<package version>+<git short SHA>` in
 * production builds (a date stamp if git is missing), `dev` under `vite dev` and Vitest.
 */
declare const __APP_BUILD__: string

/**
 * The version of the message protocol. Bump it whenever a message changes shape or meaning.
 * The handshake checks it as well as the build id, so a protocol change is caught even
 * between two dev servers (whose build id is always `dev`).
 */
export const PROTOCOL_VERSION = 38

/**
 * This build. The handshake refuses a guest whose build differs from the host's, since two
 * deployed builds may run different game rules even with the same protocol.
 */
export const BUILD_VERSION: string = __APP_BUILD__

export const NET_CONFIG = {
  /** Characters in a room code. */
  roomCodeLength: 6,
  /** Room code characters: capital letters and digits without look-alikes (0/O, 1/I/L). */
  roomCodeAlphabet: 'ABCDEFGHJKMNPQRSTUVWXYZ23456789',
  /** The host's peer id is this prefix plus the room code. */
  peerIdPrefix: 'hue-and-me-',
  /** Fresh room codes the host tries when a peer id is already taken. */
  hostCodeAttempts: 5,
  /**
   * Tries at opening a room under a given code (reopening a room) while the broker says its id
   * is taken: the broker may still hold it for a while after the previous tab closed.
   */
  fixedCodeAttempts: 5,
  /** The first wait before trying a taken room code again, in ms (doubles after each try). */
  fixedCodeRetryMs: 1000,
  /** How long the guest waits to reach the host before giving up, in ms. */
  connectTimeoutMs: 20000,
  /** How long either side waits for the other's hello/welcome after connecting, in ms. */
  handshakeTimeoutMs: 10000,
  /**
   * How long a PeerJS connection closed by this side stays up underneath, so the last messages
   * sent on it (such as the host's "room closed") still get out, in ms.
   */
  closeGraceMs: 250,
  /** How long the host keeps a refused connection open so the refusal arrives, in ms. */
  refusalCloseDelayMs: 1500,
  /** Longest incoming message, in characters. Longer messages are dropped unread. */
  maxMessageChars: 256 * 1024,
  /** Longest text field (a name or version string) accepted before cleaning, in characters. */
  maxFieldChars: 256,
  /** Longest typed room code read (before spaces and dashes are dropped), in characters. */
  maxRoomCodeInputChars: 64,
  /**
   * Longest save code accepted from the host (the guest's copy of a save), in characters. Must
   * equal `SAVE_CONFIG.maxCodeChars` in `src/save/config.ts` (net can't import save; a test
   * checks they match).
   */
  maxSaveCodeChars: 64 * 1024,
  /**
   * How far ahead of the guest's own clock a save copy from the host may be dated, in ms (clocks
   * on two machines differ a little). Later ones are refused, so a host can't plant a copy that
   * stays "newest" for ever.
   */
  saveCopyClockSlackMs: 10 * 60 * 1000,

  // Keeping the link alive, and getting it back.

  /**
   * How often each side sends a `ping` on an open connection, in ms (whatever else is flowing).
   * The receiver counts any message as a sign of life, so pings are what keep a quiet link (the
   * lobby, a paused game) from timing out.
   */
  pingIntervalMs: 1000,
  /**
   * How long a connection may go without any message from the other side before this side
   * treats it as dead and closes it, in ms. PeerJS may take a long time (or forever) to report a
   * link lost to a crash, Wi-Fi drop or sleeping laptop.
   */
  linkTimeoutMs: 6000,
  /** Random bytes in the token a guest uses to reclaim its place after a dropped link. */
  rejoinTokenBytes: 16,
  /**
   * How long the guest keeps trying to get back to a game after the link dropped, in ms. Long
   * enough that the host, after a network outage of about 20 s, is back on the broker (at most
   * `brokerReconnectMaxMs` later) and the guest's next try (at most `rejoinRetryMaxMs` after
   * that, plus a slow connect) finds it.
   */
  rejoinGiveUpMs: 60000,
  /** The guest's first wait between tries at getting back, in ms (doubles after each try). */
  rejoinRetryMs: 1000,
  /** The longest wait between the guest's tries at getting back, in ms. */
  rejoinRetryMaxMs: 8000,
  /** Room codes the guest remembers a rejoin token for (the oldest is forgotten first). */
  maxRejoinTokens: 8,
  /** The `localStorage` key holding the guest's rejoin tokens, by room code. */
  rejoinTokenStorageKey: 'hue-and-me-rejoin',
  /** Longest stored rejoin-token value read back, in characters (far above what is written). */
  maxStoredRejoinChars: 16 * 1024,
  /** The host's first wait before getting back to the signaling broker after losing it, in ms. */
  brokerReconnectMs: 1000,
  /** The longest wait between the host's tries at getting back to the broker, in ms. */
  brokerReconnectMaxMs: 8000,

  // Connection diagnostics ("Copy connection details").

  /** Tries at connecting each transport remembers for the report (the oldest is forgotten). */
  diagnosticsMaxAttempts: 5,
  /** Timeline lines kept per attempt (and broker lines per transport); later ones are counted. */
  diagnosticsMaxEvents: 60,
  /** How often an attempt still connecting samples its candidate pairs' stats, in ms. */
  diagnosticsStatsIntervalMs: 1000,
  /** Longest error text kept in the report, in characters. */
  diagnosticsMaxTextChars: 160,

  // Networked play (snapshots from the host, inputs from the guest).

  /**
   * The host skips a snapshot while more than this many bytes wait to go out on the connection,
   * so a slow link carries a few recent snapshots instead of a growing backlog of old ones.
   * Snapshots hold the whole game state, so the next one sent catches the guest up. A healthy
   * link empties between two snapshots, so this only bites when the link can't keep up.
   */
  snapshotSkipBufferedBytes: 4 * 1024,
  /** Largest store accepted in a snapshot, in tiles along either side. */
  maxLayoutSide: 64,
  /** Most stations accepted in a snapshot's layout. */
  maxStations: 256,
  /** Most slots on one station accepted in a snapshot. */
  maxStationSlots: 16,
  /** Largest stock amount (cans, sheen units, hundredths of an ounce) accepted in a snapshot. */
  maxStockAmount: 1_000_000,
  /** Most cans accepted in a snapshot. */
  maxCans: 512,
  /** Most customers accepted in a snapshot. */
  maxCustomers: 64,
  /** Most orders accepted in a snapshot. */
  maxOrders: 256,
  /** Most items (cans) in one order accepted in a snapshot. */
  maxOrderItems: 16,
  /** Most customers still due today accepted in a snapshot. */
  maxDayArrivals: 256,
  /** Most ticks left on the day's timer accepted in a snapshot (a day at 20 Hz). */
  maxDayTicks: 1_728_000,
  /** Highest day number accepted in a snapshot. */
  maxDay: 100_000,
  /** Most ticks of patience accepted in a snapshot (an hour at 20 Hz). */
  maxPatienceTicks: 72_000,
  /** Most floating payment amounts accepted in a snapshot. */
  maxMoneyEvents: 64,
  /** Most ticks of walking a tutorial counts for its move step (5.5; the sim stops counting sooner). */
  maxTutorialMoveTicks: 10_000,
  /** Most scripted tutorial customers accepted in a snapshot (5.5: the script brings two). */
  maxTutorialCustomers: 2,
  /**
   * When no guest input has arrived for a tick, the host repeats the guest's last movement for up
   * to this many ticks (a late input usually continues it), then stands the guest still.
   */
  inputHoldTicks: 3,
  /**
   * Guest inputs the host keeps waiting at most. Beyond this (e.g. after a burst on a stalled
   * link) the oldest movements are dropped so the guest's movement doesn't fall further behind;
   * their commands are kept.
   */
  maxQueuedInputs: 4,
  /**
   * When more than one guest input has been waiting for this many host ticks in a row, the host
   * uses two per tick (keeping the later movement and any command) until the queue is back to
   * about one, so a burst doesn't leave the guest's input delayed for the rest of the game.
   */
  inputDrainAfterTicks: 3,
  /**
   * Hard cap on guest inputs held at once, against a flooding client. Movement-only inputs go
   * first; commands and held-key ticks (hammering, pouring) are only dropped beyond this many,
   * i.e. a backlog of over 3 s (64 ticks) the drain hasn't caught up on. A hold that long is
   * fine: each tick's input arrives about when the host uses it, so the queue stays short.
   */
  maxHeldInputs: 64,
  /**
   * How long the guest waits after the start for a first snapshot it can read, in ms, before
   * giving up.
   */
  firstSnapshotTimeoutMs: 10000,
  /** Unreadable messages in a row from the host, after the start, before the guest gives up. */
  maxBadSnapshots: 20,
  /**
   * Inputs the guest keeps for replaying over snapshots until the host acknowledges them. Older
   * ones are dropped (the guest then just snaps to the host's position).
   */
  maxUnackedInputs: 120,
  /** How far behind the latest snapshot the guest draws its partner and other entities, in ticks. */
  interpolationDelayTicks: 2,
  /**
   * If the guest's interpolation clock is this many ticks away from where it should be (after a
   * stall or a burst), it jumps instead of easing back.
   */
  interpolationSnapTicks: 10,
  /** Snapshots the guest keeps for interpolation. */
  snapshotBufferSize: 32,
  /**
   * Ticks the host may run in one go to catch up after its timer was held back (a hidden or busy
   * tab). Larger than local play's cap, since the guest depends on the host keeping time.
   */
  hostMaxCatchUpTicks: 40,
  /** Ticks the guest may run in one go to catch up. */
  guestMaxCatchUpTicks: 5,

  // Pings and quick messages (relayed beside the game, never in snapshots; see
  // `src/session/signals.ts`, which also holds how long they show).

  /** Most pings and quick messages one player may send within `signalWindowMs` (together). */
  signalLimit: 4,
  /** The rate limit's window, in ms: a sliding window over the sender's own sends. */
  signalWindowMs: 4000,
  /**
   * The host counts the guest's signals over a window this much shorter than `signalWindowMs`, so
   * a burst the guest's own limit allowed, bunched up by the link, isn't refused, in ms.
   */
  signalHostSlackMs: 1000,
  /** Longest customer or station id accepted in a ping, in characters. */
  maxSignalIdChars: 64,

  // Test shortcuts: two tabs of one browser as seat 1 (host) and seat 2 (guest).

  /** The `BroadcastChannel` the same-browser transport talks on. */
  broadcastChannelName: 'hue-and-me-tabs',
  /**
   * How long `listen` on the same-browser transport waits for another tab to say it already holds
   * the id, in ms.
   */
  broadcastListenProbeMs: 150,
  /** How long `connect` on the same-browser transport waits for a listener to answer, in ms. */
  broadcastConnectTimeoutMs: 1000,
  /** How many given-up connects the same-browser transport remembers, to close late answers. */
  broadcastGivenUpIds: 16,
  /** Random bytes in the same-browser transport's ids (connections and probes), sent as hex. */
  broadcastIdBytes: 8,
  /** The room code seat tabs use over `BroadcastChannel` (PeerJS seats use a fresh code). */
  seatRoomCode: 'SEATAB',
  /** The `localStorage` key where seat 1 publishes its PeerJS room code for seat 2. */
  seatRoomStorageKey: 'hue-and-me-seat-room',
  /** The Web Lock a seat tab holds its seat with is this prefix plus the seat number. */
  seatLockPrefix: 'hue-and-me-seat-',
  /**
   * How often seat 2 tries to reach seat 1 again over `BroadcastChannel`, in ms. Over PeerJS,
   * how often it looks in `localStorage` for a new room code (no network involved).
   */
  seatRetryMs: 1000,
  /**
   * Over PeerJS, how long seat 2 first waits before trying the same room code again after the
   * broker couldn't be reached (or the try failed some other way), in ms. A code nobody answers
   * on isn't tried again until seat 1 publishes a new one.
   */
  seatPeerRetryMs: 2000,
  /**
   * Longest wait between seat 2's tries over PeerJS while the broker can't be reached (the wait
   * doubles from `seatPeerRetryMs` after each failure), in ms.
   */
  seatPeerRetryMaxMs: 30000,
  /** How long seat 2 looks for seat 1 before it stops and offers a button to try again, in ms. */
  seatGiveUpMs: 10 * 60 * 1000,
  /**
   * How long a seat tab waits for the same seat to come free (a reloading tab lets go of it as
   * it unloads) before saying another tab holds it, in ms.
   */
  seatClaimWaitMs: 2000,
} as const

export type NetConfig = typeof NET_CONFIG
