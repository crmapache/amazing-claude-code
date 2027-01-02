package io.github.crmapache.amazingclaudecode.claude

import com.intellij.openapi.application.PathManager
import com.intellij.openapi.util.SystemInfo
import java.io.File
import java.io.FileDescriptor
import java.io.FileOutputStream
import java.io.OutputStream
import java.io.PrintStream
import java.nio.file.Path

/** The command that runs [FakeAgentProcess] in [mode]. */
internal fun fakeCommand(vararg mode: String): List<String> {
    val java = Path.of(System.getProperty("java.home"), "bin", if (SystemInfo.isWindows) "java.exe" else "java")
    // Its own classes and Kotlin's, and nothing else.
    val classpath = listOf(FakeAgentProcess::class.java, Unit::class.java)
        .joinToString(File.pathSeparator) { checkNotNull(PathManager.getJarPathForClass(it)) { "no path for $it" } }

    return listOf(java.toString(), "-cp", classpath, FakeAgentProcess::class.java.name, *mode)
}

/** [FakeAgentProcess] in [mode] as an executable a conversation launches by itself, the way npm installs the CLI. */
internal fun fakeCli(mode: String): File {
    val command = fakeCommand(mode).joinToString(" ") { "\"$it\"" }

    return File.createTempFile("fake-claude", if (SystemInfo.isWindows) ".cmd" else ".sh").apply {
        writeText(if (SystemInfo.isWindows) "@$command %*\r\n" else "#!/bin/sh\nexec $command \"$@\"\n")
        setExecutable(true)
    }
}

/**
 * A stand-in for the CLI as a process of its own, for [AgentPipesTest] and [CarryOnFlowTest]. What it reproduces is
 * how the real one uses its two pipes, and nothing else: run on the JVM the tests run on, so it behaves the same on
 * every system.
 */
object FakeAgentProcess {

    /** Ends a turn, then writes far more than any pipe holds before reading a single byte of its input. */
    const val FLOOD = "flood"

    /** Stays up and never reads its input - a CLI that has hung. */
    const val DEAF = "deaf"

    /** Says one line, and a moment later a turn's end and one more line in a chunk of their own; then stays up. */
    const val TWO_CHUNKS = "two-chunks"

    /** Answers every line of its input with [HEARD], saying whether it was a control request or a message. */
    const val ECHO = "echo"

    /**
     * Launched the way the CLI is, and answers `mcp_status` and `mcp_reconnect`: what follows this name says how, a word
     * per request and the last one from then on - a server's state, [REFUSED], [LATE] or [SILENT].
     */
    const val MCP = "mcp="

    /** An answer of [MCP] that is an error rather than a list. */
    const val REFUSED = "refused"

    /** An answer of [MCP] that keeps everything behind it waiting for two seconds, and is `pending` when it comes. */
    const val LATE = "late"

    /** No answer of [MCP] at all. */
    const val SILENT = "silent"

    /** [ECHO], but only once the file named after it exists - writes into it stand in the pipe until then. */
    const val LATE_ECHO = "late-echo"

    /** Closes its input at once and stays up: a write into it fails while the process is still there. */
    const val SHUT = "shut"

    /**
     * Launched the way the CLI is, with its arguments after this one: [DEAF] when they ask for a conversation, gone at
     * once for anything else (a look at `--help`).
     */
    const val CLI = "cli"

    /**
     * [CLI], but one that works: asked for a conversation it reads its input to the end, and to anything else (a look
     * at `--help`) it says `--setting-sources --input-format` and is gone. A flag a launch asks the file about (see
     * ClaudeExecutable.supportsFlag) and does not find in that line is left out.
     */
    const val LISTENING_CLI = "listening-cli"

    /** The subtype of the line [FLOOD], [ECHO] and [LATE_ECHO] answer every line of their input with. */
    const val HEARD = "heard"

    /** A turn's end, as the stream says it. */
    const val RESULT = """{"type":"result","subtype":"success","is_error":false,"result":"done"}"""

    /** About two megabytes: past any pipe's buffer, on Windows (4 KB) as on macOS and Linux (64 KB). */
    private const val FLOOD_LINES = 2_000

    @JvmStatic
    fun main(args: Array<String>) {
        // No buffering of our own: every line is a write into the pipe, and a full pipe stops this process right there.
        val out = PrintStream(FileOutputStream(FileDescriptor.out), false, Charsets.UTF_8)

        val mode = args.firstOrNull().orEmpty()
        if (mode.startsWith(MCP) && "--input-format" in args) mcp(out, mode.removePrefix(MCP).split("+"))

        when (mode) {
            FLOOD -> flood(out)
            DEAF -> Thread.sleep(Long.MAX_VALUE)
            TWO_CHUNKS -> twoChunks(out)
            ECHO -> echo(out)
            LATE_ECHO -> {
                while (!File(args[1]).exists()) Thread.sleep(20)
                echo(out)
            }
            SHUT -> {
                System.`in`.close()
                Thread.sleep(Long.MAX_VALUE)
            }
            CLI -> if ("--input-format" in args) Thread.sleep(Long.MAX_VALUE)
            LISTENING_CLI -> if ("--input-format" in args) {
                System.`in`.transferTo(OutputStream.nullOutputStream())
            } else {
                out.println("--setting-sources --input-format")
                out.flush()
            }
        }
    }

    private fun twoChunks(out: PrintStream) {
        out.println("""{"type":"system","subtype":"first"}""")
        out.flush()
        Thread.sleep(300)
        out.print("$RESULT\n" + """{"type":"system","subtype":"third"}""" + "\n")
        out.flush()
        Thread.sleep(Long.MAX_VALUE)
    }

    private fun mcp(out: PrintStream, answers: List<String>) {
        val input = System.`in`.bufferedReader(Charsets.UTF_8)
        var asked = 0
        while (true) {
            val line = input.readLine() ?: return
            if (!line.contains("\"mcp_status\"") && !line.contains("\"mcp_reconnect\"")) continue

            val id = line.substringAfter("\"request_id\":\"").substringBefore('"')
            val answer = answers.getOrElse(asked) { answers.last() }
            asked += 1
            if (answer == SILENT) continue
            if (answer == LATE) Thread.sleep(2_000)
            val state = if (answer == LATE) "pending" else answer
            out.println(
                if (answer == REFUSED) {
                    """{"type":"control_response","response":{"subtype":"error","request_id":"$id","error":"refused"}}"""
                } else {
                    """{"type":"control_response","response":{"subtype":"success","request_id":"$id",""" +
                        """"response":{"mcpServers":[{"name":"docs","status":"$state"}]}}}"""
                },
            )
            out.flush()
        }
    }

    private fun echo(out: PrintStream) {
        val input = System.`in`.bufferedReader(Charsets.UTF_8)
        while (true) {
            val line = input.readLine() ?: return
            val of = if (line.contains("\"control_request\"")) "control" else "message"
            out.println("""{"type":"system","subtype":"$HEARD","of":"$of"}""")
            out.flush()
        }
    }

    private fun flood(out: PrintStream) {
        out.println(RESULT)
        out.flush()

        val pad = "x".repeat(1_000)
        repeat(FLOOD_LINES) {
            out.println("""{"type":"system","subtype":"noise","pad":"$pad"}""")
            out.flush()
        }

        // Only now is its input read: the order of a CLI that is busy writing when a message comes in.
        val input = System.`in`.bufferedReader(Charsets.UTF_8)
        while (true) {
            val line = input.readLine() ?: return
            out.println("""{"type":"system","subtype":"$HEARD","length":${line.length}}""")
            out.flush()
        }
    }
}
