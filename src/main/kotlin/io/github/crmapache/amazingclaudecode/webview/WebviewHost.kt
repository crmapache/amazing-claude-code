package io.github.crmapache.amazingclaudecode.webview

import com.intellij.ide.BrowserUtil
import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.diagnostic.thisLogger
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.util.SystemInfo
import com.intellij.openapi.util.registry.Registry
import com.intellij.openapi.wm.IdeGlassPaneUtil
import com.intellij.ui.jcef.JBCefApp
import com.intellij.ui.jcef.JBCefBrowser
import com.intellij.ui.jcef.JBCefBrowserBase
import com.intellij.ui.jcef.JBCefJSQuery
import com.intellij.util.Alarm
import com.intellij.util.concurrency.AppExecutorUtil
import com.intellij.util.net.ProxySettings
import io.github.crmapache.amazingclaudecode.feedback.DiagnosticsLog
import java.awt.Cursor
import java.awt.event.MouseAdapter
import java.awt.event.MouseEvent
import java.net.URI
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import javax.swing.JComponent
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import org.cef.browser.CefBrowser
import org.cef.browser.CefFrame
import org.cef.handler.CefLifeSpanHandlerAdapter
import org.cef.handler.CefLoadHandlerAdapter
import org.cef.handler.CefRequestHandler
import org.cef.handler.CefRequestHandlerAdapter
import org.cef.network.CefRequest

/**
 * Calls into the page's receiver for a whole batch of messages.
 *
 * Every message is ready-made JSON, so an array of them is assembled by concatenation. The string
 * itself can only be carried into JS safely as a literal, so we encode it with the serializer and parse
 * it back on the page: otherwise the first quotation mark or newline inside an answer's text would tear
 * the whole call apart, and the channel would fall silent entirely.
 *
 * A long batch is handed over in parts rather than in one call. Every trip into the page is a message
 * between processes, and one too large simply does not reach it: silently, with no exception and no log
 * entry. What got lost then was not one card but a whole piece of the conversation together with the
 * turn's result - the panel stayed "thinking" forever over an answer that had long since arrived. A
 * review turn with a dozen subagents, where every event carries a finished report, is the easiest way
 * to assemble such a batch.
 */
internal fun receiveCalls(batch: List<String>): List<String> {
    val array = batch.joinToString(",", prefix = "[", postfix = "]")
    if (array.length <= MAX_CHUNK_CHARS) return listOf("window.__accReceive && window.__accReceive(JSON.parse(${literal(array)}));")

    val parts = splitKeepingPairs(array, MAX_CHUNK_CHARS)

    // Numbered rather than merely marked as last: the page glues the parts in arrival order, and a part
    // that never arrived used to be noticed by nobody - the join then parsed as nothing, and the whole
    // batch was gone without a word anywhere (see the bridge in installBridge).
    return parts.mapIndexed { index, part ->
        "window.__accChunk && window.__accChunk(${literal(part)}, $index, ${parts.size});"
    }
}

/**
 * As much of the queue as one trip into the page should carry - taken out of it.
 *
 * Bounded by weight first and by message count second. The count alone used to be the whole of it, and
 * for live work it is enough: messages there are small and arrive one at a time. A conversation opened
 * from the history is the opposite - two hundred of its messages came to about a megabyte, which does
 * not fit into a single trip and had to be cut into pieces and glued back together inside the page, a
 * route where one piece gone loses all two hundred at once (see [receiveCalls]).
 *
 * A message heavier than the whole budget travels alone rather than not at all: refusing it would leave
 * it at the head of the queue forever and the channel silent behind it.
 */
internal fun batchOf(outbox: ArrayDeque<String>): List<String> {
    val batch = mutableListOf<String>()
    var chars = 0

    while (outbox.isNotEmpty() && batch.size < MAX_BATCH) {
        val next = outbox.first()
        if (batch.isNotEmpty() && chars + next.length > MAX_BATCH_CHARS) break
        outbox.removeFirst()
        batch.add(next)
        chars += next.length
    }

    return batch
}

