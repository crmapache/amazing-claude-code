package io.github.crmapache.amazingclaudecode.toolwindow

import com.intellij.ide.BrowserUtil
import com.intellij.ide.ui.LafManagerListener
import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationActivationListener
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ModalityState
import com.intellij.openapi.diagnostic.thisLogger
import com.intellij.openapi.editor.colors.EditorColorsListener
import com.intellij.openapi.editor.colors.EditorColorsManager
import com.intellij.openapi.keymap.Keymap
import com.intellij.openapi.keymap.KeymapManagerListener
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.openapi.wm.IdeFrame
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowAnchor
import com.intellij.openapi.wm.ToolWindowManager
import com.intellij.openapi.wm.WindowManager
import com.intellij.openapi.wm.ex.ToolWindowManagerListener
import com.intellij.ui.components.BrowserLink
import com.intellij.ui.components.JBLabel
import com.intellij.ui.components.JBPanel
import com.intellij.util.Alarm
import com.intellij.util.ui.JBUI
import io.github.crmapache.amazingclaudecode.AccBundle
import io.github.crmapache.amazingclaudecode.claude.ClaudePreferences
import io.github.crmapache.amazingclaudecode.claude.ClaudeSessionHub
import io.github.crmapache.amazingclaudecode.claude.HostOs
import io.github.crmapache.amazingclaudecode.claude.SessionClient
import io.github.crmapache.amazingclaudecode.claude.SettingSources
import io.github.crmapache.amazingclaudecode.claude.accounts.ClaudeAccounts
import io.github.crmapache.amazingclaudecode.claude.terminal.ResumeLine
import io.github.crmapache.amazingclaudecode.editor.EditorContext
import io.github.crmapache.amazingclaudecode.editor.OpenInEditor
import io.github.crmapache.amazingclaudecode.editor.SelectionReference
import io.github.crmapache.amazingclaudecode.feedback.DiagnosticsLog
import io.github.crmapache.amazingclaudecode.feedback.FeedbackDesk
import io.github.crmapache.amazingclaudecode.sound.AlertSounds
import io.github.crmapache.amazingclaudecode.usage.UsageFeatures
import io.github.crmapache.amazingclaudecode.usage.UsageReporter
import io.github.crmapache.amazingclaudecode.voice.VoiceDesk
import io.github.crmapache.amazingclaudecode.webview.BrowserLoss
import io.github.crmapache.amazingclaudecode.webview.DraftImages
import io.github.crmapache.amazingclaudecode.webview.FilePicker
import io.github.crmapache.amazingclaudecode.webview.IdeTypography
import io.github.crmapache.amazingclaudecode.webview.ImageDownloads
import io.github.crmapache.amazingclaudecode.webview.PanelTheme
import io.github.crmapache.amazingclaudecode.webview.PastedFiles
import io.github.crmapache.amazingclaudecode.webview.SessionMenu
import io.github.crmapache.amazingclaudecode.webview.WebviewClipboard
import io.github.crmapache.amazingclaudecode.webview.WebviewFileDrop
import io.github.crmapache.amazingclaudecode.webview.WebviewHost
import java.awt.BorderLayout
import java.awt.Component
import java.awt.GraphicsEnvironment
import java.awt.event.HierarchyEvent
import java.awt.event.HierarchyListener
import javax.swing.Box
import javax.swing.BoxLayout
import javax.swing.JButton
import javax.swing.JComponent
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.add
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import kotlinx.serialization.json.putJsonArray
import kotlinx.serialization.json.putJsonObject

/**
 * The panel's contents: the interface in a browser, and the window's own half of the conversation with
 * it.
 *
 * The conversations themselves no longer live here - they belong to the project (see
 * [ClaudeSessionHub]), and this panel is one of the hub's clients rather than its owner. That is what
 * lets a turn carry on while the panel is closed, and what lets a second client - a phone - see the
 * same feed.
 *
 * What is left here is what genuinely needs a window: the embedded browser, the file chooser and drag
 * and drop, the clipboard, the cursor, the fonts and the dock side, and the sounds - because only a
 * window knows whether anyone is looking at it.
 */
