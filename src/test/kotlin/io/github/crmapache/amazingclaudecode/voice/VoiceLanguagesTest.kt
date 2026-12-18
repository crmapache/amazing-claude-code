package io.github.crmapache.amazingclaudecode.voice

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * The language dictation listens in is a code sent to nova-3 as it is, and a code it refuses fails the whole
 * dictation at the handshake. So whatever the settings file holds is kept only while it is a code the list
 * offers, and the list itself is written so that the screen built from it (VoiceDesk.configBody: the
 * multilingual option first, then the list in its own order) shows every language once.
 */
class VoiceLanguagesTest {

    @Test
    fun `a saved language the list offers is kept as it is`() {
        for (language in VoiceLanguages.ALL) {
            assertEquals(language.code, VoiceLanguages.sanitize(language.code))
        }
        assertEquals("multi", VoiceLanguages.sanitize("multi"))
    }

    /** An empty setting is a fresh install; the others are a settings file edited by hand. */
    @Test
    fun `anything else is heard as English`() {
        for (code in listOf("", "klingon", "en_US", "ru-RU", "multilingual", " ru")) {
            assertFalse(VoiceLanguages.supported(code), code)
            assertEquals("en", VoiceLanguages.sanitize(code), code)
        }
    }

    /** The fallback is sent to Deepgram like any saved code, so it has to be one nova-3 takes. */
    @Test
    fun `the fallback is a language the list offers`() {
        assertEquals("en", VoiceLanguages.DEFAULT)
        assertTrue(VoiceLanguages.ALL.any { it.code == VoiceLanguages.DEFAULT })
    }

    /** The screen puts it ahead of the list, so a copy inside the list would show it twice. */
    @Test
    fun `the multilingual option is the stream's own code and stays out of the list`() {
        assertEquals(DeepgramStream.MULTILINGUAL, VoiceLanguages.MULTI.code)
        assertTrue(VoiceLanguages.supported(VoiceLanguages.MULTI.code))
        assertFalse(VoiceLanguages.ALL.any { it.code == VoiceLanguages.MULTI.code })
    }

    @Test
    fun `every language is offered once`() {
        val codes = VoiceLanguages.ALL.map { it.code }
        assertEquals(codes.distinct(), codes)
    }

    /** The panel shows the list as it comes, so a language added at the end would stand out of place. */
    @Test
    fun `the list reads in the order of its codes`() {
        val codes = VoiceLanguages.ALL.map { it.code }
        assertEquals(codes.sorted(), codes)
    }

    /**
     * A language, then maybe a region after a hyphen, as nova-3 takes it: `en-US`, `es-419`, `zh-HK`.
     * An underscore or a capitalised language would be a code nobody can dictate in.
     */
    @Test
    fun `every code is written the way nova-3 takes it`() {
        val shape = Regex("[a-z]{2,3}(-([A-Z]{2}|[0-9]{3}))?")
        for (language in VoiceLanguages.ALL) {
            assertTrue(shape.matches(language.code), language.code)
        }
    }

    /** The screen shows both names, the language's own and the English one, and searches by either. */
    @Test
    fun `every language carries both its names`() {
        for (language in VoiceLanguages.ALL + VoiceLanguages.MULTI) {
            assertTrue(language.native.isNotBlank() && language.native == language.native.trim(), language.code)
            assertTrue(language.english.isNotBlank() && language.english == language.english.trim(), language.code)
        }
    }
}
