package io.github.crmapache.amazingclaudecode.remote

import com.intellij.credentialStore.CredentialAttributes
import com.intellij.credentialStore.Credentials
import com.intellij.credentialStore.generateServiceName
import com.intellij.ide.passwordSafe.PasswordSafe
import com.intellij.testFramework.fixtures.BasePlatformTestCase
import java.util.Base64

/**
 * The keys of paired devices in the platform's own password safe.
 *
 * Run against the real one because its behaviour is the point: the safe the tests get is the in-memory
 * half of the KeePass store Windows uses, and it keeps one record per service name whatever the user
 * name says. A stand-in written here would only repeat what we believed about it.
 */
class RemoteKeysTest : BasePlatformTestCase() {

    private val agentId = "agent-under-test"

    private val devices = listOf("phone", "laptop", "tablet")

    override fun tearDown() {
        try {
            devices.forEach { RemoteKeys.forgetDevice(agentId, it) }
        } finally {
            super.tearDown()
        }
    }

    /** What the rest stands on: were the store ever to tell users apart, the tests below would prove nothing. */
    fun `test the store keeps one record per service name`() {
        keepUnderSharedName("phone")
        keepUnderSharedName("laptop")

        assertNull(keyOf("phone"))
        assertEquals("laptop", keyOf("laptop"))
    }

    fun `test every paired device keeps its own key`() {
        devices.forEach { RemoteKeys.rememberDevice(agentId, it, it.toByteArray()) }

        devices.forEach { assertEquals(it, keyOf(it)) }
    }

    fun `test letting one device go leaves the others their keys`() {
        devices.forEach { RemoteKeys.rememberDevice(agentId, it, it.toByteArray()) }

        RemoteKeys.forgetDevice(agentId, "laptop")

        assertEquals("phone", keyOf("phone"))
        assertNull(keyOf("laptop"))
        assertEquals("tablet", keyOf("tablet"))
    }

    fun `test a key kept under the old shared name still opens the door, and only for its own device`() {
        keepUnderSharedName("phone")

        RemoteKeys.rememberDevice(agentId, "laptop", "laptop".toByteArray())

        assertEquals("phone", keyOf("phone"))
        assertEquals("laptop", keyOf("laptop"))
        assertNull(keyOf("tablet"))
    }

    /** Left under the old name, the key of a device that was let go of would go on letting it in. */
    fun `test letting a device go takes its key under the old name too, and nobody else's`() {
        keepUnderSharedName("phone")

        RemoteKeys.forgetDevice(agentId, "laptop")
        assertEquals("phone", keyOf("phone"))

        RemoteKeys.forgetDevice(agentId, "phone")
        assertNull(keyOf("phone"))
    }

    private fun keyOf(deviceId: String): String? =
        RemoteKeys.deviceSecret(agentId, deviceId)?.toString(Charsets.UTF_8)

    /** The way every version before this one wrote it. */
    private fun keepUnderSharedName(deviceId: String) {
        val service = generateServiceName("Amazing Claude Code", "remote-device-$agentId")
        val secret = Base64.getEncoder().encodeToString(deviceId.toByteArray())
        PasswordSafe.instance.set(CredentialAttributes(service, deviceId), Credentials(deviceId, secret))
    }
}
