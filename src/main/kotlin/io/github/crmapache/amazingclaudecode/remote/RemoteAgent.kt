package io.github.crmapache.amazingclaudecode.remote

import com.intellij.ide.RecentProjectsManager
import com.intellij.ide.ReopenProjectAction
import com.intellij.ide.impl.ProjectUtil
import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.components.Service
import com.intellij.openapi.components.service
import com.intellij.openapi.diagnostic.thisLogger
import com.intellij.openapi.project.Project
import com.intellij.openapi.project.ProjectManager
import com.intellij.openapi.util.Disposer
import com.intellij.util.concurrency.AppExecutorUtil
import io.github.crmapache.amazingclaudecode.claude.ClaudeHistory
import io.github.crmapache.amazingclaudecode.claude.ClaudePreferences
import io.github.crmapache.amazingclaudecode.claude.ClaudeSessionHub
import io.github.crmapache.amazingclaudecode.claude.JournalTrim
import io.github.crmapache.amazingclaudecode.claude.SessionClient
import io.github.crmapache.amazingclaudecode.claude.SessionLaunch
import io.github.crmapache.amazingclaudecode.claude.SessionSnapshot
import io.github.crmapache.amazingclaudecode.claude.StartingChoice
import io.github.crmapache.amazingclaudecode.claude.accounts.ClaudeAccounts
import io.github.crmapache.amazingclaudecode.editor.UndiffedEdits
import io.github.crmapache.amazingclaudecode.feedback.DiagnosticsLog
import io.github.crmapache.amazingclaudecode.stats.StatsLedger
import io.github.crmapache.amazingclaudecode.net.IdeHttp
import java.net.http.HttpClient
import java.nio.charset.StandardCharsets
import java.nio.file.Path
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.add
import kotlinx.serialization.json.addJsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * This IDE process as seen from outside: one connection to the relay, every open project inside it.
 *
 * One per process rather than per project, because the thing on the other end is a phone rather than a
 * window: what it wants is "everything this machine is working on", and a connection for each window
 * would multiply the reconnects by however many happen to be open.
 *
 * Off unless it has been turned on. What this opens is not "a view of the feed" but a channel that can
 * send messages to an agent with a shell on this machine, and that is not something anyone should
 * acquire by installing a plugin. What arrives over it goes through the same single entrance the panel
 * uses (see SessionCommands) with the remote list applied - so a message type nobody has thought about
 * is refused rather than executed.
 */
@Service(Service.Level.APP)
internal class RemoteAgent : Disposable {

    private val projects = ConcurrentHashMap<String, Attachment>()

    /** Not private for the tests, which read what a device was answered. */
    internal val outbox = RemoteOutbox()

    private val state = RemoteState.getInstance()

    @Volatile
    private var link: RelayLink? = null

    /**
     * One conversation's worth of a phone's attention. The phone says which project and session it is
     * watching; everything else is queued rather than sent - a device reading one tab does not need
     * the other five.
     */
    private data class Subscription(val projectKey: String, val sessionId: String, val since: Long)

    /**
     * One of a project's facts on its way out, and whether it is for everybody.
     *
     * The two travel together because both are read off the same message and reading it twice would be a
     * second way of deciding the same thing (see RemoteFeed.isOverview and RemoteFeed.Outgoing).
     */
    private data class Fact(val everyone: Boolean, val outgoing: RemoteFeed.Outgoing)

    /**
     * When each device last said anything - what decides between sending and ringing.
     *
     * Written only for a frame that opened, which is to say only for a device that proved it is one.
     * The sender's address is a plaintext field anyone carrying frames can fill in, so a note written
     * before that proof is a note anyone can leave: an entry per invented address, and a map that
     * grows for as long as somebody keeps writing.
     */
    private val lastHeard = ConcurrentHashMap<String, Long>()

    /**
     * How much each device has sent lately, by weight.
     *
     * Held here rather than per project, because a device is one device however many projects this IDE
     * has open: a budget handed out again per window is not a budget.
     */
    private val volume = RemoteLimits()

    /** Messages too big for one frame, half-way through arriving - see [part]. */
    private val parts = RemoteParts()

    /** When a frame from an address this agent does not know was last written down - see [mayLog]. */
    private val strangers = ConcurrentHashMap<String, Long>()


    /** A push of the inventory is already scheduled - see [scheduleInventory]. */
    private val inventoryDue = java.util.concurrent.atomic.AtomicBoolean(false)

    /** When each device was last told its keys are stale - see [askForNewSession]. */
    private val resyncAsked = ConcurrentHashMap<String, Long>()

    /**
     * The handshake each device is currently on: what it offered, and what was answered.
     *
     * Kept because the same request genuinely arrives more than once. A phone that asked while this IDE
     * was shut sits in the relay's buffer, and the whole buffer lands at once the moment the IDE comes
     * back - three or four copies of "let us resume". Answering each with fresh keys leaves this side on
     * the last of them and the phone on the first, and from then on nothing either sends can be opened
     * by the other. Nothing says so, either: frames that will not open are dropped in silence, so it
     * looks exactly like a feature that does not work.
     */
    private val handshakes = ConcurrentHashMap<String, Handshake>()

    private class Handshake(val devicePub: String, val agentPub: String)

    /**
     * Where the closed projects offered to a phone actually are, by the key they travel under.
     *
     * The paths live here and are never sent (see [recentProjects]). It doubles as the list of what may
     * be opened from outside: a key nobody was offered opens nothing, so a request cannot name a
     * directory of its own.
     */
    private val recents = ConcurrentHashMap<String, String>()

    private val subscriptions = ConcurrentHashMap<String, Subscription>()

    /** The live cryptographic state per paired device - keys, counters, what has been seen. */
    private val sessions = DeviceSessions()

    /**
     * The pairing on offer right now, if any. In memory alone: a secret that only has to survive three
     * minutes has no business being written down.
     */
    @Volatile
    private var offer: Pairing.Offer? = null

    /**
     * The one thing about pairing that two threads can reach at once.
     *
     * The offer is read, judged and written back - counting a wrong proof, spending the code on a right
     * one - and that is three steps rather than one. Two frames arriving together could each read the
     * same count and write back the same increment, so five wrong guesses cost fewer than five; a code
     * cancelled at the desk mid-verification could be written back alive. Neither is reachable by
     * guessing a 128-bit secret, and both are cheap to close: every move the offer makes happens here.
     */
    private val pairingLock = Any()

    /**
     * A device that has proved it saw the QR code and is waiting for a person to say yes in the IDE.
     *
     * The proof is not enough by itself, and the gap it leaves is a human one rather than a
     * cryptographic one: someone who photographed the screen, or saw it in a recording, and scanned it
     * before you did. One press closes that, and it costs a person two seconds.
     */
    @Volatile
    private var awaitingApproval: PendingDevice? = null

    private class PendingDevice(
        val deviceId: String,
        val label: String,
        val fingerprint: String,
        val session: Pairing.Session,
        val agentEphemeralPub: String,
        val proof: ByteArray,
        val address: ByteArray,
    )

    private class Attachment(val project: Project, val hub: ClaudeSessionHub, val client: RelayClient)

    // --- Projects ------------------------------------------------------------------

    /**
     * A project has opened. Nothing goes over the network for this: the agent takes note, and the
     * connection is raised only when the feature is on and there is something to carry.
     */
    fun attach(project: Project) {
        if (project.isDisposed) return

        val key = projectKey(project)
        if (projects.containsKey(key)) return

        val hub = ClaudeSessionHub.getInstance(project)
        val client = RelayClient(key)

        projects[key] = Attachment(project, hub, client)
        hub.register(client)
        // The hub knows what happened and what it means; this side knows who is asleep and how to
        // reach them. Neither could do the other's half.
        hub.onNotification { sessionId, reason, target -> notify(sessionId, reason, target) }
        // And the list a phone draws: it is not sent the messages of conversations it is not watching,
        // so nothing else would tell it that one of them has started working.
        hub.onInventoryChanged { scheduleInventory() }

        // The project's conversations outlive the panel but not the project: when it closes, this goes
        // with it.
        Disposer.register(hub) { detach(key) }

        if (enabled()) start()
    }

    private fun detach(key: String) {
        val attachment = projects.remove(key) ?: return
        runCatching { attachment.hub.detach(attachment.client.id) }
        if (projects.isEmpty()) stop()
    }

    /**
     * Every project already open.
     *
     * Needed because turning the feature on happens in the middle of a working day, long after every
     * open project's startup activity has run and been forgotten. Without this, switching it on would
     * light up nothing until the next window was opened.
     */
    fun attachOpenProjects() {
        for (project in ProjectManager.getInstance().openProjects) attach(project)
    }

    // --- The connection -------------------------------------------------------------

    /**
     * Whether this IDE may be reached from outside.
     *
     * The system property is for a sandbox run and nothing else - it is how the whole chain (relay,
     * agent, phone) gets exercised without clicking through the panel first. In an ordinary IDE it is
     * unset, and then the only thing that turns this on is a person deciding to.
     */
    fun enabled(): Boolean =
        ClaudePreferences.remoteEnabled || System.getProperty(RELAY_PROPERTY).orEmpty().isNotEmpty()

    fun relayUrl(): String =
        System.getProperty(RELAY_PROPERTY).orEmpty()
            .ifEmpty { ClaudePreferences.remoteRelayUrl }
            .ifEmpty { DEFAULT_RELAY }

    /**
     * Raise the connection if it is wanted and not already up.
     *
     * The address is only allowed to be a secure one, and not out of strictness: a browser hands a page
     * `crypto.subtle` only in a secure context, so a relay over plain HTTP does not weaken the
     * encryption of phase 3 - it removes it. Loopback is the exception, because a browser treats it as
     * secure and it is where this gets developed.
     */
    @Synchronized
    fun start() {
        if (!enabled() || link != null) return

        val url = relayUrl()
        if (!isSecure(url)) {
            thisLogger().warn("The relay address must be wss:// (or ws:// on localhost): $url")
            return
        }

        val started = RelayLink(
            address = state.address(),
            relayUrl = url,
            outbox = outbox,
            onFrame = ::receive,
            onState = ::announce,
            onResyncSent = ::startedAgain,
            clientOf = ::httpClient,
        )

        // The slot is claimed before the projects are attached, and the order is the whole point:
        // attach() finishes by calling this method again, and @Synchronized does not stop it - a JVM
        // monitor is reentrant, so the same thread walks straight back in. With the assignment after
        // the attaching, both passes found link still null and built a link each. Two connections from
        // one IDE means the relay displaces the first with the second (close 4009), and a displacement
        // is fatal by design - so switching the feature on refused itself twenty milliseconds later.
        link = started
        attachOpenProjects()
        started.start()

        // Both a heartbeat and a drain: the queue is emptied from one place, because the JDK's client
        // refuses a second send before the first has finished.
        val beat = AppExecutorUtil.getAppScheduledExecutorService().scheduleWithFixedDelay(
            {
                started.checkAlive(System.currentTimeMillis())
                started.flush(::resyncFrame)
            },
            BEAT_SECONDS,
            BEAT_SECONDS,
            TimeUnit.SECONDS,
        )

        Disposer.register(this) { beat.cancel(false) }
    }

