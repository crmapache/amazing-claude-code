package io.github.crmapache.amazingclaudecode.claude

import com.intellij.openapi.application.PathManager
import com.intellij.openapi.util.SystemInfo
import java.io.File
import java.nio.file.Path

/** How a test launches [FakeAgentProcess]: apart from it, since the process itself runs without the platform's classes. */
internal object FakeCli {

    /** As an executable a conversation launches by itself, the way npm installs the CLI. */
    fun file(vararg mode: String): File {
        val command = command(*mode).joinToString(" ") { "\"$it\"" }

        return File.createTempFile("fake-claude", if (SystemInfo.isWindows) ".cmd" else ".sh").apply {
            writeText(if (SystemInfo.isWindows) "@$command %*\r\n" else "#!/bin/sh\nexec $command \"$@\"\n")
            setExecutable(true)
            deleteOnExit()
        }
    }

    /** On the JVM running this test. */
    fun command(vararg mode: String): List<String> {
        val java = Path.of(System.getProperty("java.home"), "bin", if (SystemInfo.isWindows) "java.exe" else "java")
        // Its own classes and Kotlin's, and nothing else.
        val classpath = listOf(FakeAgentProcess::class.java, Unit::class.java)
            .joinToString(File.pathSeparator) { checkNotNull(PathManager.getJarPathForClass(it)) { "no path for $it" } }

        return listOf(java.toString(), "-cp", classpath, FakeAgentProcess::class.java.name, *mode)
    }
}
