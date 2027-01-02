package io.github.crmapache.amazingclaudecode.remote

import com.intellij.testFramework.fixtures.BasePlatformTestCase
import java.lang.reflect.Proxy
import java.net.Authenticator
import java.net.CookieHandler
import java.net.ProxySelector
import java.net.http.HttpClient
import java.net.http.HttpRequest
import java.net.http.HttpResponse
import java.net.http.WebSocket
import java.nio.ByteBuffer
import java.time.Duration
import java.util.Optional
import java.util.concurrent.CompletableFuture
import java.util.concurrent.Executor
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLParameters

/**
 * What the line does when the relay hangs up on it, and when the socket will not take a frame - against
 * a socket that only remembers what it was handed.
 */
class RelayLinkTest : BasePlatformTestCase() {

    private val outbox = RemoteOutbox(maxFrames = 3)

    private val sent = ArrayList<String>()

    private val resynced = ArrayList<String>()

    /** The frame the socket refuses. It always says it is closed, so that no retry is scheduled after one. */
    private var refused: String? = null

    private lateinit var listener: WebSocket.Listener

    private val socket = fake(WebSocket::class.java) { _, name, args ->
        when (name) {
            "sendBinary" -> {
                val word = Charsets.UTF_8.decode(args[0] as ByteBuffer).toString()
                check(word != refused) { "Send pending" }
                sent += word
                CompletableFuture.completedFuture(null)
            }

            "isOutputClosed" -> true
            else -> null
        }
    }

    private val builder = fake(WebSocket.Builder::class.java) { self, name, args ->
        if (name == "buildAsync") {
            listener = args[1] as WebSocket.Listener
            CompletableFuture.completedFuture(socket)
        } else {
            self
        }
    }

    private val link = RelayLink(
        address = ByteArray(Frame.ADDRESS_BYTES),
        relayUrl = "ws://relay.invalid",
        outbox = outbox,
        onFrame = {},
        onState = {},
        onResyncSent = { resynced += it },
        clientOf = { Dialler(builder) },
    )

    override fun setUp() {
        super.setUp()
        link.start()
    }

    override fun tearDown() {
        try {
            // The next dial is already scheduled, and finds the line stopped.
            link.stop()
        } finally {
            super.tearDown()
        }
    }

    fun `test a line over the relay's rate comes back, whichever code says so`() {
        for (code in listOf(4002, 1013)) {
            listener.onClose(socket, code, "too many frames")

            assertEquals(RelayLink.State.RECONNECTING, link.state)
        }
    }

    fun `test a version the relay does not speak is still a refusal`() {
        listener.onClose(socket, 4002, "unsupported wire version")

        assertEquals(RelayLink.State.REFUSED, link.state)
    }

    fun `test what the socket would not take goes back in order`() {
        listOf("one", "two", "three").forEach { outbox.offer(PHONE, it.toByteArray()) }
        refused = "two"

        link.flush(::resync)

        assertEquals(listOf("one"), sent)
        assertEquals(listOf("two", "three"), outbox.drain(::resync).map { String(it.frame) })
    }

    fun `test a collapse is told of only once its marker has gone out`() {
        repeat(5) { outbox.offer(PHONE, "feed".toByteArray()) }
        refused = "resync"

        link.flush(::resync)
        assertTrue(resynced.isEmpty())

        refused = null
        link.flush(::resync)
        assertEquals(listOf(PHONE), resynced)
    }

    private fun resync(@Suppress("UNUSED_PARAMETER") deviceId: String): ByteArray = "resync".toByteArray()

    private fun <T> fake(type: Class<T>, answer: (Any, String, Array<out Any?>) -> Any?): T = type.cast(
        Proxy.newProxyInstance(type.classLoader, arrayOf(type)) { self, method, args ->
            answer(self, method.name, args ?: emptyArray())
        },
    )

    /** A client whose websockets come from [builder]; the rest is the JDK's own, and never asked. */
    private class Dialler(
        private val builder: WebSocket.Builder,
        private val real: HttpClient = newHttpClient(),
    ) : HttpClient() {
        override fun newWebSocketBuilder(): WebSocket.Builder = builder

        override fun cookieHandler(): Optional<CookieHandler> = real.cookieHandler()
        override fun connectTimeout(): Optional<Duration> = real.connectTimeout()
        override fun followRedirects(): Redirect = real.followRedirects()
        override fun proxy(): Optional<ProxySelector> = real.proxy()
        override fun sslContext(): SSLContext = real.sslContext()
        override fun sslParameters(): SSLParameters = real.sslParameters()
        override fun authenticator(): Optional<Authenticator> = real.authenticator()
        override fun version(): Version = real.version()
        override fun executor(): Optional<Executor> = real.executor()

        override fun <T> send(request: HttpRequest, handler: HttpResponse.BodyHandler<T>): HttpResponse<T> =
            real.send(request, handler)

        override fun <T> sendAsync(
            request: HttpRequest,
            handler: HttpResponse.BodyHandler<T>,
        ): CompletableFuture<HttpResponse<T>> = real.sendAsync(request, handler)

        override fun <T> sendAsync(
            request: HttpRequest,
            handler: HttpResponse.BodyHandler<T>,
            pushes: HttpResponse.PushPromiseHandler<T>?,
        ): CompletableFuture<HttpResponse<T>> = real.sendAsync(request, handler, pushes)
    }

    companion object {
        private const val PHONE = "phone"
    }
}