    @Synchronized
    fun stop() {
        link?.stop()
        link = null
        outbox.clear()
        subscriptions.clear()
    }

    /** Turned on or off by a person - the connection follows immediately rather than at the next start. */
    fun refresh() {
        if (enabled()) start() else stop()
    }

    fun state(): RelayLink.State = link?.state ?: RelayLink.State.IDLE

    /** The way out this machine has - the proxy and the certificates the IDE itself uses (see IdeHttp). */
    private fun httpClient(): HttpClient = IdeHttp.client()

    // --- Frames ---------------------------------------------------------------------

    /**
     * A frame from the other side.
     *
     * In phase 2 the body is plain JSON. In phase 3 it is sealed, and this is the one place that
     * changes: everything below reads an application frame, and where it came from is not its business.
     */
    internal fun receive(envelope: Frame.Envelope) {
        if (envelope.type == Frame.TYPE_CONTROL) {
            // The relay's own word, and the only one it ever says. Advice, never content: it means the
            // buffer broke, so whoever is watching should ask again from their last number.
            thisLogger().info("The relay reported a break - the device will resynchronise")
            return
        }

        val deviceId = Frame.encodeAddress(envelope.from)

        // A paired device: the body is sealed, and opening it is also what proves who sent it. A frame
        // that does not open is one from a revoked device or one altered on the way, and both are
        // answered the same way - by dropping it.
        if (sessions.isOpen(deviceId)) {
            when (val opened = sessions.open(deviceId, envelope)) {
                is DeviceSessions.Opened.Body -> {
                    // Only now: a frame that opened is a frame from this device, and until one does,
                    // "when we last heard from it" would be a note anybody could write (see [lastHeard]).
                    lastHeard[deviceId] = System.currentTimeMillis()

                    // Ahead of handling it: the first word on new keys is the inventory, and the greeting
                    // that answers it has to find the memory already empty.
                    if (opened.first) {
                        // What still waits was sealed with the keys before these: unreadable there, and on
                        // a paced line it would go out ahead of all the device is about to ask for. With no
                        // keys before these - this IDE just started - there is nothing yet worth keeping.
                        outbox.forget(deviceId)
                        startedAgain(deviceId)
                    }

                    // Weight as well as count. The rate limit further in answers "how often"; a device
                    // sending few enormous frames is the other half of the same question.
                    if (!volume.allowBytes(deviceId, opened.bytes.size)) {
                        thisLogger().info("A device is sending more than its share - dropped")
                        DiagnosticsLog.note(
                            DiagnosticsLog.PHONE,
                            "a frame of ${opened.bytes.size / 1024} KB was over the allowance and dropped",
                        )
                        return
                    }

                    handle(envelope.from, deviceId, parse(opened.bytes) ?: return)
                }

                // Ordinary after a reconnect: the relay hands over what it buffered while the socket
                // was down. Answering it with "start again" would burn a key exchange over a frame
                // that arrived exactly as it should have.
                DeviceSessions.Opened.Replayed -> return

                DeviceSessions.Opened.Unreadable -> {
                    // It did not open. Usually that means a revoked device or an altered frame, and
                    // dropping it is the whole answer. But it is also what a reconnect looks like: the
                    // device's socket dropped, its session keys went with it, and it is asking for new
                    // ones in the open. That request is the one thing worth reading here - and reading
                    // it costs nothing, because it still has to prove itself with the key from pairing.
                    val reopening = parse(envelope.body)
                    if (reopening?.get("k")?.jsonPrimitive?.contentOrNull == "sessionInit") {
                        sessionInit(envelope.from, reopening)
                        return
                    }

                    // Sealed with something this side cannot open, and not a request to start again.
                    // The honest reading is that the two halves have drifted apart, and the only thing
                    // that gets them back is somebody saying so: dropped in silence, this looks to a
                    // person like a button that does nothing.
                    askForNewSession(envelope.from, deviceId)
                }
            }

            return
        }

        // Nobody paired: the only thing worth reading is an offer to pair, and it cannot be sealed -
        // there is no key yet. Everything else from an unknown address is ignored without an answer.
        val payload = parse(envelope.body) ?: return

        when (payload["k"]?.jsonPrimitive?.contentOrNull) {
            "pairInit" -> pairInit(envelope.from, deviceId, payload)
            "sessionInit" -> sessionInit(envelope.from, payload)
            // Rate limited, because it is free to send and this line is the one thing an address on a
            // public relay buys: without it, a stream of rubbish from anywhere is a stream of log.
            else -> if (mayLog(deviceId)) {
                thisLogger().info("A frame from an address this agent has never paired with - dropped")
            }
        }
    }

    private fun parse(body: ByteArray): JsonObject? = runCatching {
        Json.parseToJsonElement(String(body, StandardCharsets.UTF_8)).jsonObject
    }.getOrNull()

    private fun handle(address: ByteArray, deviceId: String, payload: JsonObject) {
        when (payload["k"]?.jsonPrimitive?.contentOrNull) {
            "subscribe" -> subscribe(address, payload)
            "cmd" -> command(address, payload)
            "part" -> part(address, deviceId, payload)
            "inventory" -> sendInventory(address)
            "openProject" -> openProject(address, payload)
            // Read off that machine's disk without opening anything - see [recentHistory]. Rate limited
            // like a command rather than left free: it walks a folder of transcripts, and this is the one
            // kind here a phone can ask for as fast as a finger moves.
            "recentHistory" -> if (volume.allow(deviceId, "recentHistory")) {
                recentHistory(address, payload)
            } else {
                thisLogger().info("A device asked for a closed project's history too often - dropped")
            }
            else -> thisLogger().info("A frame of a kind this agent does not know from $deviceId")
        }
    }

    /**
     * A device that paired earlier is back.
     *
     * No QR code, and no long-lived key doing any encrypting either: both sides bring fresh ephemeral
     * keys and the long-lived one only proves who they are. That is what makes a recording of today's
     * traffic worthless to someone who steals a key next year - this connection's keys are already
     * gone.
     *
     * The device names itself, and being wrong about that costs nothing: a device whose long-lived key
     * is not the one this agent stored derives different session keys, and everything it sends after
     * this simply fails to open.
     */
    internal fun sessionInit(address: ByteArray, payload: JsonObject) {
        // Who it is comes from the address it connected with, not from a field it filled in. The relay
        // refuses a frame whose sender is not the address the socket was opened as, so the address
        // cannot be claimed - a name inside the body can.
        val deviceId = Frame.encodeAddress(address)
        val devicePub = payload["ephemeralPub"]?.jsonPrimitive?.contentOrNull.orEmpty()
        if (devicePub.isEmpty()) return

        // The list decides who may come back and the safe only holds what they come back with: a key left
        // behind for a device that is no longer listed is not a way in.
        val paired = state.isPaired(deviceId)
        val auth = (if (paired) RemoteKeys.deviceSecret(state.agentId(), deviceId) else null) ?: run {
            /*
             * A device this agent let go of is told so; a stranger is not.
             *
             * The line between them is the headstone (see RemoteState.revoked), and it is what keeps
             * the old rule intact: an address nobody here ever paired with learns nothing, because an
             * answer would confirm that this agent is real. An address that WAS paired knows that
             * already - it held our keys - so there is nothing left to give away, and the silence buys
             * nothing except a person staring at "no IDE is answering" and guessing. The same goes for a
             * device still listed whose key is gone from the safe: pairing again is all that is left to it.
             *
             * In the open, because the key it would have been sealed with is exactly what is missing.
             * That makes it forgeable by whoever carries frames, so the phone treats it as a word about
             * its own state and never as a reason to stop trying (see mobile/link.ts): the worst a
             * forgery can do is put a wrong label on a screen until the real IDE answers.
             */
            if (paired || state.wasRevoked(deviceId)) {
                if (volume.allow(deviceId, REVOKED)) {
                    thisLogger().info("A device this agent holds no key for any more asked to resume - told so")
                    sendPlain(address, buildJsonObject { put("p", PROTOCOL_VERSION); put("k", REVOKED) })
                }
                return
            }

            thisLogger().info("A device asked to resume that this agent has not paired with")
            return
        }

        // The same offer as last time: the copy of a request that has already been answered. It gets the
        // answer it got before rather than a new one, which is what keeps both sides on one set of keys.
        val repeated = handshakes[deviceId]
        if (repeated != null && repeated.devicePub == devicePub && sessions.isOpen(deviceId)) {
            thisLogger().info("A device asked to resume with an offer already answered - the same answer goes back")
            sendPlain(
                address,
                buildJsonObject {
                    put("p", PROTOCOL_VERSION)
                    put("k", "sessionAck")
                    put("ephemeralPub", repeated.agentPub)
                    put("for", devicePub)
                },
            )
            return
        }

        // A new offer costs a key pair and a key agreement, and this frame arrives in the open: what
        // sends it is not necessarily the device, and asking is free for whoever asks. Counted rather
        // than spaced out, because the honest case comes in bursts - a phone on a train reconnects
        // three times in a second and must be answered every time - while a flood does not stop. The
        // repeat above is answered without being counted at all: a request the relay buffered and
        // delivered twice was asked once.
        if (!volume.allow(deviceId, "sessionInit")) {
            thisLogger().info("A device is asking to resume far too often - ignored")
            return
        }

        val deviceEphemeral = RemoteKeys.decodePublic(devicePub) ?: return
        val ephemeral = RemoteKeys.generate()
        val agentPub = RemoteKeys.encodePublic(ephemeral.public)

        val session = Pairing.resume(
            auth = auth,
            ephemeralSecret = RemoteKeys.agree(ephemeral.private, deviceEphemeral),
            agentId = state.agentId(),
            deviceId = deviceId,
            agentEphemeralPub = agentPub,
            deviceEphemeralPub = devicePub,
        )

        // Offered rather than installed: the keys in use go on working until a frame arrives that only
        // this device could have sealed (see DeviceSessions.offer). This frame is not that proof - it
        // travels in the open, so anyone carrying frames can send one, and taking it at its word would
        // let them cut a working phone off by saying "it is me, I have lost my keys".
        sessions.offer(deviceId, session)
        handshakes[deviceId] = Handshake(devicePub, agentPub)

        // In the open, because the device has no key for this connection yet - this frame is what gives
        // it one. Nothing secret is in it: an eavesdropper learns two ephemeral public keys and cannot
        // derive anything from them without one of the private halves.
        sendPlain(
            address,
            buildJsonObject {
                put("p", PROTOCOL_VERSION)
                put("k", "sessionAck")
                put("ephemeralPub", agentPub)
                // Which offer this answers. The device has usually made only one, but not always: a
                // request sent while this IDE was shut waits in the relay and lands beside a newer one
                // when it starts. Saying which is which is what lets the device ignore the answer to an
                // offer it has already moved on from - and ignoring it is the difference between a
                // connection that works and two halves holding different keys in silence.
                put("for", devicePub)
            },
        )

        state.devices().firstOrNull { it.id == deviceId }?.let { device ->
            device.lastSeenAt = System.currentTimeMillis()
            state.remember(device)
        }

        announceRemoteState()
    }