/** A string as a JavaScript literal: the escaping comes from the serializer rather than from us. */
private fun literal(text: String): String = Json.encodeToString(String.serializer(), text)

/**
 * Splitting by length without tearing a surrogate pair apart.
 *
 * Emoji and everything else beyond the basic plane live in a string as two halves, and a half on its
 * own is not a character: it would reach the page as a replacement mark, and the string glued back
 * together would stop parsing as JSON. So the boundary is moved.
 */
private fun splitKeepingPairs(text: String, size: Int): List<String> {
    val parts = mutableListOf<String>()
    var start = 0

    while (start < text.length) {
        var end = minOf(start + size, text.length)
        if (end < text.length && text[end - 1].isHighSurrogate() && end - 1 > start) end--
        parts.add(text.substring(start, end))
        start = end
    }

    return parts
}

/**
 * How long we wait before handing over what has accumulated. Shorter than a frame of the panel (see
 * [frameRate]), and a delay of one sixtieth of a second is indistinguishable from instant to the eye.
 */
private const val FLUSH_DELAY_MS = 16

/** The limit on one batch by message count - see flush. */
private const val MAX_BATCH = 200

/**
 * And the limit on its weight, which is the one that matters - see take. Well inside a single trip into
 * the page, so that the batch travels whole and the gluing of parts stays the rare exception it was
 * meant to be.
 */
private const val MAX_BATCH_CHARS = 64 * 1024

/**
 * How many characters are carried into the page at once - see receiveCalls. A quarter of a megabyte
 * passes with room to spare, and a longer batch travels in several parts.
 */
private const val MAX_CHUNK_CHARS = 256 * 1024

/** How often a full frame is asked for while messages keep streaming. */
private const val HEAL_PERIOD_MS = 1000L

/** How long after the last batch we ask for a full frame once more - this time on a clean slate. */
private const val HEAL_SETTLE_MS = 250

/** How long after the mouse has stopped we ask for a frame - see [WebviewHost.scheduleHoverFrame]. */
private const val HOVER_SETTLE_MS = 80

/** What the page is asked to say, and the call that asks it to - see [PageChannel.check]. */
private const val ANSWER = "here"
private const val ASK_CALL = "window.__accSend && window.__accSend('$ANSWER');"

/**
 * How long after the page's process died it is loaded again - see [WebviewHost.pageDied]. Not from inside
 * the browser's own report of the death: reloading right there is how Electron crashed on the same event,
 * and a moment lets the dead process be cleared away first.
 */
private const val RELOAD_DELAY_MS = 500

/**
 * The most frames a second the page may hand over to the IDE.
 *
 * Every frame is a repaint on the IDE's own thread, the one that also takes the keys, and all the IDE's
 * windows share it. Since 2026.3 the platform allows 120, and any endless animation reaches that, however
 * small: two panels with one pulsing dot each kept the thread 94% busy, and typing in the editor fell behind.
 *
 * The builder is enough. In 2026.2 an out-of-process browser never receives the number, neither this one nor
 * the registry's, but it draws 30 by itself.
 */
private const val MAX_FRAME_RATE = 30

/** The IDE's own setting for the same limit: Help | Find Action, Registry. */
private const val FRAME_RATE_KEY = "ide.browser.jcef.osr.framerate"

/** The frame rate for the panel, given the IDE's own: a lower one somebody chose stands, zero is no choice. */
internal fun frameRate(ofIde: Int): Int = if (ofIde in 1..MAX_FRAME_RATE) ofIde else MAX_FRAME_RATE

/**
 * The embedded browser plus the message channel between the interface and the shell.
 *
 * Outwards it offers two things: a component for the panel, and the pair "send into the interface" /
 * "receive from the interface". Nothing here knows about the agent: what arrives are ready JSON
 * strings.
 */
