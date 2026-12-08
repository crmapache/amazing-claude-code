package io.github.crmapache.amazingclaudecode.claude

import com.intellij.openapi.application.PathManager
import com.intellij.testFramework.fixtures.BasePlatformTestCase
import java.io.File

/**
 * Where an IDE raised by the tests keeps a project's tabs (see TabMemory.liveRoot).
 *
 * A test that opens a project raises the session hub, and the tab memory with it. Kept in the home directory the way a
 * real IDE keeps it, every run of the tests left a file of a randomly named test project in the person's own folder.
 */
class TabMemoryUnderTestsTest : BasePlatformTestCase() {

    fun testATestIdeKeepsTheTabsInItsOwnSystemFolder() {
        val file = TabMemory.fileFor(project.basePath).canonicalFile
        val system = File(PathManager.getSystemPath()).canonicalFile
        val home = File(System.getProperty("user.home"), ".amazing-claude-code").canonicalFile

        assertTrue("kept at $file", file.path.startsWith(system.path + File.separator))
        assertFalse("kept at $file", file.path.startsWith(home.path + File.separator))
    }
}