    // --- Pairing ---------------------------------------------------------------------

    /**
     * Start offering a pairing. The code is worth something for three minutes and once - and it only
     * exists while this screen is open, because a secret nobody is looking at is a secret waiting to be
     * used by somebody else.
     */
    /** The offer on the table right now, if there is one - the address and when it stops being worth anything. */
    fun pairingOffer(): Pair<String, Long>? {
        val live = offer ?: return null
        if (live.used || System.currentTimeMillis() > live.expiresAt) return null

        return offerUrl to live.expiresAt
    }

    /**
     * What this IDE calls itself: the product and the machine, as a person would name it.
     *
     * Made here rather than asked of the person: a phone with two pairings needs to tell them apart on
     * day one, and "WebStorm on max-mbp" does that without anybody being asked to invent a name.
     */
    fun label(): String {
        val product = com.intellij.openapi.application.ApplicationInfo.getInstance().versionName
        val machine = runCatching { java.net.InetAddress.getLocalHost().hostName }
            .getOrNull()
            ?.substringBefore('.')
            .orEmpty()

        return if (machine.isEmpty()) product else "$product on $machine"
    }

    /** This IDE's own fingerprint - what a phone shows back so a person can compare the two. */
    fun fingerprint(): String? = RemoteKeys.identity(state.agentId())?.let { Pairing.fingerprintOf(it) }

    fun offerPairing(): String? {
        val identity = RemoteKeys.identity(state.agentId()) ?: return null
        val secret = Pairing.newSecret()

        synchronized(pairingLock) { offer = Pairing.Offer(secret, System.currentTimeMillis() + Pairing.OFFER_LIFETIME_MS) }
        offerUrl = Pairing.offerUrl(
            relayUrl = relayUrl(),
            agentId = state.agentId(),
            secret = secret,
            fingerprint = Pairing.fingerprintOf(identity),
        )

        announceRemoteState()
        return offerUrl
    }

    /**
     * The address behind the QR code. Kept beside the offer rather than rebuilt on demand: it contains
     * the secret, and building it twice would mean handling that secret twice for no reason.
     */
    @Volatile
    private var offerUrl: String = ""

    fun cancelPairing() = synchronized(pairingLock) {
        offer = null
        awaitingApproval = null
    }

    /** What the IDE is waiting for a person to confirm, if anything - see [approvePairing]. */
    fun pendingPairing(): Triple<String, String, String>? =
        awaitingApproval?.let { Triple(it.deviceId, it.label, it.fingerprint) }

    /**
     * A device says it saw the code.
     *
     * The proof is checked before anything else happens and in constant time: a wrong answer must not
     * tell anybody how nearly right it was. A wrong one does not burn the code either - noise on a
     * public relay should not cost a person their pairing - but a run of them does.
     */
    private fun pairInit(address: ByteArray, deviceId: String, payload: JsonObject): Unit = synchronized(pairingLock) {
        val live = offer

        if (live == null || live.used || System.currentTimeMillis() > live.expiresAt) {
            thisLogger().info("A pairing arrived with no code on offer")
            return
        }

        val text = { name: String -> payload[name]?.jsonPrimitive?.contentOrNull.orEmpty() }
        val deviceStatic = text("staticPub")
        val deviceEphemeral = text("ephemeralPub")
        val proof = runCatching { java.util.Base64.getDecoder().decode(text("proof")) }.getOrNull()

        if (deviceStatic.isEmpty() || deviceEphemeral.isEmpty() || proof == null) return

        val expected = Pairing.deviceProof(live.secret, state.agentId(), deviceStatic, deviceEphemeral, deviceId)

        if (!Sealing.sameBytes(expected, proof)) {
            val attempts = live.attempts + 1
            thisLogger().warn("A pairing proof did not check out (attempt $attempts)")
            offer = if (attempts >= Pairing.MAX_ATTEMPTS) null else live.copy(attempts = attempts)
            return
        }

        val identity = RemoteKeys.identity(state.agentId()) ?: return
        val deviceStaticKey = RemoteKeys.decodePublic(deviceStatic) ?: return
        val deviceEphemeralKey = RemoteKeys.decodePublic(deviceEphemeral) ?: return

        val ephemeral = RemoteKeys.generate()
        val agentEphemeralPub = RemoteKeys.encodePublic(ephemeral.public)

        val session = Pairing.derive(
            staticSecret = RemoteKeys.agree(identity.private, deviceStaticKey),
            ephemeralSecret = RemoteKeys.agree(ephemeral.private, deviceEphemeralKey),
            qrSecret = live.secret,
            agentId = state.agentId(),
            deviceId = deviceId,
            agentEphemeralPub = agentEphemeralPub,
            deviceEphemeralPub = deviceEphemeral,
        )

        // The code is spent on the first proof that checks out, whatever the person decides next: a
        // code that survived a refusal could be used again by whoever was refused.
        offer = live.copy(used = true)

        awaitingApproval = PendingDevice(
            deviceId = deviceId,
            label = text("label").ifEmpty { "A device" },
            fingerprint = Sealing.fingerprint(deviceStaticKey.encoded),
            session = session,
            agentEphemeralPub = agentEphemeralPub,
            proof = Pairing.agentProof(
                live.secret,
                state.agentId(),
                deviceId,
                RemoteKeys.encodePublic(identity.public),
                agentEphemeralPub,
            ),
            address = address,
        )

        announceRemoteState()
    }

    /**
     * The person said yes. Only now does the device learn the agent's key, and only now can anything
     * be sealed to it.
     */
    fun approvePairing() {
        val pending = awaitingApproval ?: return
        val identity = RemoteKeys.identity(state.agentId()) ?: return

        sessions.open(pending.deviceId, pending.session)
        RemoteKeys.rememberDevice(state.agentId(), pending.deviceId, pending.session.auth)

        state.remember(
            RemoteState.Device().apply {
                id = pending.deviceId
                label = pending.label
                fingerprint = pending.fingerprint
                pairedAt = System.currentTimeMillis()
                lastSeenAt = System.currentTimeMillis()
            },
        )

        // Sent in the open, because the device has no key yet - it is this frame that gives it one. The
        // proof inside is what stops a relay having written it.
        sendPlain(
            pending.address,
            buildJsonObject {
                put("p", PROTOCOL_VERSION)
                put("k", "pairAck")
                put("agentId", state.agentId())
                // What to call this IDE in the phone's own list. Without it a phone would list its
                // pairings by 22 characters of base64, which tells nobody which laptop is which.
                put("label", label())
                put("staticPub", RemoteKeys.encodePublic(identity.public))
                put("ephemeralPub", pending.agentEphemeralPub)
                put("proof", java.util.Base64.getEncoder().encodeToString(pending.proof))
            },
        )

        synchronized(pairingLock) {
            awaitingApproval = null
            offer = null
        }

        // A phone paired is an achievement of its own - the one thing here the statistics count.
        runCatching { StatsLedger.getInstance().notePaired() }

        // Written out now rather than at the next shutdown. The platform would save it eventually, but
        // "eventually" includes crashing first - and a pairing lost that way is a person scanning a QR
        // code again with no idea why.
        runCatching { ApplicationManager.getApplication().saveSettings() }

        announceRemoteState()
    }

    fun refusePairing() {
        synchronized(pairingLock) {
            awaitingApproval = null
            offer = null
        }
        announceRemoteState()
    }

    /**
     * Forget a device.
     *
     * Local and immediate, which is the whole point: with the secret gone its frames no longer open, so
     * nothing has to reach the phone and the relay has to be told nothing. It therefore works while the
     * phone is switched off - which is exactly when someone is most likely to want it.
     *
     * On top of that, and only on top of it, the device is TOLD - now if it is on the line ([farewell]),
     * and when it comes back if it is not (the headstone in RemoteState, answered in [sessionInit]).
     * Neither is what makes the revocation happen; both are what stop it looking like a machine that is
     * merely switched off, which is the state people were left in with no way out except guessing.
     */
    fun revoke(deviceId: String) {
        // Before the keys go, because it is sealed with them: the last thing this device can open, and
        // the difference between a phone that says "access was revoked here" and one that shows the
        // same silence a switched-off machine makes. Sealed now, because the seal is about to stop
        // existing.
        //
        // The queue dropped, the farewell sealed, the keys closed and the farewell queued as one step under
        // the queue's lock (see RemoteOutbox.retire) - the same lock everything else is sealed under. So
        // nothing can be sealed for this device after the farewell, and nothing waiting for it from before
        // can go out after it: the line paces itself (see SendBudget), and the farewell may have to wait
        // its turn. Queued to jump the feed, so that no collapse can take it.
        outbox.retire(deviceId) {
            val goodbye = farewell(deviceId)
            sessions.close(deviceId)
            goodbye
        }

        handshakes.remove(deviceId)
        resyncAsked.remove(deviceId)
        RemoteKeys.forgetDevice(state.agentId(), deviceId)
        state.forget(deviceId)
        // Remembered as let go, so that a device which was switched off at this moment is told rather
        // than met with silence when it comes back - see [sessionInit].
        state.noteRevoked(deviceId)
        subscriptions.remove(deviceId)
        // Everything else keyed by this device, so a revoked one leaves no slot behind in any of them.
        lastHeard.remove(deviceId)
        handshakes.remove(deviceId)
        resyncAsked.remove(deviceId)
        volume.forget(deviceId)
        parts.forget(deviceId)
        countWatchers()
        announceRemoteState()

        // Last, once everything about this device is gone: a flush can wait on the socket.
        link?.flush(::resyncFrame)
    }

    fun revokeAll() {
        for (device in state.devices()) revoke(device.id)
    }

    /**
     * "This machine no longer knows you."
     *
     * Sealed, so it is worth believing: only this agent can have written it, and the device may act on
     * it outright. What it saves is the state a person had no way out of - a live socket to the relay,
     * an IDE that answers nothing, and no way to tell being revoked from a laptop with its lid shut.
     */
    private fun farewell(deviceId: String): ByteArray? {
        val address = runCatching { Frame.decodeAddress(deviceId) }.getOrNull() ?: return null
        if (!sessions.isOpen(deviceId)) return null

        val body = buildJsonObject { put("p", PROTOCOL_VERSION); put("k", REVOKED) }

        return sessions.seal(
            deviceId,
            to = address,
            from = state.address(),
            body = body.toString().toByteArray(StandardCharsets.UTF_8),
        )
    }