internal class ClaudePanel(
    private val project: Project,
    private val toolWindow: ToolWindow,
    private val parentDisposable: Disposable,
) {

    val component: JComponent

    /**
     * The language setting changed somewhere on this machine - see ClaudePanels.everyPanel.
     *
     * Everything that carries it to a screen goes through the hub, and the hub belongs to one project:
     * the window that made the change is not the only one that has to hear about it.
     */
    fun localeChanged() = hub.catalog.sendLocale()

    /** The same, for the voice input settings - they are the machine's too (see VoiceDesk). */
    fun voiceSettingsChanged() = voice.sendConfig()

    /**
     * The same, for the theme and the text size. Nothing about them goes through the hub at all - they are
     * this window's zoom and this window's page - so every window is told directly.
     */
    fun appearanceChanged() {
        sendTheme()
        sendTypography()
    }

    /** The same, for whether a message carries what the editor shows (see EditorContext). */
    fun shareEditorChanged() {
        webview?.send(
            buildJsonObject {
                put("type", "shareEditor")
                put("on", ClaudePreferences.shareEditor)
            }.toString(),
        )
    }

    /** The same, for whether the text fields check spelling (see ClaudePreferences.spellcheck). */
    fun spellcheckChanged() {
        webview?.send(
            buildJsonObject {
                put("type", "spellcheck")
                put("on", ClaudePreferences.spellcheck)
            }.toString(),
        )
    }

    /** The same, for whether the feed has its timeline (see ClaudePreferences.timeline). */
    fun timelineChanged() {
        webview?.send(
            buildJsonObject {
                put("type", "timeline")
                put("on", ClaudePreferences.timeline)
            }.toString(),
        )
    }

    /** The same, for whether the tabs come back after a restart (see TabMemory). */
    fun restoreTabsChanged() {
        webview?.send(
            buildJsonObject {
                put("type", "restoreTabs")
                put("on", ClaudePreferences.restoreTabs)
            }.toString(),
        )
    }

    /**
     * The same, for the anonymous usage report: the answer to the question and when a report last went.
     * Read off the machine's file each time rather than held here - another IDE may have answered.
     */
    fun usageChanged() {
        ApplicationManager.getApplication().executeOnPooledThread {
            val state = UsageReporter.getInstance().snapshot()
            webview?.send(
                buildJsonObject {
                    put("type", "usageStats")
                    put("consent", state.consent.wire)
                    put("lastSent", state.lastSent)
                }.toString(),
            )
        }
    }

    /**
     * Whether the panel is still alive. The platform answers that same question only in a deprecated
     * way, while a checked disposable answers it itself: it dies with its parent and from that moment
     * on honestly says "I am gone".
     */
    private val alive = Disposer.newCheckedDisposable(parentDisposable)

    /** Put in place on the IDE's thread, possibly long after the panel opened, and read from every other one. */
    @Volatile
    private var webview: WebviewHost? = null

    private val hub = ClaudeSessionHub.getInstance(project)

    /**
     * The panel as the hub sees it. The messages arrive as a batch and go straight into the browser's
     * own queue, which already coalesces a frame's worth into one call and cuts oversized ones into
     * pieces (see WebviewHost) - a second such layer here would only argue with it over the order.
     */
    private val client = object : SessionClient {
        override val id = "${ClaudeSessionHub.PANEL_PREFIX}${System.identityHashCode(this@ClaudePanel)}"

        /** This one is the IDE - whatever a person may do at the keyboard, it may ask for. */
        override val isLocal = true

        override fun deliver(messages: List<String>) {
            val host = webview ?: return
            for (message in messages) host.send(message)
        }
    }

    /**
     * The feedback screen's side of the house: the debug report it offers to copy (see FeedbackDesk). It
     * answers through this window rather than through the hub - what it does belongs to no conversation.
     */
    private val feedback = FeedbackDesk(project, hub) { message -> webview?.send(message) }

    /**
     * Voice input's side of the house: the microphone, the Deepgram key and the hotkeys (see VoiceDesk).
     * It answers through this window for the same reason the feedback screen does - what it does belongs
     * to no conversation, and this is the one door a paired phone cannot reach.
     */
    private val voice = VoiceDesk(project) { message -> webview?.send(message) }

    /** When something was last dropped into the panel with the mouse - see [attachDropped]. */
    @Volatile
    private var lastDropAt = 0L

    /** Whether a file is being held over the panel right now - see [sendFileDrag]. */
    @Volatile
    private var fileDragOver = false

    init {
        component = if (WebviewHost.isSupported()) {
            buildWebview()
        } else {
            buildUnsupportedNotice()
        }

        hub.register(client)
        ClaudePanels.getInstance(project).register(this, parentDisposable)
        // The hotkeys need a panel to put a dictation into, and this is the moment one exists.
        voice.opened(parentDisposable)
        Disposer.register(parentDisposable) {
            hub.detach(client.id)
            hub.auth.stopPolling()
        }
        watchDockAnchor()
        watchTypography()
        watchIdeActivation()
        watchEditor()
        watchKeymap()
    }

    /**
     * One of the panel's keys was pressed with the focus in it (see PanelKeys). What it does to the tabs
     * and the field is the page's business: only the page knows the strip's order, which tab is working,
     * and what stands in the field.
     */
    private fun pressPanelKey(command: PanelKeys.Command) {
        hub.stats.noteFeature("panel_keys")
        webview?.send(
            buildJsonObject {
                put("type", "panelKey")
                put("command", command.wire)
            }.toString(),
        )
    }

    /** The keys the panel's actions answer to, for the page to draw them (see PanelKeys.message). */
    private fun sendPanelKeys() {
        webview?.send(PanelKeys.message())
    }

    /**
     * A key rebound in Settings | Keymap, or another keymap chosen: the hints and the cheat sheet must name
     * the key that works now. Any change at all is answered - the three tab keys follow the IDE's own tab
     * actions, so a change to Close Tab is a change to ours without our id being named in it.
     */
    private fun watchKeymap() {
        if (frame == null) return
        ApplicationManager.getApplication().messageBus.connect(parentDisposable).subscribe(
            KeymapManagerListener.TOPIC,
            object : KeymapManagerListener {
                override fun activeKeymapChanged(keymap: Keymap?) = sendPanelKeys()

                override fun shortcutsChanged(keymap: Keymap, actionIds: Collection<String>, fromSettings: Boolean) =
                    sendPanelKeys()
            },
        )
    }

    /**
     * The file in front of the person and the lines selected in it, for the chip in the field (see
     * EditorContext). Only this window hears it, not the hub: it is about the editor beside this panel, and a
     * phone across the city has nothing beside it - which is also why a phone's message never carries it
     * (see ClaudeSessionHub.prompt).
     */
    private fun watchEditor() {
        if (frame == null) return
        EditorContext.getInstance(project).watch(parentDisposable, ::sendEditorContext)
    }

    private fun sendEditorContext(snapshot: EditorContext.Snapshot? = EditorContext.getInstance(project).now()) {
        webview?.send(
            buildJsonObject {
                put("type", "editorContext")
                if (snapshot != null) put("context", EditorContext.descriptor(snapshot))
            }.toString(),
        )
    }

    /** Whether the interface has said a single word to us - see [watchForSilence]. */
    private var pageSpoke = false

    /**
     * The panel's own frame, holding either the interface or the notice about it never arriving.
     *
     * An ordinary BorderLayout with one child, and the child is swapped by hand. A CardLayout was the
     * obvious way to hold two faces and is the wrong one here: it hides every card but the shown one,
     * and an embedded browser hidden at the moment it is being built comes up as an empty rectangle -
     * which is precisely the failure this whole notice exists to explain. Verified live, both ways.
     */
    private var frame: JBPanel<JBPanel<*>>? = null

    /** What the browser in the frame lives as long as - see [rebuildWebview]. */
    private var hostDisposable: Disposable? = null

    private fun buildWebview(): JComponent {
        val frame = JBPanel<JBPanel<*>>(BorderLayout())
        this.frame = frame

        // Before the face is chosen: news coming between the two would reach nobody, and a notice about a
        // browser that has answered since would stay up for good.
        BrowserLoss.watch(parentDisposable, ::browserChanged)

        // A panel opened after the IDE's browser has stopped (another project, say) builds no browser of
        // its own: there is no server left to build it in (see BrowserLoss).
        // Nor does one opened while the browser does not answer: it would be the IDE's thread waiting for it.
        val face = when {
            BrowserLoss.happened -> buildBrowserStoppedNotice()
            BrowserLoss.unresponsive -> buildBrowserUnresponsiveNotice()
            else -> newHost()
        }
        frame.add(face, BorderLayout.CENTER)

        return frame
    }

    /** A browser with everything a browser in this panel carries, under a lifetime of its own. */
    private fun newHost(): JComponent {
        val lifetime = Disposer.newDisposable(parentDisposable, "Amazing Claude Code panel browser")
        hostDisposable = lifetime

        val host = WebviewHost(
            lifetime,
            PanelTheme.current(),
            onSessionIdCopied = { hub.stats.noteFeature("session_info") },
            onPageLost = { ApplicationManager.getApplication().invokeLater({ pageLost() }, ModalityState.any()) },
        ) { message -> handleWebviewMessage(message) }
        webview = host

        // The offscreen page still reports document.visibilityState == "visible" when the tool
        // window is closed. Watch the actual component, including a change of its parent's visibility.
        val component = host.component
        val visibility = HierarchyListener { event ->
            if (event.changeFlags and HierarchyEvent.SHOWING_CHANGED.toLong() != 0L) sendPanelVisibility()
        }
        component.addHierarchyListener(visibility)
        Disposer.register(lifetime) { component.removeHierarchyListener(visibility) }

        // Dragging files into the panel: inside the IDE that goes past the embedded browser, so we take
        // it here - see WebviewFileDrop.
        WebviewFileDrop.install(
            component = host.component,
            parentDisposable = lifetime,
            onDragging = ::sendFileDrag,
            onDropped = ::attachDropped,
        )

        // The tab keys and Queue: the IDE has the keyboard before the browser does, so they are its
        // actions, held by the browser while the focus is in it (see PanelKeys).
        PanelKeys.install(host.component, lifetime, ::pressPanelKey)

        pageSpoke = false
        watchForSilence(lifetime)

        return host.component
    }

    /**
     * Throw the browser away and build another - what the button under a page that kept crashing does.
     *
     * A new browser rather than the old one put back: a browser taken out of the tree comes back as an empty
     * rectangle (see "ready" in handleWebviewMessage). The new page is handed every conversation when it says
     * it is ready, the same way a page reloaded from the crash screen is.
     */
    private fun rebuildWebview() {
        if (alive.isDisposed) return
        if (BrowserLoss.happened) {
            browserChanged()
            return
        }

        hostDisposable?.let(Disposer::dispose)
        webview = null
        // A browser that does not answer is not asked for a new page: that waits until it does (see browserChanged).
        show(if (BrowserLoss.unresponsive) buildBrowserUnresponsiveNotice() else newHost())
    }

    /**
     * The IDE's browser as a whole has stopped, does not answer, or answers again - see BrowserLoss.
     *
     * A browser that does not answer stays where it is, with the words above it: it may only be busy, it goes
     * on by itself when it is done, and taken out of the frame it would come back as an empty rectangle.
     */
    private fun browserChanged() {
        if (alive.isDisposed) return

        when {
            BrowserLoss.happened -> show(buildBrowserStoppedNotice())
            // Opened or built again while the browser did not answer, and so still without one of its own.
            webview == null -> if (!BrowserLoss.unresponsive) show(newHost())
            else -> showUnresponsive()
        }
    }

    /** The words above the browser, there for as long as it does not answer. A notice in its place has words of its own. */
    private fun showUnresponsive() {
        val frame = frame ?: return

        shown(BorderLayout.NORTH)?.let(frame::remove)
        if (BrowserLoss.unresponsive && shown(BorderLayout.CENTER) === webview?.component) {
            frame.add(buildBrowserUnresponsiveNotice(), BorderLayout.NORTH)
        }
        frame.revalidate()
        frame.repaint()
    }

    private fun shown(where: String): Component? = (frame?.layout as? BorderLayout)?.getLayoutComponent(where)

    /** The page kept dying and is no longer brought back by itself - see PageCrashes. */
    private fun pageLost() {
        if (alive.isDisposed || BrowserLoss.happened) return
        show(buildPageCrashedNotice())
    }

    private fun buildUnsupportedNotice(): JComponent =
        JBPanel<JBPanel<*>>(BorderLayout()).apply {
            border = JBUI.Borders.empty(16)
            add(JBLabel(AccBundle["webview.unsupported.text"]).apply { setAllowAutoWrapping(true) })
        }

    /**
     * What is shown when the interface never arrives.
     *
     * The one case worth naming by hand is an update applied to a running IDE: the handler that serves
     * the interface to the embedded browser is registered for the whole IDE process and cannot be taken
     * back (see the note at the top of plugin.xml), so after a live swap the page is asked of a plugin
     * that is no longer there and nothing is served. What that leaves on screen is a grey rectangle with
     * no word on it, and nothing inside the panel can explain it - the panel is the very thing missing.
     * This is that word.
     */
    private fun buildStalledNotice(): JComponent =
        notice(
            AccBundle["webview.stalled.text"],
            JButton(AccBundle["webview.stalled.restart"]).apply {
                addActionListener { ApplicationManager.getApplication().restart() }
            },
        )

    /**
     * What is shown once the IDE's browser has stopped - see BrowserLoss.
     *
     * The person is not left guessing at a white rectangle, and the restart they would have arrived at
     * anyway is one press away. The link is there because the fault is the IDE's: the issue is where a vote
     * makes it go away for everyone.
     */
    private fun buildBrowserStoppedNotice(): JComponent =
        notice(
            AccBundle["webview.stopped.text"],
            JButton(AccBundle["webview.stopped.restart"]).apply {
                addActionListener { ApplicationManager.getApplication().restart() }
            },
            BrowserLink(AccBundle["webview.stopped.issue"], BROWSER_STOPPED_ISSUE),
        )

    /** What is shown while the IDE's browser does not answer - see BrowserLoss.unresponsive. */
    private fun buildBrowserUnresponsiveNotice(): JComponent =
        notice(
            AccBundle["webview.unresponsive.text"],
            JButton(AccBundle["webview.stopped.restart"]).apply {
                addActionListener { ApplicationManager.getApplication().restart() }
            },
        )

    /** What is shown once the page has died too many times in a row to be brought back by itself. */
    private fun buildPageCrashedNotice(): JComponent =
        notice(
            AccBundle["webview.crashed.text"],
            JButton(AccBundle["webview.crashed.reload"]).apply {
                addActionListener { rebuildWebview() }
            },
        )

    /** Words at the top of the panel, with whatever can be done about them below. */
    private fun notice(text: String, vararg actions: JComponent): JComponent =
        JBPanel<JBPanel<*>>(BorderLayout()).apply {
            border = JBUI.Borders.empty(16)

            val column = JBPanel<JBPanel<*>>(null).apply {
                layout = BoxLayout(this, BoxLayout.Y_AXIS)
                add(
                    JBLabel(text).apply {
                        setAllowAutoWrapping(true)
                        alignmentX = Component.LEFT_ALIGNMENT
                    },
                )
                for (action in actions) {
                    add(Box.createVerticalStrut(JBUI.scale(12)))
                    action.alignmentX = Component.LEFT_ALIGNMENT
                    add(action)
                }
            }

            add(column, BorderLayout.NORTH)
        }

    /**
     * The panel is given a while to come up, and is asked about afterwards.
     *
     * The signal is a word from the page itself rather than the browser's own "loaded": a page served as
     * a 404 loads perfectly well and stays empty, which is precisely the failure being watched for here.
     */
    private fun watchForSilence(hostLifetime: Disposable) {
        val alarm = Alarm(Alarm.ThreadToUse.SWING_THREAD, hostLifetime)
        var heldUp = false

        fun look() {
            // A browser that stopped has its own words up already, and they are the true ones.
            if (pageSpoke || BrowserLoss.happened) return

            // So has one that does not answer, and the page it held up is given its while anew once it does.
            if (BrowserLoss.unresponsive || heldUp) {
                heldUp = BrowserLoss.unresponsive
                alarm.addRequest(::look, STALL_MS)
                return
            }

            thisLogger().warn("The panel's interface never reported ready")
            DiagnosticsLog.note(DiagnosticsLog.PANEL, "interface silent for ${STALL_MS / 1000}s")
            show(buildStalledNotice())
        }

        alarm.addRequest(::look, STALL_MS)
    }

    /** Put one thing in the frame in place of whatever is there - the browser, or the notice about it. */
    private fun show(face: JComponent) {
        val frame = frame ?: return

        frame.removeAll()
        frame.add(face, BorderLayout.CENTER)
        showUnresponsive()
    }

    /**
     * A message from the page.
     *
     * Anything about the conversations goes to the hub through its single entrance (see
     * SessionCommands) rather than being handled here: that entrance is where a network client will be
     * filtered, and a second path around it would be a hole nobody would notice. What is handled here
     * is what only this window can do.
     */
    private fun handleWebviewMessage(message: String) {
        val payload = runCatching { Json.parseToJsonElement(message).jsonObject }.getOrNull()

        if (payload == null) {
            thisLogger().warn("Malformed message from webview: $message")
            return
        }

        val field = { name: String -> payload[name]?.jsonPrimitive?.contentOrNull.orEmpty() }
        /** A figure from the panel, or zero for "not said" - a line, a column (see OpenInEditor.Place). */
        val whole = { name: String -> payload[name]?.jsonPrimitive?.intOrNull ?: 0 }

        // Which feature, if any, this press stands for - counted here, at the one door every message from
        // this window comes through, rather than in each branch below (see UsageFeatures). A phone's
        // messages are counted at theirs (see SessionCommands).
        UsageFeatures.ofMessage(field("type"), payload)?.let { hub.stats.noteFeature(it) }

        when (field("type")) {
            "ready" -> {
                thisLogger().info("Webview reported ready")
                ApplicationManager.getApplication().invokeLater({ pageReady() }, ModalityState.any())
                // Whatever the page already has: after a reload of the page alone (the conversations
                // outlive it now) only the tail is worth sending.
                hub.attach(client.id, seenSequences(payload))
                sendDrafts()
                sendDockAnchor()
                sendTypography()
                sendTheme()
                sendEditorContext()
                sendPanelKeys()
                // The menu's row carries the account in force, so the list has to be there before anybody
                // opens the screen behind it - otherwise that row sits blank next to a full one for
                // remote access, and the screen it opens jumps from a skeleton to its content mid-slide.
                hub.accounts.sendList()
                // Whether the usage question has been answered - the card that asks it is drawn off this.
                usageChanged()
                // The panel opening is somebody using the plugin: a report that is due may go now.
                UsageReporter.getInstance().nudge()
            }

            "pick" -> pickAttachment()

            "dropped" -> attachDropped(
                payload["paths"]?.jsonArray.orEmpty().mapNotNull { it.jsonPrimitive.contentOrNull },
            )

            "setComposerLayout" -> ClaudePreferences.composerLayout = field("layout")

            // From how many lines a pasted text folds into a chip - "0" is "never fold". An empty value
            // is a value here too: it puts the panel's own default back (see setPasteCollapse in App).
            "setPasteCollapse" -> ClaudePreferences.pasteCollapse = field("lines")

            // Which key sends a message out of the input field - "enter" or "modEnter" (see sendKey.ts).
            "setSendKey" -> ClaudePreferences.sendKey = field("key")

            /*
             * Which of Claude Code's settings layers this project's conversations load (see
             * SettingSources). The only setting of the panel that belongs to the project rather than to
             * the machine: "this repository configures a gateway of its own" is a fact about the
             * repository, and machine-wide it would silence every other checkout on the disk.
             *
             * The new-tab defaults go out right after, because they may have just changed: the permission
             * mode a tab starts in is read out of these very layers, and a selector still naming the mode
             * of a layer no longer loaded would be a selector telling the truth about nothing.
             */
            "setSettingSources" -> {
                SettingSources.remember(project, field("value"))
                // The layers are read when a process starts, so the conversations already open would
                // otherwise go on talking to whatever the old choice loaded - a setting that visibly does
                // nothing in the very tabs it was opened for. A running turn is not cut short by it (see
                // ClaudeSessions.restartAll).
                hub.conversations.restartAll()
                // Off the interface thread: both of these read settings files off disk, and the defaults
                // may have just changed - the permission mode a tab starts in comes out of those layers.
                ApplicationManager.getApplication().executeOnPooledThread {
                    hub.catalog.sendSettingSources()
                    hub.catalog.sendNewTabDefaults()
                }
            }

            // Claude Code's own settings - the screen `/config` opens (see ClaudeConfigDesk). Off the
            // interface thread: the list costs a run of the CLI the first time, and every answer reads the
            // CLI's settings files off disk.
            "askClaudeConfig" -> ApplicationManager.getApplication().executeOnPooledThread {
                hub.claudeConfig.send()
            }

            "setClaudeConfig" -> ApplicationManager.getApplication().executeOnPooledThread {
                hub.claudeConfig.change(field("key"), field("value"))
            }

            // The same screen, asking for what only a process can answer - whether this CLI knows the
            // flag at all - and for what the repository sets right now. Off the interface thread: the
            // answer costs a `--help` (cached afterwards) and two files read off disk.
            "askSettingSources" -> ApplicationManager.getApplication().executeOnPooledThread {
                hub.catalog.sendSettingSources(withCapability = true)
            }

            // The no-stress colour mode. Told to every hub rather than only to this panel: the setting
            // is the machine's, so a second window must not go on showing the ladder - and a project
            // reached from a phone has no tool window at all, which is exactly the screen somebody
            // switches the red off for (see ClaudeSessionHub.everyHub).
            "setCalmColors" -> {
                // Read on its own rather than through `whole` above: that one answers zero for "not
                // said", and zero here is the one reading nobody meant - every gauge grey at once.
                ClaudePreferences.gaugeVivid =
                    payload["vivid"]?.jsonPrimitive?.intOrNull ?: ClaudePreferences.GAUGE_VIVID_FULL
                ClaudeSessionHub.everyHub { it.catalog.sendCalmColors() }
            }

            // Which indicators around the input field are switched off (see indicators.ts). Told to every
            // hub, like the colours above: the setting is the machine's, and each hub keeps the last word
            // for a window that joins later - a hub without a window today may be given one tomorrow.
            "setHiddenIndicators" -> {
                ClaudePreferences.hiddenIndicators = (payload["hidden"] as? JsonArray).orEmpty()
                    .mapNotNull { (it as? JsonPrimitive)?.contentOrNull }
                    .toSet()
                ClaudeSessionHub.everyHub { it.catalog.sendIndicators() }
            }

            /*
             * The models somebody added by hand (see CustomModels.tsx). The whole list every time - an
             * addition and a removal are the same message - and told to every hub afterwards, exactly
             * like the colour mode above: the setting is the machine's, so a second window must not go
             * on offering a model that has just been removed, and a project reached from a phone has no
             * tool window to hear it any other way.
             *
             * What cannot be a launch argument is dropped on the way in (see
             * ClaudePreferences.customModels): this is the door such a name would come through.
             */
            "setCustomModels" -> {
                val dropped = ClaudePreferences.customModels
                ClaudePreferences.customModels =
                    payload["models"]?.jsonArray.orEmpty().mapNotNull { it.jsonPrimitive.contentOrNull }

                // A model taken off the list stops being what the NEXT tab starts on. Every applied pick
                // writes that default (see ClaudeSessions.setModel), so removing the one it names would
                // otherwise leave new tabs launching with a name nobody offers any more - and the CLI does
                // not refuse an unknown model at launch, it dies on the first message (see
                // ClaudeAccounts.canRun). Only a name that was on this list is touched: what the CLI's own
                // catalogue names is none of this list's business.
                val gone = dropped - ClaudePreferences.customModels.toSet()
                if (ClaudePreferences.model in gone) ClaudePreferences.model = ""
                // And the pin behind "New chats", which is the STRONGEST of the three: it beats both the
                // account's memory and the pick above (see StartingChoice). Left standing, it
                // would go on launching every new tab on a name that is in no menu any more.
                if (ClaudePreferences.newTabModel in gone) ClaudePreferences.newTabModel = ""

                // And the same name wherever an account still holds it, because that record is the
                // STRONGER of the two: a new tab launches on what the account was last left on and only
                // then on the machine's default (see StartingChoice). Clearing one half left
                // the other standing, and nothing downstream catches it - the clamp knows a hand-added
                // model by this very list, so a name just taken off it is in no catalogue at all and the
                // check answers "unknown", which the launch reads as a yes.
                ClaudeAccounts.getInstance().forgetModels(gone.toSet())

                ClaudeSessionHub.everyHub {
                    it.catalog.sendCustomModels()
                    it.newTabDefaultsChanged()
                }
            }

            // An empty value is a value here: it means "follow the IDE", which is what the picker's own
            // first entry sets (see the language screen in SideMenu). Told to everyone afterwards rather
            // than only to whoever asked: the setting is machine-wide, and a second window - or a phone -
            // left speaking the old language would be showing a setting that is no longer true.
            /*
             * The parts of the accounts screen that stay at this door, and the reason is no longer "a
             * network client cannot reach it" - the rest of that screen has moved to SessionCommands,
             * where a phone reaches it (see RemoteCommands).
             *
             * These end in a terminal window and a browser sign-in on THIS machine: adding an account runs
             * `claude auth login` in a drawer of its own, signing a row in again runs it in that row's
             * drawer, and Claude Design is the same thing for its own credential. None can be finished
             * from anywhere but the keyboard in front of them, so the door they are behind is the honest
             * one.
             */
            "accountAdd" -> hub.accounts.add()

            "accountCancel" -> hub.accounts.cancelAdd()

            // Signing a row in again, and stopping the wait for it - a terminal and a browser here too.
            "accountSignIn" -> hub.accounts.signInAgain(field("id"))

            "accountSignInStop" -> hub.accounts.stopSignIn(field("id"))

            "designLogin" -> hub.accounts.designLogin()

            "setLanguage" -> {
                ClaudePreferences.language = field("language")
                ClaudePanels.everyPanel { it.localeChanged() }
            }

            // The theme and the text size: machine-wide, like the language above, and told to every
            // window for the same reason - the one that made the change is not the only one on the screen.
            "setTheme" -> {
                ClaudePreferences.theme = field("theme")
                ClaudePanels.everyPanel { it.appearanceChanged() }
            }

            "setTextSize" -> {
                ClaudePreferences.textSize = payload["size"]?.jsonPrimitive?.intOrNull ?: ClaudePreferences.TEXT_SIZE_FOLLOW
                ClaudePanels.everyPanel { it.appearanceChanged() }
            }

            "setFontFamily" -> {
                ClaudePreferences.fontFamily = field("font")
                ClaudePanels.everyPanel { it.appearanceChanged() }
            }

            // Every family the machine has, for the font screen (see FontFamilies in Appearance.tsx), which
            // keeps the monospaced ones its browser can draw. Asked when the screen opens rather than sent with
            // every typography, and off the interface thread: the first call reads every font file the
            // system has.
            "fontFamilies" -> ApplicationManager.getApplication().executeOnPooledThread {
                val families = GraphicsEnvironment.getLocalGraphicsEnvironment().availableFontFamilyNames
                webview?.send(
                    buildJsonObject {
                        put("type", "fontFamilies")
                        putJsonArray("families") { families.forEach { add(it) } }
                    }.toString(),
                )
            }

            // What is being written in a tab's input field, and which tab is on screen - the two halves of
            // the tabs coming back after a restart that only the panel knows (see TabMemory). At this door
            // rather than among the conversation commands: a phone has a field and a screen of its own,
            // and neither is the desk's.
            "saveDraft" -> hub.saveDraft(field("sessionId"), payload["draft"] as? JsonObject)

            // The pins over a tab's conversation, at the same door and for the same reason: the phone keeps its own.
            "savePins" -> hub.savePins(field("sessionId"), payload["pins"] as? JsonArray)

            "tabShown" -> hub.showTab(field("sessionId"))

            // A closed tab opened again, and one of the panel's own tabs closed so that it can be (see
            // ClosedTabs). At this door for the reason the two above are: which tab a person closed by
            // mistake at the desk is the desk's business, and a phone cannot close a tab at all.
            "reopenTab" -> reopenTab(payload, field("key"))

            "panelTabClosed" -> hub.notePanelTabClosed(field("id"), field("title"), payload["place"] as? JsonObject)

            // Whether a message carries what the editor shows (see EditorContext). Machine-wide, like the
            // one below: every window's chip and screen follow it.
            "setShareEditor" -> {
                ClaudePreferences.shareEditor = payload["on"]?.jsonPrimitive?.booleanOrNull != false
                ClaudePanels.everyPanel { it.shareEditorChanged() }
            }

            // Whether the text fields underline misspelled words. Machine-wide like the switch above: every
            // window's fields follow it at once.
            "setSpellcheck" -> {
                ClaudePreferences.spellcheck = payload["on"]?.jsonPrimitive?.booleanOrNull != false
                ClaudePanels.everyPanel { it.spellcheckChanged() }
            }

            // Whether the feed has its timeline. Machine-wide like the switches above, and off unless asked for.
            "setTimeline" -> {
                ClaudePreferences.timeline = payload["on"]?.jsonPrimitive?.booleanOrNull == true
                ClaudePanels.everyPanel { it.timelineChanged() }
            }

            // Whether the tabs come back at all. Machine-wide: every project's memory is told, a switch
            // off clears what each of them keeps on disk, and every window's screen shows the new answer.
            "setRestoreTabs" -> {
                ClaudePreferences.restoreTabs = payload["on"]?.jsonPrimitive?.booleanOrNull != false
                ClaudeSessionHub.everyHub { it.restoreTabsChanged() }
                ClaudePanels.everyPanel { it.restoreTabsChanged() }
            }

            // The panel calls the person. It decides that itself (only there is it known what exactly
            // the turn is busy with), and the sound happens here - see AlertSounds.
            "sound" -> playAlert(
                sound = field("sound"),
                volume = payload["volume"]?.jsonPrimitive?.intOrNull ?: 100,
                onlyIfAway = payload["onlyIfAway"]?.jsonPrimitive?.booleanOrNull == true,
                sessionId = field("sessionId"),
            )

            "soundSettings" -> {
                ClaudePreferences.mutedSounds =
                    payload["muted"]?.jsonArray.orEmpty().mapNotNull { it.jsonPrimitive.contentOrNull }.toSet()
                ClaudePreferences.soundVolumes = payload["volumes"]?.jsonObject.orEmpty()
                    .mapNotNull { (id, value) -> value.jsonPrimitive.intOrNull?.let { id to it } }
                    .toMap()
            }

            /*
             * A line from the panel itself - see protocol, the trace message. Uncaught errors and the
             * panel's own crashes arrive this way (see main.tsx and Crash.tsx), which makes this the one
             * place where "the interface broke" can be recorded at all - so it is kept for a report as
             * well as logged.
             */
            "trace" -> {
                val line = field("message")
                thisLogger().info("Webview: $line")
                DiagnosticsLog.note(DiagnosticsLog.PANEL, line)
            }

            "openDevTools" -> webview?.openDevTools()

            // The cheat sheet's "change them": Settings | Keymap, filtered to the plugin's own actions.
            "openKeymap" -> ApplicationManager.getApplication().invokeLater {
                if (!project.isDisposed) PanelKeys.openKeymap(project)
            }

            // The cursor is set by the shell: an offscreen browser does not carry its own as far as the
            // IDE's window.
            "cursor" -> webview?.setCursor(field("cursor"))

            // The PR number in the status bar is a link: we open it in the system browser rather than
            // inside JCEF, so as not to raise a full web viewport inside the panel.
            "openExternal" -> field("url").takeIf { it.isNotBlank() }?.let { BrowserUtil.browse(it) }

            // A path named in the feed - the head of a call's card, a file mentioned in an answer -
            // opened in the editor beside the panel (see OpenInEditor). Handled here rather than by the
            // conversation's commands for the same reason the clipboard and the file chooser are: it
            // reaches this machine's own surfaces, and a network client never arrives at this handler.
            "openFile" -> OpenInEditor.open(
                project,
                field("path"),
                OpenInEditor.Place(
                    line = whole("line"),
                    column = whole("column"),
                    endLine = whole("endLine"),
                    endColumn = whole("endColumn"),
                    section = field("section"),
                    find = field("find"),
                ),
                missing = {
                    webview?.send(
                        buildJsonObject {
                            put("type", "fileMissing")
                            put("path", field("path"))
                        }.toString(),
                    )
                },
            )

            // The embedded browser's clipboard is its own and does not reach the IDE's (see
            // WebviewClipboard) - we go to the real one on its behalf.
            "clipboardWrite" -> writeClipboard(field("text"), field("html"))

            "clipboardRead" -> readClipboard(field("id"))

            // The statistics screen as a picture to share: JCEF has no downloads of its own, so the bytes
            // come here and the file is written where downloads belong (see ImageDownloads).
            "saveImage" -> ImageDownloads.save(project, field("name"), field("data"))

            // A picture or a document pasted into the panel, given a file of its own - so that the
            // attachment can be copied, opened and pointed at like any other (see PastedFiles). Here
            // rather than with the conversation's commands for the same reason as the clipboard above: it
            // writes to this machine's disk, and a network client never reaches this handler.
            "savePastedFile" -> PastedFiles.save(
                field("id"),
                field("name"),
                field("mediaType"),
                field("data"),
            ) { id, path ->
                webview?.send(
                    buildJsonObject {
                        put("type", "pastedFile")
                        put("id", id)
                        put("path", path)
                    }.toString(),
                )
            }

            /*
             * The anonymous usage report: the answer to its question, and the report shown whole before it
             * is allowed. Both belong to this window rather than to the conversations - a machine's answer
             * is not a phone's to give, and neither message is in RemoteCommands' allowed list.
             */
            "setUsageStats" -> {
                val granted = payload["granted"]?.jsonPrimitive?.booleanOrNull == true
                // Off this thread: the answer is written to a file shared with the machine's other IDEs,
                // under a lock one of them may be holding.
                ApplicationManager.getApplication().executeOnPooledThread { UsageReporter.getInstance().setConsent(granted) }
            }

            "usageStatsPreview" -> ApplicationManager.getApplication().executeOnPooledThread {
                val text = runCatching { UsageReporter.getInstance().preview() }
                    .onFailure { thisLogger().warn("Could not build the usage report's preview", it) }
                    .getOrDefault("")
                webview?.send(
                    buildJsonObject {
                        put("type", "usageStatsReport")
                        put("text", text)
                    }.toString(),
                )
            }

            // The feedback screen. Handled here rather than by the conversation's commands on purpose: this
            // is the one place a remote client cannot reach (see FeedbackDesk), and the report is built
            // out of a conversation's journal.
            "feedbackOpen" -> feedback.opened()

            "feedbackReport" -> feedback.report(field("sessionId"))

            /*
             * Voice input. Handled here rather than by the conversation's commands for the same reason
             * the feedback screen is (see VoiceDesk): these open a microphone on this machine and spend
             * a key kept in its keychain, and a network client never reaches this handler at all.
             */
            "voiceStart" -> voice.start(field("mode"))

            "voiceStop" -> voice.stop()

            "voiceCancel" -> voice.cancel()

            "voiceConfig" -> voice.sendConfig()

            "voiceEnabled" -> voice.setEnabled(payload["enabled"]?.jsonPrimitive?.booleanOrNull == true)

            "voiceLanguage" -> voice.setLanguage(field("language"))

            "voiceDevice" -> voice.setDevice(field("device"))

            "voiceTrainingOptOut" -> voice.setTrainingOptOut(payload["optOut"]?.jsonPrimitive?.booleanOrNull == true)

            "voiceKey" -> voice.setKey(field("key"))

            "voiceBalance" -> voice.refreshBalance()

            "voiceCaptureHotkey" -> voice.captureHotkey(field("slot"))

            "voiceStopCapture" -> voice.stopCapturing()

            "voiceClearHotkey" -> voice.clearHotkey(field("slot"))

            /**
             * A batch travelled into the page in pieces and did not survive the trip - see the bridge in
             * WebviewHost.
             *
             * Written down rather than acted upon. There is nothing sensible to do about it here: the page
             * has already lost those messages, and asking for them again would need a second road into it -
             * the very road that has just proved unreliable. What was missing until now is any trace at
             * all: a whole conversation could fail to draw itself with the log saying nothing, which is
             * exactly how "opening a chat from the history shows an empty feed" arrived as a bug report
             * with nothing to go on.
             */
            // The conversation on screen, for the right-click menu to offer its id (see PanelContextMenu). The
            // words come along: the menu is drawn by the browser, and the IDE has no dictionary of the panel's.
            "sessionMenu" -> webview?.sessionMenu = field("conversationId").takeIf { it.isNotEmpty() }?.let {
                SessionMenu(field("label").ifEmpty { "Copy Session ID" }, it)
            }

            "sessionInfo" -> sendSessionInfo(field("sessionId"))

            /*
             * The conversation into a terminal of this IDE, and back (see TerminalDesk). At the window's own door,
             * like the sign-in terminals: what it opens is a terminal on THIS machine, and the person in front of
             * it is the one who works in it. Off the interface thread: the checks read the disk, and the panel's
             * process is taken down before the terminal's comes up.
             */
            "toTerminal" -> field("sessionId").takeIf { it.isNotEmpty() }?.let { sessionId ->
                ApplicationManager.getApplication().executeOnPooledThread { hub.terminal.handOver(sessionId) }
            }

            "showTerminal" -> hub.terminal.show(field("sessionId"))

            "fromTerminal" -> hub.terminal.takeBack(field("sessionId"))

            "channelLoss" -> {
                val reason = field("reason")
                val expected = payload["expected"]?.jsonPrimitive?.intOrNull ?: -1
                val got = payload["got"]?.jsonPrimitive?.intOrNull ?: -1
                thisLogger().warn("A batch did not reach the page whole: $reason (expected $expected, got $got)")
                DiagnosticsLog.note(DiagnosticsLog.PANEL, "lost a batch into the page: $reason $expected/$got")
            }

            else -> if (!hub.commands.handle(client.id, payload)) {
                thisLogger().warn("Unknown message from webview: $message")
                /*
                 * The type and how big it was, never the message. The line above carries the whole JSON,
                 * which includes the text a person typed - and this buffer is attached to reports that
                 * leave the machine (see DiagnosticsLog).
                 */
                DiagnosticsLog.note(DiagnosticsLog.PANEL, "unknown message ${field("type")} (${message.length} chars)")
            }
        }
    }

    /**
     * What the page says it already has, by conversation. A page that has just opened says nothing and
     * is given everything; one that has merely been reloaded over a live conversation names the last
     * number it saw and is given only the tail.
     */
    private fun seenSequences(payload: JsonObject): Map<String, Long> =
        payload["since"]?.jsonObject.orEmpty()
            .mapNotNull { (sessionId, value) -> value.jsonPrimitive.longOrNull?.let { sessionId to it } }
            .toMap()

    // --- From the editor and the project tree --------------------------------

    /**
     * Files and folders from an IDE menu - the project tree's or the editor's - put into the input field
     * as attachments, the same way a file dropped into the panel with the mouse gets there.
     *
     * By the full path, unlike a drop: why, see SendAbsolutePathAction.
     */
    fun attachFiles(files: List<VirtualFile>) {
        if (files.isEmpty()) return
        hub.stats.noteFeature("send_path")

        // No trip to the disk here, unlike a drop: the IDE hands over files it already knows, and whether
        // one is a folder is in its memory.
        for (file in files) {
            webview?.send(
                buildJsonObject {
                    put("type", "picked")
                    put("kind", FilePicker.kindOf(file))
                    put("value", file.path)
                }.toString(),
            )
        }

        // The action was invoked from the editor or from the project tree - the focus stayed there,
        // and typing into the input field would take a separate click.
        ApplicationManager.getApplication().invokeLater { webview?.focus() }
    }

    /** A piece of a file from the editor: in the input field it becomes a reference, not text. */
    fun sendSelection(reference: SelectionReference) {
        hub.stats.noteFeature("send_selection")
        webview?.send(
            buildJsonObject {
                put("type", "selection")
                put("path", reference.path)
                put("startLine", reference.startLine)
                put("startColumn", reference.startColumn)
                put("endLine", reference.endLine)
                put("endColumn", reference.endColumn)
                put("wholeLines", reference.wholeLines)
            }.toString(),
        )
    }

    // --- Attachments --------------------------------------------------------------

    /** The chooser dialog lives on the IDE's interface thread, so we go there explicitly. */
    private fun pickAttachment() {
        ApplicationManager.getApplication().invokeLater {
            FilePicker.pick(project) { kind, path ->
                webview?.send(
                    buildJsonObject {
                        put("type", "picked")
                        put("kind", kind)
                        put("value", path)
                    }.toString(),
                )
            }
        }
    }

    /**
     * A file is being held over the panel - the page highlights the input field it will land in.
     *
     * This is asked on every mouse move, while sending a message is a call into the browser: we send
     * only the transitions, not every pixel of the path.
     */
    private fun sendFileDrag(over: Boolean) {
        if (over == fileDragOver) return
        fileDragOver = over

        webview?.send(
            buildJsonObject {
                put("type", "fileDrag")
                put("over", over)
            }.toString(),
        )
    }

    /**
     * Files and folders dropped into the input field. We answer with the same picked as for the chooser
     * dialog: for the panel this is one and the same attachment, the difference being only in the
     * gesture that called it.
     */
    private fun attachDropped(paths: List<String>) {
        if (paths.isEmpty()) return

        // One and the same drop can in theory arrive by both routes at once - from the IDE and from the
        // page itself. The chips would then be doubled, so a second one for the same gesture is thrown
        // away.
        val now = System.currentTimeMillis()
        if (now - lastDropAt < DROP_ECHO_MS) return
        lastDropAt = now

        ApplicationManager.getApplication().executeOnPooledThread {
            // We do not touch the virtual file system from the interface thread: a path may point
            // anywhere, up to an unmounted drive.
            val attachments = paths.mapNotNull { path -> FilePicker.describe(project, path) }

            for ((kind, value) in attachments) {
                webview?.send(
                    buildJsonObject {
                        put("type", "picked")
                        put("kind", kind)
                        put("value", value)
                    }.toString(),
                )
            }

            // The file is dragged from the project tree - the focus stays there, and typing into the
            // input field would take a separate mouse click. We return it to the panel ourselves; inside
            // it the caret lands after the chip (see Composer).
            if (attachments.isNotEmpty()) {
                ApplicationManager.getApplication().invokeLater { webview?.focus() }
            }
        }
    }

    // --- The clipboard --------------------------------------------------------------

    /**
     * Put what was copied in the panel into the system clipboard.
     *
     * We put it from the interface thread: the platform keeps its own synchronization over the clipboard
     * and notifies those subscribed to content changes - and such notifications expect exactly this
     * thread.
     */
    /**
     * The tab's conversation id, for `/status` (see SessionInfoRow) - the IDE's own note of it, which a reset of
     * the panel's state does not take away.
     */
    private fun sendSessionInfo(sessionId: String) {
        if (sessionId.isEmpty()) return

        val conversationId = hub.conversations.conversationIdOf(sessionId)
        // The line to paste, on the tab's own account rather than on whoever the ordinary sign-in is (see
        // ResumeLine). The panel writes the plain one itself when this is missing - an IDE a version behind.
        val line = conversationId?.let { resumeLine(sessionId, it) }
        webview?.send(
            buildJsonObject {
                put("type", "sessionInfo")
                put("sessionId", sessionId)
                if (conversationId != null) put("conversationId", conversationId)
                line?.let {
                    put("command", it.command)
                    it.account?.let { name -> put("account", name) }
                    if (it.onDefault) put("onDefault", true)
                }
            }.toString(),
        )
    }

    /** `/status`'s line for carrying [conversationId] on in a terminal of one's own - see ResumeLine. */
    private fun resumeLine(sessionId: String, conversationId: String): ResumeLine.Line {
        val accountId = hub.conversations.accountOf(sessionId)
        if (accountId.isEmpty()) return ResumeLine.of(conversationId, account = null, drawer = null, posix = !HostOs.isWindows)

        val account = ClaudeAccounts.getInstance().account(accountId)
        val name = account?.let { it.alias.ifBlank { it.email } }.orEmpty()
        return ResumeLine.of(conversationId, account = name, drawer = account?.storeDir, posix = !HostOs.isWindows)
    }

    private fun writeClipboard(text: String, html: String) {
        if (text.isEmpty() && html.isEmpty()) return

        ApplicationManager.getApplication().invokeLater { WebviewClipboard.write(text, html) }
    }

    /**
     * Hand the system clipboard's contents to the panel - as an answer to its request.
     *
     * We read off the interface thread on purpose: on X11, reading the clipboard is a request to another
     * application that owns it, with a wait for its answer, and that application may answer slowly or
     * not at all. On the interface thread such a wait is a frozen IDE, so it goes into the background,
     * and the page waits with a timeout of its own (see clipboard.ts).
     *
     * `id` is the same one the page sent: several requests may fly in a row, and each waits for its own
     * answer.
     */
    private fun readClipboard(id: String) {
        if (id.isEmpty()) return

        ApplicationManager.getApplication().executeOnPooledThread {
            val content = WebviewClipboard.read()

            webview?.send(
                buildJsonObject {
                    put("type", "clipboard")
                    put("id", id)
                    put("text", content.text)
                    put("html", content.html)
                    put("image", content.image)
                }.toString(),
            )
        }
    }

    // --- Sounds ---------------------------------------------------------------------

    /**
     * Play an alert - if the person genuinely is not looking.
     *
     * `onlyIfAway` arrives from an occasion that happened in the open tab: calling someone to what is
     * already in front of them serves nothing. But "the open tab" does not yet mean "someone is looking
     * at it": the panel may be collapsed into a strip at the side or covered by a neighbouring tool
     * window, and the IDE's window put behind a browser or minimized altogether. Only the shell knows
     * that, so the last word is here.
     *
     * We ask on the interface thread: the windows' state lives there, while the message arrives from the
     * embedded browser on its own.
     *
     * A sound that did play over the open tab is told back to the panel (`calledAway`): it means nobody was
     * looking at that tab, which is the one case in which the tab on screen lights up in the strip as well -
     * so that whoever comes back can see where the call came from.
     */
    private fun playAlert(sound: String, volume: Int, onlyIfAway: Boolean, sessionId: String) {
        if (!onlyIfAway) {
            AlertSounds.play(sound, volume)
            return
        }

        // A modal window may stand over the IDE - settings, a commit, a refactoring. An ordinary queue
        // would wait for it to close, that is, stay silent exactly when the person is busy with
        // something else and the sound is needed most, and then let everything accumulated out at once.
        ApplicationManager.getApplication().invokeLater(
            {
                // While the signal waited in the queue, the project could have been closed and the panel
                // disposed: asking them whether anyone is looking at the panel is no longer possible,
                // and there is nobody left to call anyway.
                if (!project.isDisposed && !alive.isDisposed && !isPanelWatched()) {
                    AlertSounds.play(sound, volume)
                    if (sessionId.isNotEmpty()) calledAway(sound, sessionId)
                }
            },
            ModalityState.any(),
        )
    }

    /**
     * The panel is in view, and the IDE's window is the one the person is working with right now.
     *
     * We ask carefully: by the time of the answer the project's window could have started closing and
     * the tool window been disposed. Bringing the IDE down with an error report over a sound is out of
     * the question; uncertainty is read as "not looking" - staying silent for nothing is worse than
     * calling for nothing.
     */
    private fun isPanelWatched(): Boolean = runCatching {
        toolWindow.isVisible && WindowManager.getInstance().getFrame(project)?.isActive == true
    }.getOrDefault(false)

    /** Tell the panel the open tab called somebody who was away from it - see [playAlert]. */
    private fun calledAway(sound: String, sessionId: String) {
        webview?.send(
            buildJsonObject {
                put("type", "calledAway")
                put("sessionId", sessionId)
                put("sound", sound)
            }.toString(),
        )
    }

    // --- The window's own state -------------------------------------------------------

    /**
     * The panel can be docked to any edge of the screen, and only the side bordering the editor should
     * get a separating frame - as native tool windows have (the terminal, the project view and so on).
     * The anchor changes on the fly, when the user drags the panel to another side, so we subscribe to
     * the change rather than ask once at startup.
     */
    private fun watchDockAnchor() {
        // The stateChanged overload taking ToolWindowManagerEventType is marked @ApiStatus.Internal (the
        // Plugin Verifier does not let it through) - we use the public overload without the event type
        // and compare the anchor ourselves.
        var lastAnchor = toolWindow.anchor
        project.messageBus.connect(parentDisposable).subscribe(
            ToolWindowManagerListener.TOPIC,
            object : ToolWindowManagerListener {
                override fun stateChanged(toolWindowManager: ToolWindowManager) {
                    val currentAnchor = toolWindow.anchor
                    if (currentAnchor == lastAnchor) return
                    lastAnchor = currentAnchor
                    sendDockAnchor()
                }
            },
        )
    }

    /** The page has said that it is there. On the IDE's thread: what the frame shows is decided nowhere else. */
    private fun pageReady() {
        if (alive.isDisposed) return

        // Back from the notice, for a page that took its time rather than never came. Only then: putting the
        // browser back on every ready would take it out of the tree and return it on an ordinary page reload,
        // and a browser taken out of the tree is an empty rectangle (see [frame]).
        val late = !pageSpoke && shown(BorderLayout.CENTER) !== webview?.component
        pageSpoke = true
        if (late) webview?.component?.let { show(it) }
        // A reload has no hierarchy change of its own. Read the current state here, alongside the hierarchy
        // listener, so a delayed ready cannot undo a newer hide.
        sendPanelVisibility()
    }

    private fun sendPanelVisibility() {
        if (alive.isDisposed) return
        val host = webview ?: return
        host.send("""{"type":"panelVisibility","showing":${host.component.isShowing}}""")
    }

    private fun sendDockAnchor() {
        webview?.send(
            buildJsonObject {
                put("type", "dockAnchor")
                put("anchor", dockSide(toolWindow.anchor))
            }.toString(),
        )
    }

    /**
     * The panel's fonts and theme follow the IDE, which changes them while it runs - a person edits the
     * console font size or switches the theme and expects the panel to follow, like the terminal beside
     * it. The colour scheme carries the console font, the look-and-feel change the interface one and the
     * brightness, so we listen to both events. What the panel's own settings pin (a theme, a size) is
     * applied on top of the IDE's answer each time, rather than instead of listening.
     */
    private fun watchTypography() {
        val connection = ApplicationManager.getApplication().messageBus.connect(parentDisposable)
        connection.subscribe(EditorColorsManager.TOPIC, EditorColorsListener { sendTypography() })
        connection.subscribe(
            LafManagerListener.TOPIC,
            LafManagerListener {
                sendTypography()
                sendTheme()
            },
        )
    }

    /**
     * Signing in to an MCP server goes off into a browser outside the IDE - the status is pulled again
     * there by schedule, but waiting for the next mark is awkward: the person authorized and came
     * straight back to the IDE while the list is still the old one. As soon as the window is in focus
     * again, we nudge the refresh right away - the waiting window and the conversation are remembered
     * by the catalogue.
     */
    private fun watchIdeActivation() {
        ApplicationManager.getApplication().messageBus.connect(parentDisposable).subscribe(
            ApplicationActivationListener.TOPIC,
            object : ApplicationActivationListener {
                override fun applicationActivated(ideFrame: IdeFrame) {
                    // And we repaint the panel afresh along the way: the frame may have been left torn
                    // since last time (see repaintWhole), and coming back to the IDE to such a sight is
                    // no good.
                    webview?.repaintWhole()

                    val sessionId = hub.catalog.pendingMcpRefreshSessionId ?: return
                    if (System.currentTimeMillis() > hub.catalog.pendingMcpRefreshUntil) return
                    hub.catalog.refreshMcp(sessionId)
                }
            },
        )
    }

    private fun sendTypography() {
        val typography = IdeTypography.read()
        val host = webview ?: return

        host.setZoom(typography.scale)
        host.send(
            buildJsonObject {
                put("type", "typography")
                put("monoFamily", typography.monoFamily)
                put("consoleMonoFamily", typography.consoleMonoFamily)
                put("fontFamily", typography.fontFamily)
                put("uiFamily", typography.uiFamily)
                put("lineHeight", typography.lineHeight)
                // The three sizes the settings screen speaks of: what the console has, what the panel
                // was given (nought for "the console's"), and what it is drawn at as a result.
                put("consoleSize", typography.consoleSize)
                put("textSize", ClaudePreferences.textSize)
                put("size", typography.size)
            }.toString(),
        )
    }

    /**
     * A closed tab opened again - the latest one, or the row of "Recently closed" named by [key] (see
     * ClaudeSessionHub.reopenTab). Off the interface thread: whether the conversation is still on disk is asked
     * first, and a pasted picture in the draft comes back with its bytes read off disk (see DraftImages).
     *
     * A conversation's tab is on the strip by the time this answers - the hub has sent the list - so the page is
     * told which one to put on screen, and before that what was in its field. One of the panel's own tabs only
     * the page can open, so it is told which and where.
     */
    private fun reopenTab(payload: JsonObject, key: String) {
        val open = (payload["open"] as? JsonArray).orEmpty().mapNotNull { (it as? JsonPrimitive)?.contentOrNull }.toSet()

        ApplicationManager.getApplication().executeOnPooledThread {
            val back = runCatching { hub.reopenTab(open, key.ifEmpty { null }) }
                .onFailure { thisLogger().warn("A closed tab could not be opened again", it) }
                .getOrNull()
                ?: return@executeOnPooledThread

            when (back) {
                is ClaudeSessionHub.Reopened.Chat -> {
                    back.draft?.let { draft -> webview?.send(draftsMessage(mapOf(back.sessionId to draft))) }
                    webview?.send(
                        buildJsonObject {
                            put("type", "tabReopened")
                            put("sessionId", back.sessionId)
                        }.toString(),
                    )
                }

                is ClaudeSessionHub.Reopened.Panel -> webview?.send(
                    buildJsonObject {
                        put("type", "tabReopened")
                        put("panel", back.id)
                        back.place?.let { put("place", it) }
                    }.toString(),
                )
            }
        }
    }

    /**
     * The drafts the IDE holds for this project's tabs, handed to a page that has just loaded - after a
     * restart they come off disk, after a reload of the page alone they never left (see
     * ClaudeSessionHub.saveDraft).
     *
     * Always sent, even empty: the page does not report its own drafts until it has heard this, so that a
     * field it has not been given yet is never reported empty over a draft the IDE is still holding. Off
     * the interface thread, because a pasted picture comes back with its bytes read off disk (see
     * DraftImages).
     */
    private fun sendDrafts() {
        val held = hub.heldDrafts()

        ApplicationManager.getApplication().executeOnPooledThread { webview?.send(draftsMessage(held)) }
    }

    /**
     * The drafts of these tabs as the page takes them back into their fields - one road for all the tabs a panel is
     * handed as it loads and for the one tab opened again after a close, so that the two cannot come to differ. The
     * images go back in by bytes (see DraftImages), and that reads files: not for the event thread.
     */
    private fun draftsMessage(drafts: Map<String, JsonObject>): String = buildJsonObject {
        put("type", "drafts")
        putJsonObject("drafts") {
            drafts.forEach { (sessionId, draft) -> put(sessionId, DraftImages.rehydrate(draft)) }
        }
    }.toString()

    /**
     * The theme as the page needs it: the choice itself and the IDE's brightness, rather than the theme
     * they amount to. The settings screen shows "as in the IDE" as a choice of its own, and the page
     * resolves it (see theme.ts) - the same rule PanelTheme holds for the page's first frame.
     */
    private fun sendTheme() {
        webview?.send(
            buildJsonObject {
                put("type", "theme")
                put("theme", ClaudePreferences.theme)
                put("ideDark", PanelTheme.ideIsDark())
            }.toString(),
        )
    }

    private fun dockSide(anchor: ToolWindowAnchor): String = when (anchor) {
        ToolWindowAnchor.LEFT -> "left"
        ToolWindowAnchor.TOP -> "top"
        ToolWindowAnchor.BOTTOM -> "bottom"
        else -> "right"
    }

    private companion object {
        /** Within this window a repeated drop counts as an echo of the first rather than a second file. */
        const val DROP_ECHO_MS = 700L

        /**
         * How long the interface is given to say its first word before the panel says one instead.
         *
         * Long enough that a machine busy with its own startup is never accused - the page is served
         * from the plugin's own archive and normally speaks within a second or two - and short enough
         * that nobody sits in front of an empty rectangle deciding the plugin is dead.
         */
        const val STALL_MS = 20_000

        /** Where the IDE's own bug that stops its browser is tracked - see BrowserLoss. */
        const val BROWSER_STOPPED_ISSUE = "https://youtrack.jetbrains.com/issue/JBR-10027"

    }
}
