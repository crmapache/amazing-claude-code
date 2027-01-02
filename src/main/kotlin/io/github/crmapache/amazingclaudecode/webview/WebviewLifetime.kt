package io.github.crmapache.amazingclaudecode.webview

import com.intellij.openapi.Disposable

/**
 * Stops callbacks before the browser and its timers are disposed.
 *
 * A parent's dispose() runs after its children, so a flag set there cannot protect those children.
 * beforeTreeDispose() runs first. It takes the same lock as callbacks, letting any current use finish
 * and refusing later uses before the platform starts releasing the resources.
 *
 * The IDE's own thread takes that lock too, so nothing under it may wait: it is for the queue and the
 * timers. A call into the browser waits for another process and never belongs here - see [PageChannel].
 */
internal class WebviewLifetime : Disposable.Parent {

    private val lock = Any()
    private var closed = false

    /** Whether the callback ran while the resources were still available. It must not wait for anything. */
    fun ifAlive(action: () -> Unit): Boolean = synchronized(lock) {
        if (closed) return false
        action()
        true
    }

    /**
     * Whether the resources are still there, asked without holding them for the length of a task - for
     * work that runs long and only has to know whether to start at all (see WebviewHost's message inbox).
     */
    val isAlive: Boolean get() = synchronized(lock) { !closed }

    override fun beforeTreeDispose() {
        synchronized(lock) { closed = true }
    }

    override fun dispose() = Unit
}
