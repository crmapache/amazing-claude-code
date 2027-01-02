package io.github.crmapache.amazingclaudecode.remote

import com.intellij.testFramework.fixtures.BasePlatformTestCase
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put

/**
 * What a device asking to come back is answered, by what this agent still holds of it.
 *
 * Two things decide it, the list and the key, and either can be there without the other: a key can be
 * lost from the safe, and one can outlive a revocation made by a version that did not know its name.
 */
class RemoteResumeTest : BasePlatformTestCase() {

    private val agent get() = RemoteAgent.getInstance()

    private val state get() = RemoteState.getInstance()

    private val address = ByteArray(Frame.ADDRESS_BYTES) { 7 }

    private val deviceId = Frame.encodeAddress(address)

    override fun tearDown() {
        try {
            agent.revoke(deviceId)
            agent.outbox.clear()
            state.resetIdentity()
        } finally {
            super.tearDown()
        }
    }

    fun `test a device on the list with its key is let back in`() {
        list()
        keepKey()

        assertEquals("sessionAck", answer())
    }

    fun `test a device on the list whose key is gone is told to pair again`() {
        list()

        assertEquals(RemoteAgent.REVOKED, answer())
    }

    fun `test a key left behind does not let a revoked device in`() {
        state.noteRevoked(deviceId)
        keepKey()

        assertEquals(RemoteAgent.REVOKED, answer())
    }

    fun `test a stranger learns nothing, whatever is in the safe`() {
        assertNull(answer())

        keepKey()

        assertNull(answer())
    }

    /**
     * Every connection of a phone runs on keys of its own, and the line paces itself: what was still
     * waiting under the old ones would go out first, hundreds of frames the phone cannot open.
     */
    fun `test new keys drop what was sealed with the old ones`() {
        list()
        keepKey()
        resume()
        val keys = resume()

        // Offered is not proven: until a frame opens under the new keys, the old ones are in use.
        agent.outbox.offer(deviceId, "under-old-keys".toByteArray())
        assertEquals(1, agent.outbox.size())

        agent.receive(sealedByDevice(keys))

        assertEquals(0, agent.outbox.size())
    }

    /** A handshake carried through on the device's side: the keys it ends up with. */
    private fun resume(): Pairing.Session {
        val ephemeral = RemoteKeys.generate()
        val devicePub = RemoteKeys.encodePublic(ephemeral.public)
        agent.sessionInit(address, buildJsonObject { put("ephemeralPub", devicePub) })

        val frame = agent.outbox.drain({ null }).single().frame
        val ack = Json.parseToJsonElement(Frame.parse(frame, frame.size).body.toString(Charsets.UTF_8)).jsonObject
        val agentPub = ack.getValue("ephemeralPub").jsonPrimitive.content

        return Pairing.resume(
            auth = ByteArray(32),
            ephemeralSecret = RemoteKeys.agree(ephemeral.private, RemoteKeys.decodePublic(agentPub)!!),
            agentId = state.agentId(),
            deviceId = deviceId,
            agentEphemeralPub = agentPub,
            deviceEphemeralPub = devicePub,
        )
    }

    /** A frame of a kind the agent does not know: it opens, and nothing is queued in answer to it. */
    private fun sealedByDevice(keys: Pairing.Session): Frame.Envelope {
        val header = Frame.build(Frame.TYPE_SEALED, state.address(), address, 1, ByteArray(0))
        val body = Sealing.seal(keys.toAgent, keys.noncePrefixToAgent, 1, header, """{"k":"hello"}""".toByteArray())
        val frame = Frame.build(Frame.TYPE_SEALED, state.address(), address, 1, body)
        return Frame.parse(frame, frame.size)
    }

    private fun list() = state.remember(RemoteState.Device().apply { id = deviceId })

    private fun keepKey() = RemoteKeys.rememberDevice(state.agentId(), deviceId, ByteArray(32))

    /** The kind of the one frame sent back, or null for silence. */
    private fun answer(): String? {
        val offer = buildJsonObject {
            put("k", "sessionInit")
            put("ephemeralPub", RemoteKeys.encodePublic(RemoteKeys.generate().public))
        }
        agent.sessionInit(address, offer)

        val frame = agent.outbox.drain({ null }).singleOrNull()?.frame ?: return null
        val body = Frame.parse(frame, frame.size).body.toString(Charsets.UTF_8)
        return Json.parseToJsonElement(body).jsonObject["k"]?.jsonPrimitive?.content
    }
}