    /** Tell every project's panel how many devices are watching it - see ClaudeSessionHub. */
    private fun countWatchers() {
        for ((key, attachment) in projects) {
            attachment.hub.noteRemoteWatchers(subscriptions.values.count { it.projectKey == key })
        }
    }

    /** Everything the remote access screen draws, to every panel attached to this IDE. */
    private fun announceRemoteState() {
        for (attachment in projects.values) attachment.hub.broadcastRemoteState()
    }

    /**
     * Tell a device its keys are no longer ours, so it offers new ones.
     *
     * In the open, because there is by definition no key both sides agree on - and nothing secret is
     * said: it carries no more than "start again". Rate limited per device, so that a stream of
     * rubbish from anywhere cannot turn into a stream of these.
     */
    private fun askForNewSession(device: ByteArray, deviceId: String) {
        val now = System.currentTimeMillis()
        val asked = resyncAsked[deviceId] ?: 0
        if (now - asked < RESYNC_INTERVAL_MS) return

        resyncAsked[deviceId] = now
        thisLogger().info("A frame from $deviceId would not open - asking it to start a new session")

        sendPlain(
            device,
            buildJsonObject {
                put("p", PROTOCOL_VERSION)
                put("k", "sessionStale")
            },
        )
    }

    /**
     * Whether a frame from an address this agent has never paired with is worth a line in the log.
     *
     * Once a minute per address, and the addresses themselves are forgotten as they age. The line is
     * worth having - it is the only sign that something is knocking - but writing one per frame turns
     * anybody's stream of rubbish into a stream of somebody else's log file.
     */
    private fun mayLog(deviceId: String): Boolean {
        val now = System.currentTimeMillis()

        if (strangers.size > STRANGERS_REMEMBERED) {
            strangers.entries.removeIf { now - it.value > STRANGER_QUIET_MS }
        }

        val said = strangers[deviceId] ?: 0
        if (now - said < STRANGER_QUIET_MS) return false

        strangers[deviceId] = now
        return true
    }

    /**
     * A frame in the open - the pairing acknowledgement, a session handshake's answer, "your keys are
     * gone", a headstone.
     *
     * Queued to jump the feed. Every one of them is what a device without readable keys is waiting on,
     * and behind it in the feed stand frames sealed with keys that device no longer holds: the line paces
     * itself (see SendBudget), so a handshake answer queued behind a catch-up waited longer than the
     * phone does before saying "the IDE is not answering", and a collapsed queue threw it away. Jumping
     * cannot cost the frames behind it their place either: a frame in the open has counter zero and the
     * phone reads it before the replay window (see link.ts).
     */
    private fun sendPlain(device: ByteArray, body: JsonObject) {
        outbox.offerUrgent(
            Frame.encodeAddress(device),
            Frame.build(
                type = Frame.TYPE_SEALED,
                to = device,
                from = state.address(),
                counter = 0,
                body = body.toString().toByteArray(StandardCharsets.UTF_8),
            ),
        )

        link?.flush(::resyncFrame)
    }

    /**
     * Nothing this device was sent can be counted as received any more: forget all of it, in every project.
     *
     * The facts a device is told without asking travel only when they CHANGE (see RelayClient.newFacts), and
     * the memory of what it was told outlives whatever happened at its end. Three things there empty the
     * screen while that memory stays full, and each is the ordinary day of a phone rather than a failure:
     *
     * - The page loads again. iOS throws a page away behind the person's back, and the reload comes back
     *   well inside the [AWAKE_MS] in which the address still counts as on the line - so nothing was pruned,
     *   and the greeting that answered its first knock found every fact "already sent".
     * - The line is dialled again after a sleep. Every connection runs on keys of its own, and what was
     *   sealed in between - or held by the relay while the socket was down - is sealed to keys the phone
     *   has let go.
     * - Its queue out collapsed (see [resyncFrame]), which throws those frames away on purpose.
     *
     * The price was the project card: a scenario run going for an hour showed on it or not depending on
     * when the phone had last been reloaded, because its summary only changes when a card does. Forgetting
     * costs a few hundred bytes a project, said once more.
     */
    private fun startedAgain(address: String) {
        for (attached in projects.values) attached.client.forgetFacts(address)
    }

    private fun subscribe(device: ByteArray, payload: JsonObject) {
        val projectKey = payload["pj"]?.jsonPrimitive?.contentOrNull.orEmpty()
        val sessionId = payload["s"]?.jsonPrimitive?.contentOrNull.orEmpty()
        val since = payload["q"]?.jsonPrimitive?.longOrNull ?: 0

        if (projectKey.isEmpty()) return

        val address = Frame.encodeAddress(device)
        subscriptions[address] = Subscription(projectKey, sessionId, since)
        countWatchers()

        // The page that said this has nothing yet, whatever its predecessor under the same address was
        // sent (see RelayClient.forgetFacts).
        startedAgain(address)
        // And with that memory gone, the overview facts of every OTHER project have to be said again -
        // they are not sent by the delivery below, which is about this project alone, and nothing else
        // would say them until one of them next changed.
        greet(address)
        thisLogger().info("A device is now watching ${sessionId.ifEmpty { "the project" }} from $since")

        val attachment = projects[projectKey] ?: return

        /*
         * Nobody has asked this project's CLI anything yet, and a phone is the one asking now.
         *
         * The facts a first screen is drawn from - the branch, the file list, the commands, the limits -
         * are collected once, by the first client that joins as a client (see ClaudeSessionHub.attach).
         * A window whose panel was never opened has no such client, so a phone subscribing to it was
         * handed the empty cache and nothing ever filled it: an empty composer and empty shelves, for as
         * long as that project stayed open.
         */
        attachment.hub.warmUpIfNeeded()

        /*
         * A device may watch a project without watching a conversation in it, and an empty conversation
         * is how it says so.
         *
         * The scenarios screen is about the project and about no chat at all - the shelves, the runs and
         * the hours travel as the project's facts, and those are addressed by subscription. Refused for
         * having no conversation to catch up on, such a device was handed nothing at all: the screen
         * waited on "Loading…" until somebody at the desk happened to change a shelf. There is no journal
         * to replay here, so what it gets is the facts and nothing else.
         */
        if (sessionId.isEmpty()) {
            attachment.client.deliver(attachment.hub.projectFacts())
            return
        }

        attachment.client.catchUp(address, attachment.hub, sessionId, since)
    }

    /**
     * Something the device asked for. It goes through the same door the panel's own requests go
     * through, with the remote list applied there - this is not the place that decides what is allowed,
     * because a second such place is a second thing to get wrong.
     */
    private fun command(device: ByteArray, payload: JsonObject) {
        val projectKey = payload["pj"]?.jsonPrimitive?.contentOrNull.orEmpty()
        val message = payload["b"] as? JsonObject ?: return
        val attachment = projects[projectKey] ?: run {
            // A phone holding a list from before a window closed. Silent until now, and the one way a
            // message could vanish with nothing anywhere saying where.
            DiagnosticsLog.note(DiagnosticsLog.PHONE, "a request named a project this IDE does not have open - dropped")
            return
        }

        // Named as the device rather than as this client: how fast anyone may ask is a question about
        // one phone, and every phone paired with this IDE arrives through the same client.
        attachment.hub.commands.handle(attachment.client.id, message, asker = Frame.encodeAddress(device))
    }

    /**
     * One slice of a message too big for a frame - a phone's photos, almost always (see RemoteParts).
     *
     * Put together, it goes through [command] exactly as a message that arrived whole does, list and rate
     * limits included. Only a message may arrive this way: everything else a phone says fits in a frame
     * many times over.
     */
    private fun part(address: ByteArray, deviceId: String, payload: JsonObject) {
        when (val outcome = parts.take(deviceId, payload)) {
            RemoteParts.Outcome.Waiting -> Unit

            is RemoteParts.Outcome.Refused -> {
                thisLogger().info("A part of a message was refused: ${outcome.why}")
                DiagnosticsLog.note(DiagnosticsLog.PHONE, "a part of a message was refused: ${outcome.why}")
            }

            is RemoteParts.Outcome.Whole -> {
                val whole = runCatching { Json.parseToJsonElement(outcome.text).jsonObject }.getOrNull()
                if (whole == null || !RemoteParts.mayArriveInParts(whole)) {
                    thisLogger().info("A message put together from parts was not one that may arrive that way")
                    DiagnosticsLog.note(DiagnosticsLog.PHONE, "turned away something other than a message sent in parts")
                    return
                }

                DiagnosticsLog.note(DiagnosticsLog.PHONE, "a message arrived in parts (${outcome.text.length / 1024} KB)")
                command(address, whole)
            }
        }
    }

    /**
     * The past conversations of a project this IDE has closed.
     *
     * Read straight off the disk, without opening anything: Claude Code keeps its transcripts in a
     * folder of its own named after the working directory (see ClaudeHistory), and this agent knows
     * where a remembered project sits ([recents]). Opening the window to answer "what did I talk about
     * in here" would put a window on somebody's screen for a question, and the answer to the question
     * is usually "not that one".
     *
     * The window opens when a conversation is actually picked, and it opens straight into it - see
     * [openProject], which takes the conversation to resume.
     *
     * Bounded exactly as [openProject] is: the project must be one the recent list already offered, so
     * a key that was never sent reads no folder. The path itself never travels - the answer carries
     * conversations, and the key it came under.
     */
    private fun recentHistory(device: ByteArray, payload: JsonObject) {
        val key = payload["pj"]?.jsonPrimitive?.contentOrNull.orEmpty()
        val path = recents[key]

        if (path == null) {
            // A phone holding a list from before this IDE restarted. Answered with an empty list rather
            // than with silence: a screen waiting for something that is not coming looks like a screen
            // that is loading, forever.
            thisLogger().info("A device asked for the history of a project this agent is not offering")
            send(device, historyBody(key, emptyList()), answer = true)
            return
        }

        // Off the frame-reading thread: this walks a folder and reads the head and tail of every file
        // in it, and the socket has frames to carry meanwhile.
        ApplicationManager.getApplication().executeOnPooledThread {
            val entries = runCatching { ClaudeHistory.list(path) }
                .onFailure { thisLogger().warn("The history of a remembered project could not be read", it) }
                .getOrDefault(emptyList())

            send(device, historyBody(key, entries), answer = true)
        }
    }

    /**
     * The same message the panel gets for an open project (see ProjectCatalog.sendHistory), under the
     * key the phone asked with.
     *
     * Deliberately the same shape: the screen that draws it is the same screen, and a second shape for
     * the closed case would be a second thing to keep in step for no gain.
     */
    private fun historyBody(projectKey: String, entries: List<ClaudeHistory.Entry>): JsonObject =
        buildJsonObject {
            put("p", PROTOCOL_VERSION)
            put("k", "event")
            put("pj", projectKey)
            putJsonObject("b") {
                put("type", "history")
                putJsonArray("conversations") {
                    for (entry in entries) {
                        addJsonObject {
                            put("id", entry.id)
                            put("title", entry.title)
                            put("updatedAt", entry.updatedAt)
                            put("messages", entry.messages)
                            put("titleSource", entry.titleSource)
                        }
                    }
                }
            }
        }

