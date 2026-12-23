package io.github.crmapache.amazingclaudecode.stats

import com.intellij.openapi.util.Disposer
import java.nio.file.Files
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.TreeMap
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.double
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long

/**
 * What the statistics tab is handed, read back the way the panel reads it (StatisticsData in the webview's
 * protocol.ts): a figure that is not there is a zero, the days are the machine's, and the list of projects
 * holds every place the tokens went.
 */
class StatsPayloadTest {

    private val directory = Files.createTempDirectory("acc-payload")

    private val ledger = StatsLedger(directory.resolve("statistics.json"))

    private val zone = ZoneId.systemDefault()

    @AfterTest
    fun tearDown() {
        Disposer.dispose(ledger)
        directory.toFile().deleteRecursively()
    }

    private fun payload(projectKey: String = "p-one", now: Long = 1_000L): JsonObject =
        Json.parseToJsonElement(StatsPayload.build(ledger, projectKey, now)).jsonObject

    /** One project's record of one day, changed the way the collector changes it. */
    private fun day(projectKey: String, name: String, date: String, change: DayRecord.() -> Unit) {
        ledger.update { book -> ledger.day(book, projectKey, name, LocalDate.parse(date)).change() }
    }

    /** Tokens read out of one folder of transcripts: by project, and the same hours for the folder as a whole. */
    private fun transcripts(vararg projects: Pair<String, TokenProject>) {
        ledger.update { book ->
            val home = book.tokens.getOrPut("home") { TokenHome() }
            home.recordProjects(mapOf(*projects), at = 1L)
            val folder = TreeMap<Long, Long>()
            for ((_, project) in projects) project.hours.forEach { (hour, count) -> folder.merge(hour, count, Long::plus) }
            home.record(folder, at = 1L)
        }
    }

    private fun spent(name: String, vararg hours: Pair<Long, Long>) =
        TokenProject(name).apply { record(mapOf(*hours)) }

    /** The hour since the epoch that holds this local time - the unit the transcripts are counted in. */
    private fun hourAt(date: String, hour: Int): Long =
        LocalDate.parse(date).atTime(hour, 0).atZone(zone).toEpochSecond() / 3600

    private fun JsonObject.text(name: String): String = this[name]!!.jsonPrimitive.content

    private fun JsonObject.dayOf(date: String): JsonObject =
        this["days"]!!.jsonArray.map { it.jsonObject }.single { it.text("date") == date }

    @Test
    fun `a day carries the figures it has and leaves every zero out`() {
        day("p-one", "one", "2026-12-01") {
            turns = 3
            biggestEdit = 12
            tokensIn = 1_200L
            longestTurnMillis = 9_000L
            files += "a.kt"
            files += "b.kt"
        }

        val sent = payload().dayOf("2026-12-01")

        assertEquals(3, sent["turns"]!!.jsonPrimitive.int)
        assertEquals(12, sent["biggestEdit"]!!.jsonPrimitive.int)
        assertEquals(1_200L, sent["tokensIn"]!!.jsonPrimitive.long)
        assertEquals(9_000L, sent["longestTurnMillis"]!!.jsonPrimitive.long)
        assertEquals(2, sent["filesTouched"]!!.jsonPrimitive.int)
        assertEquals(0, sent["minutes"]!!.jsonPrimitive.int)
        // Nothing else: the panel reads a figure that is missing as nothing, so a zero is not sent, and the
        // record's own bookkeeping (when it was last written, the names of the files) stays in the IDE.
        assertEquals(
            setOf("date", "minutes", "turns", "biggestEdit", "tokensIn", "longestTurnMillis", "filesTouched"),
            sent.keys,
        )
    }

    @Test
    fun `the cost, the tools and the models go only when there are some`() {
        day("p-one", "one", "2026-12-01") { turns = 1 }
        day("p-one", "one", "2026-12-02") {
            cost = 0.25
            tools["Edit"] = 2
            tools["Bash"] = 1
            models["Opus"] = 4
        }

        val sent = payload()
        val quiet = sent.dayOf("2026-12-01")
        val busy = sent.dayOf("2026-12-02")

        assertNull(quiet["cost"])
        assertNull(quiet["tools"])
        assertNull(quiet["models"])
        assertEquals(0.25, busy["cost"]!!.jsonPrimitive.double)
        assertEquals(mapOf("Edit" to 2, "Bash" to 1), busy["tools"]!!.jsonObject.mapValues { it.value.jsonPrimitive.int })
        assertEquals(mapOf("Opus" to 4), busy["models"]!!.jsonObject.mapValues { it.value.jsonPrimitive.int })
    }

    @Test
    fun `the days are the machine's whichever project the tab is open in`() {
        day("p-one", "one", "2026-12-01") {
            turns = 2
            biggestEdit = 10
        }
        day("p-two", "two", "2026-12-01") {
            turns = 3
            biggestEdit = 40
        }
        day("p-two", "two", "2026-12-02") { turns = 1 }

        val sent = payload(projectKey = "p-one")

        assertEquals(listOf("2026-12-01", "2026-12-02"), sent["days"]!!.jsonArray.map { it.jsonObject.text("date") })
        // One day of that date, not one per project: the counts add up and the marks take the larger.
        val together = sent.dayOf("2026-12-01")
        assertEquals(5, together["turns"]!!.jsonPrimitive.int)
        assertEquals(40, together["biggestEdit"]!!.jsonPrimitive.int)
        // A day worked only in the other project is still the person's day.
        assertEquals(1, sent.dayOf("2026-12-02")["turns"]!!.jsonPrimitive.int)
    }

