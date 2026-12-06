package io.github.crmapache.amazingclaudecode.voice

import kotlin.test.Test
import kotlin.test.assertEquals

/**
 * How a refused token request is read.
 *
 * A key without the member role transcribes at the desk and is told 403 when the phone asks for a token;
 * read as a refused key, that sent people to replace a key that works.
 */
class DeepgramAccountTest {

    @Test
    fun `a key Deepgram does not know is a refused key`() {
        assertEquals(DeepgramAccount.Grant.Rejected, DeepgramAccount.refusedGrant(401))
    }

    @Test
    fun `a known key without the role to mint tokens is its own refusal`() {
        assertEquals(DeepgramAccount.Grant.Forbidden, DeepgramAccount.refusedGrant(403))
    }
}