    /**
     * Open a project this IDE remembers, and put a conversation in it - a new one, or one it already
     * had.
     *
     * The one thing here that a phone cannot already do through an open project, and it is deliberate
     * rather than convenient: an IDE that has been restarted has no project open at all, and a phone
     * that can only reach what is already on screen is useless at exactly the moment it is picked up.
     *
     * Resuming travels with the request rather than following it. The conversation named here is
     * resumed in the tab this request opens, in one go: sent as a second request it would have to wait
     * for the window, and a phone that has to hold a request until a laptop finishes opening a project
     * is a phone that loses it the moment the screen goes off.
     *
     * Two things bound it. The project must be one the platform's own Recent Projects list already
     * offers - a key that was never sent opens nothing, so no request can name a directory of its own.
     * And the window opens on the work machine in plain sight: this is not a way to run something on
     * somebody's computer quietly.
     */
    private fun openProject(device: ByteArray, payload: JsonObject) {
        val key = payload["pj"]?.jsonPrimitive?.contentOrNull.orEmpty()
        val sessionId = payload["s"]?.jsonPrimitive?.contentOrNull.orEmpty()
        val path = recents[key]

        if (path == null) {
            // A stale list on a phone is the ordinary cause: the project has since been opened at the
            // desk, or dropped out of the recent list. Saying so is what lets the phone ask again.
            thisLogger().info("A device asked for a project this agent is not offering")
            answerOpen(device, sessionId, error = "That project is no longer on this IDE's list.")
            return
        }

        /*
         * No conversation named: the window and nothing in it.
         *
         * The scenarios of a closed project are read through its hub, and its hub exists once the
         * project is open (see ScenarioDesk) - so picking a closed repository on the phone's scenarios
         * screen opens it here, the way "Open & start" does, but without a tab nobody asked for. The
         * phone subscribes to the project under the key this answers with.
         */
        val bare = sessionId.isEmpty()

        val title = payload["title"]?.jsonPrimitive?.contentOrNull.orEmpty()
        val launch = payload["launch"] as? JsonObject
        // Empty means "start a fresh one" - the request this used to be, and still the usual one.
        val conversationId = payload["c"]?.jsonPrimitive?.contentOrNull.orEmpty()
        val titleSource = SessionSnapshot.titleSourceOf(payload["titleSource"]?.jsonPrimitive?.contentOrNull)

        // Off the frame-reading thread: opening a project loads a whole IDE window, and the socket has
        // frames to carry in the meantime.
        ApplicationManager.getApplication().executeOnPooledThread {
            val opened = runCatching { ProjectUtil.openOrImport(Path.of(path), null, false) }
                .onFailure { thisLogger().warn("The project at $path could not be opened", it) }
                .getOrNull()

            if (opened == null || opened.isDisposed) {
                answerOpen(device, sessionId, error = "The IDE could not open that project.")
                return@executeOnPooledThread
            }

            // The startup activity does this too, and getting there first costs nothing: attaching an
            // already attached project returns at once. Waiting for it instead would mean answering the
            // phone before there is anything to answer with.
            attach(opened)

            val attachment = projects[projectKey(opened)]

            if (attachment == null) {
                answerOpen(device, sessionId, error = "The project opened but this IDE did not pick it up.")
                return@executeOnPooledThread
            }

            if (bare) {
                answerOpen(device, sessionId, projectKey = projectKey(opened))
                return@executeOnPooledThread
            }

            if (conversationId.isEmpty()) {
                attachment.hub.openSession(
                    id = sessionId,
                    parentId = null,
                    title = title,
                    quote = "",
                    launch = SessionLaunch(
                        model = launch?.get("model")?.jsonPrimitive?.contentOrNull.orEmpty(),
                        effort = launch?.get("effort")?.jsonPrimitive?.contentOrNull.orEmpty(),
                        mode = launch?.get("mode")?.jsonPrimitive?.contentOrNull.orEmpty(),
                    ),
                )
            } else {
                // No launch here, and that is the point of resuming: a past conversation comes up on the
                // model it was held on rather than on anything chosen now (see ClaudeSessions.adoptModel),
                // and the tab it opens in is opened by the same call (see resumeConversation).
                attachment.hub.resumeConversation(
                    sessionId = sessionId,
                    conversationId = conversationId,
                    title = title,
                    titleSource = titleSource,
                )
            }

            // Its key now that it is open - which is what the phone subscribes with. The key it asked
            // under names a project on the recent list and is of no use once it is open.
            answerOpen(device, sessionId, projectKey = projectKey(opened))
        }
    }

    /**
     * How a request to open a project ended.
     *
     * Answered rather than left to the inventory that follows: the phone has a screen waiting on this
     * and a refusal it cannot work out for itself - a list a few seconds out of date looks exactly like
     * an IDE that failed to open something.
     */
    private fun answerOpen(device: ByteArray, sessionId: String, projectKey: String = "", error: String = "") {
        send(
            device,
            buildJsonObject {
                put("p", PROTOCOL_VERSION)
                put("k", "projectOpened")
                put("s", sessionId)
                put("ok", error.isEmpty())
                if (projectKey.isNotEmpty()) put("pj", projectKey)
                if (error.isNotEmpty()) put("error", error)
            },
            // The phone's "opening…" waits on exactly this, and nothing else would ever end it.
            answer = true,
        )
    }

    /**
     * What this machine has: every open project and its conversations, with enough about each for a
     * list to be drawn - which of them is running, and which is stopped waiting for a person.
     *
     * It travels inside the sealed body like everything else. An "efficient" plain inventory for the
     * relay to route by would hand it every project name on the machine, which is precisely the sort of
     * convenience the privacy claim dies of.
     */
    private fun sendInventory(device: ByteArray) {
        send(device, inventoryBody())
        // The same knock answers "and what is each of these projects like": the branch, what is running
        // in it, the language and the colours. A device asks this every half minute and whenever it
        // wakes, which is exactly when a page that has just loaded knows nothing (see [greet]).
        greet(Frame.encodeAddress(device))
    }

    /**
     * Tell one device the handful of facts that belong to no conversation and to every screen.
     *
     * Sent rather than answered, and to a device that has asked for nothing in particular. A phone opens
     * on a list of every project on every paired IDE, with a branch and a row of what is running on each
     * card - and a page that has just loaded is subscribed to nothing at all, so there was no address
     * those facts could be delivered to and the first screen stood blank until a project was entered.
     *
     * Only the overview ones (see RemoteFeed.isOverview): the file list and the shelves are tens of
     * kilobytes each and belong to whichever project is actually open on the screen. What has not
     * changed since this device was last sent it does not travel at all, so a knock every half minute
     * costs nothing once the first one has been answered.
     */
    private fun greet(deviceId: String) {
        for (attached in projects.values) {
            if (attached.project.isDisposed) continue

            runCatching { attached.client.overviewTo(deviceId, attached.hub.projectFacts()) }
                .onFailure { thisLogger().warn("A device could not be told about a project", it) }
        }
    }

    /**
     * The same list, to everyone holding a phone, because something in it has moved.
     *
     * Debounced: a turn's start, a permission and its answer arrive within milliseconds of each other,
     * and a frame for each of them would be three frames saying the same thing to a device on mobile
     * data. Waiting a fifth of a second collapses them into one and is imperceptible next to the
     * network the frame then crosses.
     */
    private fun scheduleInventory() {
        if (link == null) return
        if (!inventoryDue.compareAndSet(false, true)) return

        AppExecutorUtil.getAppScheduledExecutorService().schedule(
            {
                inventoryDue.set(false)
                runCatching { broadcastInventory() }
                    .onFailure { thisLogger().warn("The inventory could not be sent", it) }
            },
            INVENTORY_DEBOUNCE_MS,
            TimeUnit.MILLISECONDS,
        )
    }

    private fun broadcastInventory() {
        if (link == null) return

        val awake = devicesOnTheLine()
        if (awake.isEmpty()) return

        val body = inventoryBody()

        for (deviceId in awake) {
            val address = runCatching { Frame.decodeAddress(deviceId) }.getOrNull() ?: continue
            send(address, body)
        }
    }

    /**
     * The devices with a line up right now: keys in hand and a word from them lately.
     *
     * Both halves matter and neither is enough alone. Keys without a word is a phone that was switched
     * off in the night - what is sent to it waits in a queue that is thrown away entire when it overflows
     * (see RemoteOutbox), so writing to it is worse than not writing. A word without keys cannot be
     * sealed for at all.
     *
     * Read by the inventory and by the overview facts beside it, because the two are the same idea: what
     * a device is told without having asked goes to whoever is actually there to read it.
     */
    private fun devicesOnTheLine(): Set<String> {
        val now = System.currentTimeMillis()
        return sessions.openDevices().filterTo(mutableSetOf()) { now - (lastHeard[it] ?: 0) < AWAKE_MS }
    }