    @Test
    fun `the tab's own project is named, and a project the book has not seen yet has no name`() {
        day("p-one", "one", "2026-12-01") { turns = 1 }

        val known = payload(projectKey = "p-one")["project"]!!.jsonObject
        assertEquals("p-one", known.text("key"))
        assertEquals("one", known.text("name"))

        val fresh = payload(projectKey = "p-new")["project"]!!.jsonObject
        assertEquals("p-new", fresh.text("key"))
        assertEquals("", fresh.text("name"))
    }

    @Test
    fun `the projects are the ones opened and then the places only the transcripts know`() {
        val noon = hourAt("2026-12-01", 12)
        day("p-one", "one", "2026-12-01") { turns = 1 }
        day("p-two", "two", "2026-12-01") { turns = 1 }
        // Opened before its name was known - the transcripts have one for it.
        ledger.update { book -> book.project("p-unnamed", "") }
        transcripts(
            "p-one" to spent("one, as the transcripts call it", noon to 100L),
            "p-cli" to spent("worked on from a terminal", noon to 30L, noon + 24 to 5L),
            "p-unnamed" to spent("named by the transcripts", noon to 7L),
        )

        val projects = payload()["projects"]!!.jsonArray.map { it.jsonObject }

        assertEquals(listOf("p-one", "p-two", "p-unnamed", "p-cli"), projects.map { it.text("key") })
        assertEquals(
            listOf("one", "two", "named by the transcripts", "worked on from a terminal"),
            projects.map { it.text("name") },
        )
        val tokens = projects.associate { project ->
            project.text("key") to project["tokens"]!!.jsonObject.mapValues { it.value.jsonPrimitive.long }
        }
        assertEquals(mapOf("2026-12-01" to 100L), tokens["p-one"])
        // Opened, with no tokens anywhere: in the list all the same, with nothing spent.
        assertEquals(emptyMap<String, Long>(), tokens["p-two"])
        assertEquals(mapOf("2026-12-01" to 30L, "2026-12-02" to 5L), tokens["p-cli"])
    }

    @Test
    fun `the tokens go by day as twenty-four hours, and a day without any is left out`() {
        val morning = hourAt("2026-12-01", 9)
        val afternoon = hourAt("2026-12-01", 15)
        transcripts("p-one" to spent("one", morning to 300L, afternoon to 50L))

        val tokens = payload()["tokens"]!!.jsonObject

        assertEquals(setOf("2026-12-01"), tokens.keys)
        val hours = tokens["2026-12-01"]!!.jsonArray.map { it.jsonPrimitive.long }
        val expected = LongArray(24).apply {
            // The slot is the local hour the tokens' hour starts at - nine and three in the afternoon, or half
            // an hour earlier in a zone that is half an hour off.
            this[Instant.ofEpochSecond(morning * 3600).atZone(zone).hour] += 300L
            this[Instant.ofEpochSecond(afternoon * 3600).atZone(zone).hour] += 50L
        }
        assertEquals(expected.toList(), hours)
    }

    @Test
    fun `every achievement is listed, with the moments its tiers were reached`() {
        ledger.update { book -> book.earned["lines-written"] = TreeMap(mapOf(1 to 123L)) }

        val achievements = payload()["achievements"]!!.jsonArray.map { it.jsonObject }

        assertEquals(Achievements.ALL.map { it.id }, achievements.map { it.text("id") })

        // Earned once, it stays earned: the tier stands on what the book wrote down, not on today's figure.
        val earned = achievements.single { it.text("id") == "lines-written" }
        assertEquals(1, earned["tier"]!!.jsonPrimitive.int)
        assertEquals(5, earned["steps"]!!.jsonPrimitive.int)
        assertEquals(0L, earned["value"]!!.jsonPrimitive.long)
        assertEquals(50_000L, earned["line"]!!.jsonPrimitive.long)
        assertEquals(350_000L, earned["target"]!!.jsonPrimitive.long)
        assertEquals(mapOf("1" to 123L), earned["earned"]!!.jsonObject.mapValues { it.value.jsonPrimitive.long })

        // Nothing earned: no line it was earned for, and no moments.
        val locked = achievements.single { it.text("id") == "steady-hand" }
        assertEquals(0, locked["tier"]!!.jsonPrimitive.int)
        assertNull(locked["line"])
        assertEquals(3L, locked["target"]!!.jsonPrimitive.long)
        assertTrue(locked["earned"]!!.jsonObject.isEmpty())
    }

    @Test
    fun `the payload says what it is, when it was built and how many phones were paired`() {
        ledger.notePaired()
        ledger.notePaired()

        val before = LocalDate.now().toString()
        val sent = payload(now = 42L)
        val after = LocalDate.now().toString()

        assertEquals("statistics", sent.text("type"))
        assertEquals(42L, sent["now"]!!.jsonPrimitive.long)
        assertEquals(ledger.read { it.since }, sent["since"]!!.jsonPrimitive.long)
        assertTrue(sent.text("today") == before || sent.text("today") == after)
        assertEquals(2, sent["devicesPaired"]!!.jsonPrimitive.int)
        assertTrue(sent.text("ide").isNotBlank())
        assertTrue((sent["tokensReading"] as JsonPrimitive).booleanOrNull != null)
    }
}