internal class WebviewHost(
    parentDisposable: Disposable,
    /** The theme the page opens in - see [startUrl]. */
    private val startTheme: String,
    /** The id of the conversation on screen went to the clipboard from the right-click menu (see PanelContextMenu). */
    private val onSessionIdCopied: () -> Unit = {},
    /**
     * The page's process keeps dying and is no longer brought back by itself (see [PageCrashes]). Called off
     * the IDE's thread; the panel decides what to show instead.
     */
    private val onPageLost: () -> Unit = {},
    private val onMessage: (String) -> Unit,
) : Disposable {

    private val lifetime = WebviewLifetime()
    private val browser = createBrowser()

    private val fromWebview = JBCefJSQuery.create(browser as JBCefBrowserBase)

    /**
     * Where the page's messages are handled: one at a time and in the order they came, but not on the thread
     * they came on.
     *
     * That thread belongs to the browser. The browser hands a message over by calling into the IDE and
     * waiting for the call to return, and not every handler is quick: a prompt to a sleeping tab starts the
     * agent's process right there - seen in the IDE's log, the process created inside the browser's callback
     * (2026-10-30, while the "white panel" was being looked into). All that time the thread the browser
     * called from did nothing else.
     */
    private val inbox = AppExecutorUtil.createBoundedApplicationPoolExecutor("Amazing Claude Code panel messages", 1)

    /** How many times in a row the page's process has died - see [pageDied]. */
    private val crashes = PageCrashes()

    /**
     * Where the page is loaded from. Kept here because asking the browser for it is a question to another
     * process that waits for the answer with no deadline: asked before every batch, only to name the script's
     * source, it is what froze the IDE (see [PageChannel]).
     */
    private val pageUrl = startUrl()

    /** Every call into the browser goes through here, and none is made on the caller's own thread. */
    private val channel = PageChannel(
        worker = AppExecutorUtil.createBoundedApplicationPoolExecutor("Amazing Claude Code browser calls", 1),
        isAlive = { lifetime.isAlive },
        deliver = ::deliver,
        ask = { browser.cefBrowser.executeJavaScript(ASK_CALL, pageUrl, 0) },
        reload = { browser.cefBrowser.reload() },
        onStall = BrowserLoss::stalled,
    )

    /**
     * The browser and what belongs to it. Deliberately not under [lifetime]: that tree is taken apart on the
     * IDE's thread, and these are let go of on the channel's (see [dispose]).
     */
    private val resources = Disposer.newDisposable("Amazing Claude Code panel browser resources")

    /** Whether a whole frame has been asked for and its turn has not come yet - see [repaintWhole]. */
    private val repaintWaiting = AtomicBoolean()

    // Created in init after their lifetime has been registered in the disposable tree.
    private val stallWatch: ScheduledFuture<*>
    private val flushAlarm: Alarm
    private val healAlarm: Alarm
    private val hoverAlarm: Alarm
    private val reloadAlarm: Alarm

    /** When a whole frame was last asked to be redrawn - see [heal]. Known to the channel's thread alone. */
    private var lastHealAt = 0L

    /**
     * The conversation on screen, for the right-click menu to offer its id (see PanelContextMenu). Told by the
     * page whenever the tab or its conversation changes, rather than asked when the menu opens: the menu is
     * built on the browser's own thread, and an answer from the page could not reach it in time.
     */
    @Volatile
    var sessionMenu: SessionMenu? = null

    val component: JComponent get() = browser.component

    init {
        Disposer.register(parentDisposable, this)
        stallWatch = AppExecutorUtil.getAppScheduledExecutorService().scheduleWithFixedDelay(
            // A browser that has stopped is asked nothing: every question would be a call into a closed socket.
            { if (!BrowserLoss.happened) channel.check() },
            PageChannel.CHECK_PERIOD_SECONDS,
            PageChannel.CHECK_PERIOD_SECONDS,
            TimeUnit.SECONDS,
        )
        Disposer.register(this, lifetime)
        Disposer.register(resources, browser)
        Disposer.register(resources, fromWebview)

        flushAlarm = Alarm(Alarm.ThreadToUse.POOLED_THREAD, lifetime)
        healAlarm = Alarm(Alarm.ThreadToUse.POOLED_THREAD, lifetime)
        // An alarm of its own rather than healAlarm's: they cancel each other's requests, and a mouse
        // moving over a panel that is streaming events would keep pushing the settled frame away.
        hoverAlarm = Alarm(Alarm.ThreadToUse.POOLED_THREAD, lifetime)
        reloadAlarm = Alarm(Alarm.ThreadToUse.POOLED_THREAD, lifetime)

        // Both listeners are the same object: moving over the panel lights something up, leaving it puts
        // that something out, and each of those is a frame that has to reach the IDE (see
        // scheduleHoverFrame).
        val mouse = object : MouseAdapter() {
            override fun mouseMoved(event: MouseEvent) = scheduleHoverFrame()
            override fun mouseDragged(event: MouseEvent) = scheduleHoverFrame()
            override fun mouseExited(event: MouseEvent) = scheduleHoverFrame()
        }
        browser.component.addMouseMotionListener(mouse)
        browser.component.addMouseListener(mouse)

        // Linux only: Ctrl+V can reach the browser without its Ctrl, so the IDE takes it first (see PasteKeys).
        PasteKeys.install(browser.component, lifetime) { letter ->
            send("""{"type":"pasteKeys","letter":${literal(letter)}}""")
        }

        fromWebview.addHandler { payload: String ->
            channel.heard()
            // Into the inbox, and the browser's thread is let go at once (see inbox). A message still in
            // the inbox when the panel closes is dropped, as one still in flight always was.
            if (payload != ANSWER) inbox.execute { if (lifetime.isAlive) onMessage(payload) }
            null
        }

        browser.jbCefClient.addLoadHandler(
            object : CefLoadHandlerAdapter() {
                /**
                 * The page is loading again - the person may have reloaded it from the crash screen, for
                 * instance. The message receiver lives in that page and disappears with it, so we clear
                 * the readiness: until the new one is in place everything goes into the queue. Otherwise
                 * a running turn's events (and its result) would be sent into nothing and lost forever -
                 * the panel would come back with an idle input in the middle of the work.
                 */
                override fun onLoadStart(browser: CefBrowser?, frame: CefFrame?, transitionType: CefRequest.TransitionType?) {
                    if (frame?.isMain != true) return
                    channel.pageLoading()
                }

                override fun onLoadEnd(browser: CefBrowser, frame: CefFrame, httpStatusCode: Int) {
                    if (!frame.isMain) return
                    thisLogger().info("Webview loaded: $pageUrl (HTTP $httpStatusCode)")
                    channel.bridge(::installBridge)
                }
            },
            browser.cefBrowser,
        )

        keepNavigationOutside()
        watchPageProcess()

        browser.jbCefClient.addContextMenuHandler(PanelContextMenu({ sessionMenu }, onSessionIdCopied), browser.cefBrowser)

        thisLogger().info("Webview renders offscreen: ${browser.isOffScreenRendering}")

        BrowserLoss.install()
        WebviewResources.register()
        // On the spot, unlike every later call: the browser behind it is made when the panel is first shown,
        // and until then the platform only remembers the address.
        browser.loadURL(pageUrl)
    }

    /**
     * The panel is an interface, not a browser: any departure from its own page is handed to the system
     * browser.
     *
     * The feed's cards already open links outside (see openExternal), but navigation can be reached past
     * them too: with the middle mouse button, by a link in an unexpected place, by a redirect, by
     * `target="_blank"`. It happened once: a click on a link carried the whole panel off to a GitHub
     * page - with the chat interface replaced by someone else's site and not a single "back" button.
     *
     * We intercept at the browser's own level: nothing gets past here by any route.
     */
    private fun keepNavigationOutside() {
        browser.jbCefClient.addRequestHandler(
            object : CefRequestHandlerAdapter() {
                override fun onBeforeBrowse(
                    browser: CefBrowser?,
                    frame: CefFrame?,
                    request: CefRequest?,
                    userGesture: Boolean,
                    isRedirect: Boolean,
                ): Boolean {
                    val url = request?.url ?: return false
                    if (isOwnPage(url)) return false

                    BrowserUtil.browse(url)
                    // true means "cancel the navigation": the panel's page stays where it is.
                    return true
                }
            },
            browser.cefBrowser,
        )

        browser.jbCefClient.addLifeSpanHandler(
            object : CefLifeSpanHandlerAdapter() {
                override fun onBeforePopup(
                    browser: CefBrowser?,
                    frame: CefFrame?,
                    targetUrl: String?,
                    targetFrameName: String?,
                ): Boolean {
                    val url = targetUrl.orEmpty()
                    if (url.isNotBlank() && !isOwnPage(url)) BrowserUtil.browse(url)
                    // The embedded browser never opens a window of its own.
                    return true
                }
            },
            browser.cefBrowser,
        )
    }

    /**
     * The page's process died while the browser around it lives on - see [PageCrashes] for why it is loaded
     * again and when it is not.
     */
    private fun watchPageProcess() {
        browser.jbCefClient.addRequestHandler(
            object : CefRequestHandlerAdapter() {
                override fun onRenderProcessTerminated(
                    browser: CefBrowser?,
                    status: CefRequestHandler.TerminationStatus?,
                    errorCode: Int,
                    errorString: String?,
                ) = pageDied(status, errorCode)
            },
            browser.cefBrowser,
        )
    }

    private fun pageDied(status: CefRequestHandler.TerminationStatus?, errorCode: Int) {
        // The whole browser went with it: there is nothing left to load the page into (see BrowserLoss).
        if (BrowserLoss.happened) return

        lifetime.ifAlive {
            // The receiver died with the page: until the new one is in place, everything waits in the queue.
            channel.pageLoading()

            val again = crashes.reloadAfterCrash()
            thisLogger().warn("The panel's page process ended ($status, code $errorCode); ${if (again) "loading it again" else "giving up"}")
            DiagnosticsLog.note(DiagnosticsLog.PANEL, "page process ended: $status, code $errorCode, ${if (again) "reloading" else "gave up"}")

            if (again) reloadAlarm.addRequest(::reloadPage, RELOAD_DELAY_MS) else onPageLost()
        }
    }

    private fun reloadPage() {
        channel.call { browser.cefBrowser.reload() }
    }

    /**
     * Our own page is the one we loaded ourselves: the plugin's resources or Vite's dev server. Internal
     * addresses (`about:blank`, the developer tools) are ours too: handing them to the system browser is
     * meaningless.
     *
     * We compare a parsed address rather than the start of a string. By the start of a string
     * `http://acc-webview.example.com` would also count as ours - someone else's site that only has to
     * match the first few characters to carry the whole panel off to itself; `http://localhost:5173`
     * would take `:51730` for itself in exactly the same way.
     */
    private fun isOwnPage(url: String): Boolean {
        if (url.startsWith("about:") || url.startsWith("devtools://") || url.startsWith("chrome-devtools://")) return true

        val origin = originOf(url) ?: return false
        if (origin == originOf(WebviewResources.ORIGIN)) return true

        return devUrl.isNotBlank() && origin == originOf(devUrl)
    }

    /** The scheme, host and port - what makes a page ours. The path does not matter for that. */
    private fun originOf(url: String): String? = runCatching {
        val uri = URI(url)
        val host = uri.host ?: return@runCatching null
        "${uri.scheme.orEmpty().lowercase()}://${host.lowercase()}:${uri.port}"
    }.getOrNull()

    /**
     * Send a message into the interface. The order is kept even while the page is still loading.
     *
     * It does not travel at once: messages accumulate and go as a batch (see [FLUSH_DELAY_MS]). The
     * agent runs with partial messages, that is, during an answer events pour in by the dozen per
     * second, and every separate trip into the page is both a call across a process boundary and a task
     * of its own in the browser, which it can no longer merge with its neighbours: as many messages, as
     * many full interface repaints. As a batch they turn into one.
     */
    fun send(json: String) {
        // A browser that has stopped takes nothing: every call into it would be a call into a closed socket.
        if (BrowserLoss.happened) return

        lifetime.ifAlive {
            if (channel.offer(json)) flushAlarm.addRequest({ channel.call(channel::flush) }, FLUSH_DELAY_MS)
        }
    }

    /** Open the browser's developer tools - there is no debugging the interface otherwise. */
    fun openDevTools() {
        channel.call { browser.openDevtools() }
    }

    /**
     * Set the cursor the page asks for.
     *
     * Usually that is the browser's own concern, but here it renders offscreen, by default in a separate
     * process (the platform's own choice - see createBrowser), and its cursor does not reach the IDE's
     * window: over the panel's buttons an ordinary arrow would remain. The names arrive the same as in CSS.
     */
    fun setCursor(cursor: String) {
        val type = when (cursor) {
            "pointer" -> Cursor.HAND_CURSOR
            "text" -> Cursor.TEXT_CURSOR
            /*
             * Dragging: AWT has no grabbing hand of its own, and the nearest thing in meaning is the move
             * cursor - everywhere but macOS, where it is not drawn at all. The runtime builds that one
             * through a private AppKit cursor this system no longer has, and what comes out is an ordinary
             * arrow: seen live over the grip of a scenario's row, where the hand holds the row itself.
             * There the pointing hand is the nearest thing that is actually drawn, and it is what every
             * other button of the panel already shows.
             */
            "grab", "grabbing", "move" -> if (SystemInfo.isMac) Cursor.HAND_CURSOR else Cursor.MOVE_CURSOR
            "col-resize", "ew-resize" -> Cursor.E_RESIZE_CURSOR
            "row-resize", "ns-resize" -> Cursor.N_RESIZE_CURSOR
            "wait", "progress" -> Cursor.WAIT_CURSOR
            "crosshair" -> Cursor.CROSSHAIR_CURSOR
            else -> Cursor.DEFAULT_CURSOR
        }

        val component = browser.component
        val predefined = Cursor.getPredefinedCursor(type)
        ApplicationManager.getApplication().invokeLater {
            lifetime.ifAlive {
                // The page's message and this call are a whole event apart: by now the panel may have been
                // closed with its tab, or the project closed along with it, and there is no one left to dress
                // up.
                component.cursor = predefined
                // By the same trick the platform's own ThreeComponentsSplitter divider uses: component.cursor
                // alone is not always enough over the window's glass pane - that pane is what answers for
                // what is seen above a component while the mouse moves across it.
                //
                // Asked for through IdeGlassPaneUtil, and the failure caught rather than avoided. It answers
                // a component outside a window by throwing ("Component must be visible in order to find glass
                // pane for it"), and outside a window is a perfectly ordinary state here: the panel is hidden,
                // moved elsewhere in the interface or closed altogether while the page's last cursor message
                // is still on its way. That exception is worth swallowing, not routing around - looking the
                // pane up by hand instead ("component.rootPane?.glassPane as? IdeGlassPane") found nothing in
                // the ordinary case as well, and the hand over every button in the panel disappeared with it.
                //
                // No pane means there is nothing to ask, and the cursor set on the component itself above is
                // enough until the panel is visible again.
                val pane = runCatching { IdeGlassPaneUtil.find(component) }.getOrNull() ?: return@ifAlive
                pane.setCursor(predefined, this)
            }
        }
    }

    /**
     * Give the panel the keyboard focus.
     *
     * Needed after a file is dragged in: it is dragged from the project tree, the focus stays there, and
     * typing into the input field without a mouse click would be impossible. In two steps, because the
     * focus here is double: first the IDE's component gets it, and only inside that the page itself,
     * which Swing knows nothing about.
     */
    fun focus() {
        if (!lifetime.isAlive) return

        browser.component.requestFocusInWindow()
        channel.call { browser.cefBrowser.setFocus(true) }
    }

    /**
     * Scale the whole page - that is how the panel follows the font size in the IDE's settings without
     * rewriting sizes in the styles (see IdeTypography).
     *
     * This is a multiplier rather than a zoom level: the browser itself counts zoom in steps of 1.2, but
     * the platform takes multiples (1.0 being a hundred per cent) and converts them into steps for us. A
     * logarithm of our own has no place here - it would be applied second and squash the page down to
     * the smallest possible scale.
     */
    fun setZoom(scale: Double) {
        if (scale <= 0) return
        channel.call { browser.zoomLevel = scale }
    }

    /**
     * Release the browser after the lifetime has stopped callbacks - on the channel's thread rather than on
     * this one, which is the IDE's: letting go of the page's messages waits for the browser's answer (see
     * PageChannel.release).
     */
    override fun dispose() {
        stallWatch.cancel(false)
        channel.release { Disposer.dispose(resources) }
    }

    private fun installBridge() {
        // The interface sends through window.__accSend and receives through window.__accReceive, which it
        // declares itself. Readiness is announced with an event: the page may have rendered before the
        // bridge was in place.
        // __accChunk gathers a batch that arrived in parts (see receiveCalls): the parts come in order
        // over the same channel, and their numbers let the page detect a missing part. The buffer lives
        // in the page itself and disappears with it - an unsent tail after a reload has nothing to glue
        // itself to.
        val bridge = """
            window.__accSend = function (payload) {
                ${fromWebview.inject("payload")}
            };
            window.__accLost = function (reason, expected, got) {
                window.__accParts = null;
                // One broken batch, one word about it. Every part after the one that went missing arrives
                // to a buffer that is no longer there and would say so again - three warnings in the log
                // and three lines in the ring buffer for a single mishap, pushing out the very context the
                // buffer is kept for. The next batch to begin at its first part says its own piece.
                if (window.__accLostSaid) return;
                window.__accLostSaid = true;
                if (window.__accSend) {
                    window.__accSend(JSON.stringify({
                        type: 'channelLoss', reason: reason, expected: expected, got: got
                    }));
                }
            };
            window.__accChunk = function (part, index, total) {
                if (index === 0) {
                    window.__accParts = [];
                    window.__accLostSaid = false;
                }
                var parts = window.__accParts;
                if (!parts || parts.length !== index) {
                    window.__accLost('order', parts ? parts.length : -1, index);
                    return;
                }
                parts.push(part);
                if (index + 1 < total) return;
                window.__accParts = null;
                var joined = parts.join('');
                var batch;
                try {
                    batch = JSON.parse(joined);
                } catch (error) {
                    window.__accLost('parse', total, joined.length);
                    return;
                }
                if (window.__accReceive) window.__accReceive(batch);
            };
            window.dispatchEvent(new Event('acc:ready'));
        """.trimIndent()

        browser.cefBrowser.executeJavaScript(bridge, pageUrl, 0)
    }

    private fun deliver(batch: List<String>) {
        for (call in receiveCalls(batch)) {
            browser.cefBrowser.executeJavaScript(call, pageUrl, 0)
        }

        heal()
    }

    /**
     * Ask the browser to redraw a whole frame.
     *
     * The panel renders offscreen (the platform's own choice - see createBrowser), that is,
     * a finished frame travels from a separate process through shared memory, while the IDE updates only
     * the changed pieces on its side. Under a stream of events the frames overlap, and a band from an
     * old one stays on the panel: one state on the left, another on the right. It does not pass by
     * itself - the following frames touch only small things like a running counter, and nobody repaints
     * the band.
     *
     * A full frame wipes that band out. We ask for one no more than once a second while the stream runs,
     * and once more when the stream has settled: that way a tear lives for fractions of a second instead
     * of "until you touch the panel", and on a quiet panel this work does not happen at all.
     */
    private fun heal() {
        if (System.currentTimeMillis() - lastHealAt >= HEAL_PERIOD_MS) repaintNow()

        lifetime.ifAlive {
            healAlarm.cancelAllRequests()
            healAlarm.addRequest(::repaintWhole, HEAL_SETTLE_MS)
        }
    }

    /**
     * A frame right after the mouse has stopped.
     *
     * What is hovered the page decides itself and instantly - but seeing it means a new frame, and the
     * panel renders offscreen: the frame is drawn in another process and travels to the IDE, which puts
     * up whatever last reached it. While the mouse moves, frames come one after another and the
     * highlight follows the cursor. Stop over an entry, and the last frame - the one where that entry is
     * lit - can be the one still on its way: the panel goes quiet, nothing asks for a redraw, and the
     * highlight appears only when the mouse is nudged again. A menu is exactly where one stops: the
     * cursor comes to rest over an entry while the eyes read it.
     *
     * So after the mouse has settled we ask for the frame ourselves, once. Nothing here decides what is
     * hovered or redraws the highlight - it is already drawn, this only fetches the picture of it. The
     * mouse leaving the panel counts as settling too: otherwise the last frame keeps an entry lit under
     * a cursor that is long gone.
     */
    private fun scheduleHoverFrame() {
        lifetime.ifAlive {
            hoverAlarm.cancelAllRequests()
            hoverAlarm.addRequest(::repaintWhole, HOVER_SETTLE_MS)
        }
    }

    /**
     * The same thing, but for an outside reason: we came back to the IDE's window - and the frame there
     * may have been left torn since last time.
     *
     * Asked for on the IDE's own thread, so it only leaves a word here. A window switched back and forth asks
     * again and again, and the frames that have not been drawn yet are one frame.
     */
    fun repaintWhole() {
        if (BrowserLoss.happened) return

        channel.callOnce(repaintWaiting, ::repaintNow)
    }

    /** Always on the channel's thread. */
    private fun repaintNow() {
        lastHealAt = System.currentTimeMillis()
        if (browser.isOffScreenRendering) browser.cefBrowser.invalidate()
        // One invalidate does not fix everything: the band may have stayed in the frame the IDE already
        // holds on its side. repaint() is safe from any thread.
        browser.component.repaint()
    }

    /** Vite's dev server address, if the panel was asked to load from it rather than from the plugin's resources. */
    private val devUrl: String get() = System.getProperty("acc.webview.devUrl").orEmpty()

    /**
     * Where the page is loaded from - and in which theme it paints its first frame.
     *
     * The theme rides in the address because nothing else is there early enough: the page paints before its
     * receiver exists, so a message saying "light" would arrive after a frame of ink on a light IDE. The
     * page reads it before it renders (see theme.ts) and takes every later word from the `theme` message.
     * A reload keeps the address, and with it the theme of the moment the panel was built - the message
     * that follows the reload puts that right a frame later.
     */
    private fun startUrl(): String {
        if (devUrl.isNotBlank()) {
            thisLogger().info("Loading webview from dev server: $devUrl")
            return withTheme(devUrl, startTheme)
        }
        return withTheme("${WebviewResources.ORIGIN}/index.html", startTheme)
    }

    internal companion object {

        /** Whether this IDE can show the embedded browser the panel lives in. */
        fun isSupported(): Boolean {
            loadProxySettings()
            return JBCefApp.isSupported()
        }

        /**
         * The address with the theme added to its query - after a query the address may already have (a
         * dev server's), and before a fragment, which is where a query stops being one.
         */
        fun withTheme(url: String, theme: String): String {
            val fragment = url.indexOf('#').takeIf { it >= 0 } ?: url.length
            val head = url.substring(0, fragment)
            val separator = if ('?' in head) '&' else '?'
            return "$head${separator}theme=$theme${url.substring(fragment)}"
        }

        private fun createBrowser(): JBCefBrowser {
            loadProxySettings()
            // No setOffScreenRendering here, neither way: the builder already takes offscreen from the IDE's
            // registry (ide.browser.jcef.osr.enabled, on by default). An in-process JCEF would honour `false`
            // and draw the browser over undocked tool windows, and `true` throws when that key is off.
            return JBCefBrowser.createBuilder()
                .setWindowlessFramerate(frameRate(Registry.intValue(FRAME_RATE_KEY, MAX_FRAME_RATE)))
                .build()
        }

        /**
         * Read proxy settings before JCEF's static initializer can be the first to create their services.
         *
         * The error still occurs in WebStorm 2026.2.3: HttpConfigurable creates ProxyMigrationService
         * under JBCefApp.Holder, where the platform forbids service creation. Reading the configuration
         * through the public ProxySettings API initializes it from ordinary code. Merely getting the
         * ProxySettings service leaves the configuration lazy, and the old JBCefProxySettings entry point
         * is internal API that the marketplace's verifier rejects.
         */
        private fun loadProxySettings() {
            runCatching { ProxySettings.getInstance().getProxyConfiguration() }
                .onFailure { thisLogger().warn("Could not read the IDE proxy settings up front", it) }
        }
    }
}