    private fun inventoryBody(): JsonObject {
        val closed = recentProjects()

        val body = buildJsonObject {
            put("p", PROTOCOL_VERSION)
            put("k", "inventory")
            // What time it is on this machine, so a phone can count a running turn against this clock
            // rather than against its own.
            //
            // Everything the feed measures time from is stamped here (see JournalMarks in the panel's
            // protocol), and the two clocks disagree by however much they disagree: a phone subtracting
            // one from the other showed a turn that had just begun as having begun in the future, and
            // wrote the seconds under "Claude is thinking" with a minus in front of them.
            //
            // The inventory carries it rather than the journal's own entries, because those say when
            // something happened rather than what time it is now: a conversation caught up from its
            // journal is a pile of moments hours old, and a clock set by them would be hours slow. This
            // one is written as it is sent - and it is sent whenever a conversation's state changes and
            // every half minute regardless (see the phone's probe), so it is never stale for long.
            put("at", System.currentTimeMillis())
            /*
             * What this machine can do that an older one could not.
             *
             * The client is served by the relay and a phone has whichever one was deployed last; the
             * plugin behind it is whatever version somebody has installed, and a release takes days to
             * reach them. So a screen that offers what a machine cannot do is the ordinary state of
             * things rather than an accident - and the refusal it gets back is written for a different
             * cause and reads as a lie ("that project is no longer on this IDE's list" for a project
             * plainly on it).
             *
             * A list of names rather than a version number: PROTOCOL_VERSION moves only for a change
             * that breaks the other side (see its note), and everything here is by definition something
             * an older machine can be asked nothing about. A name is added when a screen has to know,
             * and read on the phone as "may I offer this".
             */
            putJsonArray("caps") {
                // openProject with no conversation named opens the window and puts nothing in it - what
                // the phone's scenarios screen asks for when a closed repository is picked for a shelf.
                // Older machines answer that request with a refusal, so the row is greyed out instead.
                add(CAP_OPEN_BARE)
                // A message too big for one frame may come in several (see RemoteParts). An older machine
                // knows nothing of parts, and a phone talking to one still squeezes its photos into a frame.
                add(CAP_PARTS)
                // Words for the main thread of a run that is going (scenarioTell). An older machine refuses
                // the message as one it has never heard of, so the phone offers no field to type them in.
                add(CAP_TELL)
            }
            // The catalogue and starting choices must refer to the same account, even during a switch.
            val account = ClaudeAccounts.getInstance().currentId
            models(account)?.let { put("models", it) }
            // And what is chosen at the desk, so that a phone offering the same choice can start from
            // it rather than from an invention of its own. Empty fields travel as they are: empty means
            // "however Claude Code is configured here", which is a real answer and not a missing one.
            putJsonObject("prefs") {
                // What a new tab genuinely starts on rather than what was last picked in one: a phone
                // opening a conversation names the model in the request itself, and a request naming
                // the last pick would walk straight past a model pinned at the desk, or past the one the
                // chosen account was last left on (see StartingChoice).
                put("model", StartingChoice.model(account))
                put("effort", StartingChoice.effort(account))
                put("mode", ClaudePreferences.mode)
            }
            // And the models added by hand, beside the catalogue and for the same reason: the setting is
            // the machine's, not a project's. Told only as a fact of an open project, it never reached
            // the new chat of a project closed at the desk - that screen showed every model Claude Code
            // offers and not the one this machine's provider actually serves (reported from Windows).
            // The fact stays: for a project that is open it is live, while this is as fresh as the
            // last knock (see customModelsOf on the phone).
            putJsonArray("customModels") { ClaudePreferences.customModels.forEach { add(it) } }
            // Whether voice input is switched on here. A phone dictates with its own microphone but on this
            // machine's key, and this machine refuses it while the switch is off (see VoiceGrant) - so with it
            // off the phone hides the button rather than offering one that answers every press with "switched
            // off on the machine". Machine-wide like the two above; told again the moment it is flipped (see
            // VoiceDesk.setEnabled), not only on the next knock.
            put("voice", ClaudePreferences.voiceEnabled)
            putJsonArray("projects") {
                for ((key, attachment) in projects) {
                    if (attachment.project.isDisposed) continue

                    addJsonObject {
                        put("key", key)
                        put("name", attachment.project.name)
                        putJsonArray("sessions") {
                            for (tab in attachment.hub.tabs.tabs()) {
                                val snapshot = attachment.hub.snapshotOf(tab.id)
                                addJsonObject {
                                    put("id", tab.id)
                                    put("title", tab.title)
                                    /*
                                     * Where this tab sits in its family: the conversation the chain grew
                                     * out of, and how deep into it this one is.
                                     *
                                     * A fork is not a conversation like the others and a list that draws
                                     * it like one is lying about what it is: it carries its parent's
                                     * whole transcript, and answering in it is answering somewhere else.
                                     * The two fields are what the strip of tabs is grouped and indented
                                     * by, exactly as at the desk (see tabs.ts and the Header).
                                     */
                                    put("groupId", tab.groupId)
                                    put("depth", tab.depth)
                                    // Whether that name means anything yet. A phone writing the first
                                    // message into a tab has to name it, exactly as the panel does -
                                    // and this is what tells it the tab is still called "new session"
                                    // rather than something a person would recognise.
                                    put("titleSource", tab.titleSource)
                                    put("status", snapshot.status)
                                    put("awaitsYou", snapshot.awaitsYou)
                                    /*
                                     * What it is stopped for, and since when.
                                     *
                                     * The list on a phone is read to decide whether to get up, and
                                     * "waiting on you" alone does not answer that: a permission is one
                                     * tap and a plan is a page. The moment is what lets the same row say
                                     * "working · 2m 40s" or "done · 14:02" - counted against the clock
                                     * sent as `at` above, never against the phone's own (see
                                     * mobile/clock.ts).
                                     *
                                     * Both are a word and a number; what is actually being asked stays
                                     * inside the conversation, which is where somebody goes to read it.
                                     */
                                    if (snapshot.awaits.isNotEmpty()) put("awaits", snapshot.awaits)
                                    if (snapshot.changedAt > 0) put("since", snapshot.changedAt)
                                    /*
                                     * The work that outlives its turn. A request that raised background
                                     * agents ends its turn with the work only beginning, and a list going
                                     * by the status alone called it done while they worked on for half an
                                     * hour - the panel's own dot never did (see stillWorking in App.tsx).
                                     * How many are left, so the row can say it is them rather than the
                                     * conversation itself, and when the work began, so its counter does
                                     * not start over with every turn an agent's report raises (see
                                     * SessionSnapshot.workSince). Both absent while there is nothing to
                                     * say, which is also what an IDE older than them sends.
                                     */
                                    if (snapshot.pendingAgents.isNotEmpty()) put("agents", snapshot.pendingAgents.size)
                                    if (snapshot.workSince > 0) put("workSince", snapshot.workSince)
                                    // The other two states the panel's own dot has, so that one mark
                                    // means the same thing on both screens: work that is done, and a
                                    // conversation whose process died under it. Neither can be worked
                                    // out from status and awaitsYou - see SessionSnapshot.worked.
                                    put("worked", snapshot.worked)
                                    put("crashed", snapshot.crashed)
                                    // Which conversation stands behind the tab - so that a past one
                                    // picked in the history opens the tab it is already in rather than a
                                    // second one just like it (see tabHolding in feed/resume.ts). Known
                                    // from the first second for a resumed conversation and only once the
                                    // process has said so for a fresh one, which is the honest answer in
                                    // both cases: a conversation with no name yet is in no tab.
                                    attachment.hub.conversations.conversationIdOf(tab.id)?.let { put("conversation", it) }
                                    put("q", attachment.hub.lastSeq(tab.id))
                                }
                            }
                        }
                    }
                }
            }
            // Projects this IDE has open elsewhere in its history rather than on screen. A phone is
            // opened to start something as often as to answer something, and "the project I worked on
            // yesterday" is not on the list of open windows.
            putJsonArray("recents") {
                for ((key, recent) in closed) {
                    addJsonObject {
                        put("key", key)
                        put("name", recent.name)
                    }
                }
            }
        }

        return body
    }

    /** The first open project with a nonempty catalogue for this account. */
    private fun models(account: String): JsonArray? {
        for (attachment in projects.values) {
            if (attachment.project.isDisposed) continue

            val models = attachment.hub.modelsFor(account) ?: continue
            if (models.isNotEmpty()) return models
        }

        return null
    }

    /**
     * The projects this IDE remembers and does not have open, newest first.
     *
     * By an opaque key rather than by a path, exactly as an open project travels (see [projectKey]).
     * A phone has no use for where a project sits on disk, and a list of everything on somebody's
     * machine is precisely the sort of thing that must not leave it - not even inside a sealed body
     * that only their own phone can open. The paths stay here, in [recents], and the key is what comes
     * back in a request to open one.
     *
     * The list is what the platform's own "Recent Projects" shows, so nothing is reachable this way
     * that is not already one click away in the IDE.
     */
    private fun recentProjects(): Map<String, RecentProject> {
        val manager = RecentProjectsManager.getInstance()
        val open = projects.values.mapNotNull { it.project.basePath }.toSet()

        val found = LinkedHashMap<String, RecentProject>()

        // Deprecated, and used knowingly: what replaced it (RecentProjectsManagerBase.getRecentPaths) sits
        // in a class closed to plugins, and the marketplace refuses a version that calls into one. A
        // deprecated public method is the supported way to ask this question - see the verifier's
        // settings in build.gradle.kts.
        for (action in runCatching { manager.getRecentProjectsActions(false) }.getOrDefault(emptyArray())) {
            val reopen = action as? ReopenProjectAction ?: continue
            val path = reopen.projectPath
            if (path.isEmpty() || path in open) continue

            // The platform can leave the name out - what it calls the project is then the folder it sits
            // in, which is what the Recent Projects list shows in that case too.
            val name = reopen.projectName?.takeIf { it.isNotBlank() }
                ?: Path.of(path).fileName?.toString().orEmpty()

            found[recentKey(path)] = RecentProject(path = path, name = name)
        }

        recents.clear()
        recents.putAll(found.mapValues { it.value.path })

        return found
    }

    private class RecentProject(val path: String, val name: String)

    /**
     * A closed project's name on the wire: the same path always gives the same key, and the key gives
     * nothing away about the path.
     */
    private fun recentKey(path: String): String {
        val digest = java.security.MessageDigest.getInstance("SHA-256").digest(path.toByteArray(StandardCharsets.UTF_8))

        return "r-" + java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(digest).take(22)
    }

    /**
     * Send something to a paired device, sealed.
     *
     * Everything after pairing goes this way - the feed, the inventory, the answers. The one exception
     * is the pairing acknowledgement itself (see [sendPlain]), which cannot be sealed because it is
     * what hands the device the key.
     */
    private fun send(device: ByteArray, body: JsonObject, answer: Boolean = false) {
        val deviceId = Frame.encodeAddress(device)
        val bytes = body.toString().toByteArray(StandardCharsets.UTF_8)

        // Sealed and queued in one step (see RemoteOutbox.offerSealed).
        val queued = outbox.offerSealed(deviceId, answer) {
            sessions.seal(deviceId, to = device, from = state.address(), body = bytes)
        }

        if (!queued) {
            // Not paired, or revoked while this was being prepared. Dropping it is the whole of the
            // handling: there is nobody to tell.
            thisLogger().info("Nothing to seal with for $deviceId - frame dropped")
            return
        }

        link?.flush(::resyncFrame)
    }

    /**
     * "Whatever was on its way to you is gone - ask again from the number you have."
     *
     * Sent when that device's outgoing queue collapsed (see RemoteOutbox): everything waiting was
     * thrown away on purpose, and a device that is not told simply sits there. It used to be one frame
     * addressed to nobody - sixteen zero bytes - which the relay routed to an address no one holds, so
     * it reached no phone and none of them ever asked. That is what a conversation opened on a phone
     * and left blank looked like from this side: the journal was handed over, the queue gave up on it,
     * and the only word about that went into a hole.
     *
     * Sealed like anything else: a device whose session keys are not open gets nothing here - it has a
     * handshake to finish first, and that ends in a fresh subscription anyway.
     *
     * The memory of what the device was sent is let go when this marker has actually gone out, not here
     * (see RelayLink's onResyncSent and [startedAgain]): the facts among the frames thrown away were
     * counted as sent, and the knock the device answers this marker with would otherwise be greeted with
     * none of them. Not here because the marker is sealed on the first drain after the collapse and may
     * wait behind the answers the queue kept - a fact arriving meanwhile would be counted as sent again,
     * and dropped by the collapsed queue.
     */
    private fun resyncFrame(deviceId: String): ByteArray? {
        val address = runCatching { Frame.decodeAddress(deviceId) }.getOrNull() ?: return null

        return sessions.seal(
            deviceId,
            to = address,
            from = state.address(),
            body = """{"p":$PROTOCOL_VERSION,"k":"resync"}""".toByteArray(StandardCharsets.UTF_8),
        )
    }

