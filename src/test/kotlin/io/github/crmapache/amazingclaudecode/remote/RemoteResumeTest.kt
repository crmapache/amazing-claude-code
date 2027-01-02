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