    private fun announce(linkState: RelayLink.State) {
        thisLogger().info("The relay connection is now $linkState")

        // The whole state rather than this one field. A remoteState message is read as the complete
        // picture - the panel replaces what it holds with what arrives - so a message carrying only the
        // connection's state blanked the switch, the fingerprint, the paired devices and any pairing
        // half-done. On screen that was a panel saying "Connected" with the switch off and no way to
        // pair, which is how this was found.
        //
        // Reading it from the hub also settles which link speaks: broadcastRemoteState asks the agent
        // for its current one, so a link that has been superseded cannot announce its own death over a
        // healthy connection.
        announceRemoteState()
    }

    /**
     * One project's feed, as it goes to a phone.
     *
     * A device is sent what it asked for and nothing else: the conversation it is watching. The rest is
     * dropped here rather than queued - a phone reading one tab has no use for the other five, and
     * paying mobile data for them would be rude.
     */
    private inner class RelayClient(private val projectKey: String) : SessionClient {
        override val id = "${ClaudeSessionHub.RELAY_PREFIX}$projectKey"

        /**
         * Whose catch-up is passing through [deliver] right now, or null for the ordinary feed - see
         * [catchUp]. On the thread doing the handing over, because that is exactly how far it reaches:
         * the hub builds the batch and delivers it in the same call.
         *
         * The ADDRESS rather than a yes-or-no, and that is the whole of the fix for a conversation open
         * in two places. A catch-up is one device's private answer to "here is where I got to", and it
         * begins with "everything from your number is about to be restored" and ends with "and that is
         * all of it". Broadcast, those two land on a device that asked for neither: between them it
         * shows nothing at all, and if the closing one is lost on the way it shows nothing for ever.
         * That is exactly what "I opened the same chat on my laptop and the phone died" was.
         */
        private val catchingUp = ThreadLocal<String?>()

        /**
         * A fingerprint of the last of each project fact that genuinely went out, per device.
         *
         * The file list is refreshed once a minute and is four thousand paths long; the branch is
         * re-read as often and changes on the days one switches it. Sending either again unchanged is
         * a hundred and sixty kilobytes of somebody's mobile data per minute for no news at all.
         *
         * Per device rather than per project, which is what this was first and which was wrong in the
         * only case that matters: the facts reach a phone when it opens a conversation, so a second
         * phone joining after the first would have found them all "already sent" and drawn a composer
         * with no branch, no limits and no files.
         *
         * A fingerprint rather than the message: keeping four thousand paths per device per project
         * costs megabytes to save the same megabytes. Length together with the hash, so that two
         * different lists collide only by accident of both at once - and a collision costs a minute of
         * a stale branch, not a wrong one.
         *
         * Of the message as it LEAVES, cut down for a phone, rather than as it arrived - see the note
         * where the facts are gathered in [deliver].
         *
         * Let go of by [FactMemory], because a run puts its identifier into the slot: without that this
         * grows by a row for every run of every scenario for as long as the window is open.
         */
        private val sentFacts = ConcurrentHashMap<String, Long>()

        override fun deliver(messages: List<String>) {
            if (link == null) return

            val asker = catchingUp.get()
            val live = asker == null

            // Opening a past conversation puts its whole transcript through here, line by line, as it is
            // read off the disk - tens of thousands of them for a long one. The panel wants exactly that
            // and is on the same machine; a phone wants the conversation, not the reading of it, and
            // sending every line meant megabytes of mobile data to draw a screen that the end alone
            // would have drawn. So a replay travels no further than the journal, and when it is over the
            // phone is handed the result (see below).
            val sendable = if (live) messages.filterNot(RemoteFeed::isReplayLine) else messages

            /*
             * Who is told anything at all about this project, and it is two groups rather than one.
             *
             * The devices WATCHING it get everything: the feed of the conversation they asked for and
             * every fact, the heavy ones included. That is what a subscription is for.
             *
             * The devices merely on the line get the handful of facts that a screen about all the
             * projects is drawn from (see RemoteFeed.isOverview). A device holds one subscription, and
             * the first screen a phone opens on is about every project on every paired IDE - so
             * addressing those by subscription meant drawing them for at most one project, and for none
             * at all on a page that had just loaded.
             *
             * On the line rather than merely paired, and the same reading the inventory uses: a device
             * that has been switched off for a week must not have frames piled up for it in a queue that
             * is thrown away whole when it overflows (see RemoteOutbox). One that comes back says so,
             * and is greeted with the overview at once (see [greet]).
             */
            val watchers = subscriptions.filterValues { it.projectKey == projectKey }
            val told = if (asker != null) setOf(asker) else watchers.keys + devicesOnTheLine()
            if (told.isEmpty()) return

            /*
             * The project's facts, cut down for a phone once rather than once per device - and cut down
             * BEFORE the fingerprint below rather than after it, because what decides whether a fact is
             * worth sending has to be what actually goes out.
             *
             * A live scenario run is the case that makes the difference and the reason this moved. The
             * whole record changes four times a second - a word of a card's answer is a change - while
             * the trimmed one changes only when a step does (see RemoteFeed.trimmedRun). Fingerprinted
             * as it arrives, every beat of an hours-long run would be sealed and sent to a phone in
             * somebody's pocket; fingerprinted as it leaves, a run costs a frame per thing that happens.
             */
            val facts = sendable.mapNotNull { message ->
                RemoteFeed.projectFact(message)?.let { type ->
                    Fact(everyone = RemoteFeed.isOverview(type), outgoing = RemoteFeed.forPhone(type, message))
                }
            }

            // What a device was last sent goes with the device: a phone that was revoked, or switched
            // off, or moved to another project leaves a slot behind for every run it ever watched, and
            // nothing else here would ever take them away (see FactMemory). By who is being told
            // anything at all, because a device that moved keeps its place in the map under the same
            // address - asked as "still paired", half of this would never fire.
            FactMemory.prune(sentFacts, told)

            for (address in told) {
                val subscription = watchers[address]

                // Kept in the order they arrived in, which is the order a client draws them in (see
                // ClaudeSessionHub.PROJECT_ORDER): splitting them into two lists and joining those would
                // put a fact before the one it refers to.
                val theirs = facts.filter { subscription != null || it.everyone }.map { it.outgoing }

                val wanted = newFacts(address, theirs) +
                    (subscription?.let { one -> sendable.filter { RemoteFeed.wantedBy(it, one.sessionId) } }
                        ?: emptyList())
                if (wanted.isEmpty()) continue

                queue(address, wanted)
            }

            link?.flush(::resyncFrame)

            if (live) handOverReplayed(messages)
        }

        /**
         * The project's overview facts to one device, whether or not it is watching anything here.
         *
         * Apart from [deliver] because it answers a different question: that one is "something has
         * happened, who should hear it", this one is "somebody has just arrived, what do they not yet
         * know". Both go through [newFacts], so a device that already has them is sent nothing.
         */
        fun overviewTo(address: String, facts: List<String>) {
            if (link == null) return

            val theirs = facts.mapNotNull { message ->
                RemoteFeed.projectFact(message)
                    ?.takeIf(RemoteFeed::isOverview)
                    ?.let { type -> RemoteFeed.forPhone(type, message) }
            }

            val wanted = newFacts(address, theirs)
            if (wanted.isEmpty()) return

            queue(address, wanted)
            link?.flush(::resyncFrame)
        }

        /**
         * A device is starting again: forget everything it was last sent.
         *
         * A subscription is a page saying what it has, and a page that has just been loaded has nothing.
         * The memory below is per device and outlives the page - a phone reloaded in the morning kept
         * every fingerprint from the night before, so the facts it needed to draw its first screen were
         * all "already sent" and none of them went. What it cost was the screen a phone opens on: the
         * shelves, what is running, the branch, the limits, all silent until somebody at the desk
         * happened to change one of them.
         */
        fun forgetFacts(address: String) {
            sentFacts.keys.removeAll { key -> FactMemory.address(key) == address }
        }

        /**
         * Which of the project's facts this device has not already been sent unchanged.
         *
         * They go to every device watching something in this project rather than to whoever asked:
         * nobody asked - they arrive by themselves, exactly as they do for the panel, and a phone
         * cannot draw its composer without them.
         *
         * Remembered under a SLOT rather than under a message type, and the difference is the whole of
         * the saving on a scenario run (see RemoteFeed.Outgoing.slot). Two runs going side by side take
         * turns on the wire, so under one slot every frame differs from the one before it and none of them
         * is ever recognised as unchanged - which is four sealed frames a second into somebody's pocket
         * for as many hours as the work takes.
         */
        private fun newFacts(address: String, facts: List<RemoteFeed.Outgoing>): List<String> =
            facts.mapNotNull { (slot, message) ->
                val fingerprint = message.length.toLong() shl 32 or (message.hashCode().toLong() and 0xffffffffL)
                if (sentFacts.put(FactMemory.key(address, slot), fingerprint) == fingerprint) null else message
            }

        /**
         * An answer goes to every paired device rather than to whoever is watching what.
         *
         * It is asked for by one of them and belongs to no conversation - the list of a project's past
         * conversations, for instance - so the rule that decides the feed leaves it with no address at
         * all: a phone that asked for that list without already watching something in the project was
         * handed nothing, and its screen waited for a list that had been built and thrown away.
         *
         * Which device asked cannot be known here in any honest way: the answer is put together on a
         * pool thread, long after the request was read. Every device is the truthful address instead -
         * they are all paired with this IDE, all of them may ask this themselves, and one that did not
         * ask ignores it.
         */
        override fun answer(messages: List<String>) {
            if (link == null) return

            for (device in state.devices()) queue(device.id, messages, answers = true)

            link?.flush(::resyncFrame)
        }

        /**
         * To the one device that asked. Every other client is one device and takes the default.
         *
         * [asker] is the address a command arrived from (see the call to SessionCommands.handle), so an
         * answer that belongs to whoever asked has somewhere narrower to go than "everybody paired with
         * this project" - which for a minted Deepgram token is the difference between answering a
         * question and interrupting somebody else's sentence.
         */
        override fun answerOne(asker: String, messages: List<String>) {
            if (link == null) return
            if (state.devices().none { it.id == asker }) return

            queue(asker, messages, answers = true)
            link?.flush(::resyncFrame)
        }

        /**
         * Seal these messages for one device and put them in the queue out.
         *
         * [answers] for what answers a question of the device's own - nothing else could bring it back
         * if a collapse of the queue swept it away (see RemoteOutbox.offer). The outcome of an action on
         * a machine screen arrives with the feed rather than as an answer, and is marked by its type.
         */
        private fun queue(deviceId: String, messages: List<String>, answers: Boolean = false) {
            if (messages.isEmpty()) return
            val device = runCatching { Frame.decodeAddress(deviceId) }.getOrNull() ?: return

            for (message in messages) {
                val body = fitted(message) ?: continue
                val answer = answers || RemoteFeed.isOutcome(message)

                // Sealed and queued in one step (see RemoteOutbox.offerSealed).
                outbox.offerSealed(deviceId, answer) {
                    sessions.seal(deviceId, to = device, from = state.address(), body = body)
                }
            }
        }

        /**
         * One message as the body of a frame, shortened if it would not fit one.
         *
         * A frame over the relay's ceiling is not sent at all (see RelayLink.flush), and on a phone that is
         * a message simply missing from the conversation, with nothing anywhere saying so. The journal cuts
         * its monsters down already (see JournalTrim), but by characters and generously: a Russian answer
         * or a fleet's report with Russian previews weighs twice its characters on the wire. So what would
         * not fit is shortened the way the journal shortens - long text inside it cut and the cut said in
         * the text - rather than lost. Only what still does not fit after that is dropped.
         *
         * The tools' output goes first, as far down as it will go, and only then the words themselves: a
         * page of history with one long answer in it and a file read beside it fits once the file is cut,
         * and cutting the answer along with it would cost the phone the one thing it came for. The frame is
         * a hard ceiling, so the words are not spared to the end - an answer heavier than a frame is still
         * better cut and said so than missing. The note says so in its own words (JournalTrim.Reason.PHONE):
         * it is the road to the phone that cut it, and the IDE has the whole of it.
         */
        private fun fitted(message: String): ByteArray? {
            val whole = envelope(message)
            if (whole.size <= FRAME_BODY_BYTES) return whole

            // A diff the IDE worked out for a big edit can run to megabytes of short lines, which no trimming of
            // strings shortens; the phone has no revert to use it for, and the counts beside it stay (see
            // UndiffedEdits).
            UndiffedEdits.lightened(message)?.let { lighter ->
                val light = envelope(lighter)
                if (light.size <= FRAME_BODY_BYTES) return light
                return fitted(lighter)
            }

            for (spareWords in listOf(true, false)) {
                for (limit in PHONE_STRING_LIMITS) {
                    val shorter = envelope(
                        JournalTrim.trim(
                            message,
                            maxChars = 0,
                            maxStringChars = limit,
                            spareWords = spareWords,
                            reason = JournalTrim.Reason.PHONE,
                        ),
                    )
                    if (shorter.size <= FRAME_BODY_BYTES) return shorter
                }
            }

            thisLogger().info("A message of ${whole.size} bytes does not fit a frame even shortened - dropped")
            return null
        }

        private fun envelope(message: String): ByteArray =
            """{"p":$PROTOCOL_VERSION,"k":"event","pj":"$projectKey","b":$message}""".toByteArray(StandardCharsets.UTF_8)

        /**
         * Hand a device the end of one conversation, as the journal has it.
         *
         * Deliberately not the whole of it: what leaves here waits in a bounded queue, and a queue that
         * overflows is thrown away entire - which is how a long conversation opened on a phone used to
         * come up blank and stay blank (see ClaudeSessionHub.CatchUp and RemoteOutbox).
         */
        fun catchUp(asker: String, hub: ClaudeSessionHub, sessionId: String, since: Long) {
            // Saved and restored rather than cleared: this runs inside a live delivery when a replay
            // finishes (see [handOverReplayed]), and a nested catch-up must give the thread back the
            // state it borrowed.
            val outer = catchingUp.get()
            catchingUp.set(asker)
            try {
                hub.attach(id, mapOf(sessionId to since), ClaudeSessionHub.CatchUp.tailOf(sessionId))
            } finally {
                catchingUp.set(outer)
            }
        }

        /**
         * A past conversation has finished replaying into a tab somebody's phone is watching: now there
         * is something to show, and it is handed over whole rather than as the thousands of lines it was
         * built from. From zero, because a resumed tab holds a different conversation than it did a
         * second ago - the screen has to be replaced rather than added to.
         */
        private fun handOverReplayed(messages: List<String>) {
            val hub = projects[projectKey]?.hub ?: return
            val here = subscriptions.filterValues { it.projectKey == projectKey }

            // Every device watching that conversation, each with a catch-up of its own. The tab now
            // holds a different conversation than it did a second ago, so all of them have to replace
            // what is on screen - but a restore is addressed, and one batch shared between them is the
            // defect this whole rule exists to prevent.
            for (sessionId in RemoteFeed.replayed(messages, here.values.map { it.sessionId })) {
                for ((address, subscription) in here) {
                    if (subscription.sessionId != sessionId) continue
                    catchUp(address, hub, sessionId, since = 0)
                }
            }
        }
    }

    /**
     * Ring the phones that are not watching.
     *
     * The decision is made here rather than on the phone for two reasons, and the first is decisive:
     * the phone is asleep - that is the entire point of a notification. The second is that the text is
     * sealed here, so a relay that decided what was worth ringing about would be a relay that knew
     * what had happened.
     *
     * A device that is connected and reading gets nothing: it is already looking at the thing being
     * notified about, and a buzz for something on screen is how people learn to switch notifications
     * off.
     */
    private fun notify(sessionId: String, reason: String, target: String) {
        if (reason !in NotificationReasons.DEFAULT_ON) return

        val paired = state.devices()
        if (paired.isEmpty()) return

        val now = System.currentTimeMillis()
        val asleep = paired.filter { now - (lastHeard[it.id] ?: 0) > AWAKE_MS }
        if (asleep.isEmpty()) return

        val attachment = projects.values.firstOrNull { it.hub.tabs.contains(sessionId) } ?: return
        val title = NotificationReasons.title(reason, attachment.project.name, target)

        for (device in asleep) {
            val address = runCatching { Frame.decodeAddress(device.id) }.getOrNull() ?: continue

            val body = buildJsonObject {
                put("reason", reason)
                put("title", title)
                put("project", attachment.project.name)
                put("agentId", state.agentId())
                put("sessionId", sessionId)
            }

            // Sealed as a push from the start, rather than sealed as an envelope and relabelled after.
            // The header is what the tag covers, so the two are not the same frame: the worker on the
            // phone reads the header it received back as the additional data, and one that says
            // "envelope" where the seal said "push" opens nothing.
            // Sealed and queued in one step, like everything else (see RemoteOutbox.offerSealed): sealed
            // apart, a push could be queued after a revocation's farewell and go out behind it.
            outbox.offerUrgentSealed(device.id) {
                sessions.seal(
                    device.id,
                    to = address,
                    from = state.address(),
                    body = body.toString().toByteArray(StandardCharsets.UTF_8),
                    type = Frame.TYPE_PUSH,
                )
            }
        }

        link?.flush(::resyncFrame)
    }

    override fun dispose() {
        stop()
        projects.clear()
    }

    companion object {
        fun getInstance(): RemoteAgent = service()

        /**
         * The application protocol's version, agreed in the handshake. It moves only for a change that
         * breaks the other side: a new optional field or a new kind of frame that can be ignored does
         * not. Left to grow with every release it would be a number nobody could act on.
         */
        const val PROTOCOL_VERSION = 1

        /**
         * How much of a frame a sealed body may take: the relay's ceiling less the envelope's header and
         * the seal's tag (see Frame.HEADER_BYTES and Sealing).
         */
        private const val FRAME_BODY_BYTES = RelayLink.MAX_FRAME_BYTES - Frame.HEADER_BYTES - 16

        /**
         * How short the long text inside an oversized message is cut, tried in turn - see
         * RelayClient.fitted. The first keeps a readable page of a long answer; the second is for a message
         * made of a great many texts at once, a fleet's report of sixty agents among them.
         */
        private val PHONE_STRING_LIMITS = listOf(8 * 1024, 1024)

        /**
         * Opening a project without starting a conversation in it - see the caps list in [inventoryBody].
         *
         * One string in two places rather than a literal on each side: the phone spells it too (see
         * mobile/projects.ts), and a typo here is a feature that quietly stays off for everyone.
         */
        const val CAP_OPEN_BARE = "openBare"

        /** A message too big for one frame may arrive in parts - see [part]. Spelled in mobile/projects.ts too. */
        const val CAP_PARTS = "parts"

        /** Writing to the main thread of a going run - see ScenarioEngine.tell. Spelled in mobile/projects.ts too. */
        const val CAP_TELL = "tellHead"

        /**
         * "This machine no longer knows you." One word for every way of saying it - sealed at the moment
         * of the revocation, in the open when the device comes back afterwards or its key is gone from
         * the safe - because the phone acts on the same fact either way and a second spelling is a
         * second thing to get wrong.
         */
        const val REVOKED = "revoked"

        /** Where the relay lives unless someone points this at their own. */
        const val DEFAULT_RELAY = "wss://relay.mzpizote.com"

        /** -Dacc.remote.relay=ws://localhost:8080 on a sandbox run - see [enabled]. */
        const val RELAY_PROPERTY = "acc.remote.relay"

        private const val BEAT_SECONDS = 20L

        /**
         * How long a change waits for the ones that follow it. A turn's start, a permission and its
         * answer land within milliseconds of each other, and the phone only needs the result of all
         * three.
         */
        private const val INVENTORY_DEBOUNCE_MS = 200L

        /** How often a device may be told to start a new session - see [askForNewSession]. */
        private const val RESYNC_INTERVAL_MS = 5_000L

        /** How often a stranger's frame is worth a line, and how many strangers are remembered at all. */
        private const val STRANGER_QUIET_MS = 60_000L

        private const val STRANGERS_REMEMBERED = 256

        /**
         * The one answer that belongs to the project rather than to a conversation: its past ones.
         *
         * A device is otherwise sent only what it asked to watch (see RelayClient.deliver), and this
         * carries no session id to be matched against - so it would be filtered out on the way to the
         * very device that asked for it. It goes to every device watching this project, which in
         * practice is the one that asked: a list of a project's own conversations is not private from a
         * second phone that is already reading them.
         */


        /**
         * How recently a device must have said something to count as watching. Longer than the phone's
         * own heartbeat, so a moment of silence is not mistaken for a phone in a pocket.
         */
        private const val AWAKE_MS = 45_000L

        /**
         * A project's key as the relay-facing side names it. The platform's own location hash: stable
         * across restarts and not a path, so a project's place on disk does not travel even inside the
         * sealed body.
         */
        fun projectKey(project: Project): String = project.locationHash

        /**
         * Whether this address may be used at all.
         *
         * The host is parsed rather than matched as a prefix, and that is not fussiness: "ws://
         * localhost.example.com" starts with "ws://localhost" and belongs to somebody else entirely.
         * That shape of mistake reads as harmless and hands a third party the traffic.
         */
        fun isSecure(url: String): Boolean {
            val uri = runCatching { java.net.URI(url) }.getOrNull() ?: return false
            val host = uri.host ?: return false

            return when (uri.scheme) {
                "wss" -> true
                "ws" -> host == "localhost" || host == "127.0.0.1" || host == "::1"
                else -> false
            }
        }
    }
}
