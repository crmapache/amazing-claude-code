package io.github.crmapache.amazingclaudecode.claude

/**
 * One and the same model, whatever it happens to be called this time.
 *
 * Three names for one model travel through the plugin at once and none of them match as strings: what a
 * person picks and the CLI is launched with (`opus`, `opus[1m]`), what the catalogue expands that into
 * (`claude-opus-5`, sometimes with a window mark), and the signature under an answer in a transcript
 * (`claude-opus-5`, and for some families with a build date - `claude-haiku-4-5-20251001`).
 *
 * The panel has had this rule from the start (`modelKey` in catalog.ts) because the bottom line kept
 * renaming itself; the IDE side had none, and compared strings. That is what made a conversation opened
 * from the history come up on a model nobody chose: its transcript signs `claude-opus-5`, the account's
 * catalogue holds `opus`, the two do not match, and the model was clamped away as one the account cannot
 * run (see ClaudeAccounts.canRun). It arrived on the default instead - and the panel, seeing the replay
 * say Opus and the live process say Sonnet, announced it as a swap by Claude Code, which is the one
 * explanation that was not true.
 *
 * This is a `Frame.kt`/`frame.ts` case: the same rule on both sides, held by a test on each of them, and
 * changed on both or on neither.
 */
internal object ModelNames {

    /**
     * The comparable key: the family and the generation, with everything else dropped.
     *
     * A window mark says nothing about which model this is - `opus[1m]` is Opus - and a build date says
     * nothing to anyone. What is left tells models genuinely apart.
     */
    fun key(model: String): String {
        val bare = model.lowercase().substringBefore('[')
        val family = FAMILIES.firstOrNull { bare.contains(it) } ?: bare.removePrefix("claude-")
        val version = versionOf(bare)

        return if (version.isEmpty()) family else "$family-$version"
    }

    /** Two names for one and the same model. */
    fun same(one: String, other: String): Boolean = key(one) == key(other)

    /**
     * Whether a set of names holds this model under any of its names.
     *
     * The plain family name and the full identifier are both accepted for each other: a catalogue that
     * knows `opus` and a transcript that says `claude-opus-5` are talking about the same thing, and the
     * generation is only meaningful when both sides name one.
     *
     * The window mark is the one part of a name this IS strict about, and one way round only. A marked
     * name is held by an entry carrying the same mark and by nothing else: the large window is a thing an
     * account has or has not, and the CLI's catalogue names `opus[1m]` beside `opus` only where it has it -
     * a conversation brought up with a mark the account cannot serve looks perfectly well and dies on the
     * first message (see ClaudeAccounts.canRun). An unmarked name is held by a marked entry as before: a
     * model served at the large window is served at the ordinary one.
     */
    fun holds(names: Collection<String>, model: String): Boolean {
        val wanted = key(model)
        val mark = markOf(model)

        return names.any { name ->
            val known = key(name)
            (known == wanted || known == family(wanted) || family(known) == wanted || sameBuild(name, model)) &&
                (mark.isEmpty() || markOf(name) == mark)
        }
    }

    /**
     * One dated build in two spellings: Vertex's catalogue lists `claude-opus-4-1@20250805`, and the answers
     * it gives are signed `claude-opus-4-1-20250805`.
     *
     * The keys of the two differ (the `@` swallows the last digit of the version), so a conversation opened
     * from the history on Vertex was refused the very model it was held on and came up on the account's
     * default. The signature is safe to launch on as it is: the CLI turns it into the provider's spelling
     * itself (checked on 2.1.355 against a stub of Vertex).
     *
     * Beside [key] rather than inside it: a key that read the `@` would also start telling Vertex's builds
     * apart where they are held as one today, and refuse models that launch now.
     */
    fun sameBuild(one: String, other: String): Boolean = dashed(one) == dashed(other)

    private fun dashed(model: String): String = unmarked(model.lowercase()).replace('@', '-')

    /**
     * Whether the signature under an answer names a model at all.
     *
     * Two kinds of signature do not. The CLI signs the words it puts in the model's mouth itself with a
     * mark in angle brackets - `<synthetic>` closes a turn the person interrupted, an unknown command, the
     * text of an API error. And some proxies and model routers sign part of their answers with the bare
     * word `custom`, between answers signed with the real model (PR #25). Neither is a model anybody can
     * be launched on, and taking one for a model gets three things wrong: a conversation opened from the
     * history comes up on it (see ClaudeHistory.lastModel), the statistics' models card grows a row for
     * something nobody ran and takes the turn away from the model that did the work, and the feed
     * announces a swap that never happened. The panel's feed drops the same signatures (realModel in
     * feed/build.ts).
     */
    fun isModel(signature: String): Boolean =
        signature.isNotEmpty() && !signature.startsWith("<") && !signature.equals(PLACEHOLDER, ignoreCase = true)

    private const val PLACEHOLDER = "custom"

    /** The name without its window mark - `claude-opus-5` for `claude-opus-5[1m]`; an unmarked name as it is. */
    fun unmarked(model: String): String = model.substringBefore('[')

    /** The window mark alone, in lowercase - `1m` - and empty for a name without one. */
    private fun markOf(model: String): String = MARK.find(model.lowercase())?.groupValues?.get(1).orEmpty()

    private val MARK = Regex("""\[([^\]]*)\]""")

    /** The family alone - `haiku` for `claude-haiku-4-5-20251001` - and a name with no known family as it is. */
    fun familyOf(model: String): String = family(key(model))

    private fun family(key: String): String = key.substringBefore('-')

    /** `claude-opus-4-8` is 4.8, `claude-haiku-4-5-20251001` is 4.5 - the dated tail is not a version. */
    private fun versionOf(model: String): String =
        model.split('-').filter { part -> part.length < 5 && part.isNotEmpty() && part.all(Char::isDigit) }.joinToString(".")

    /** Longest first: `opusplan` contains `opus`, and reading it as Opus would be another model. */
    private val FAMILIES = listOf("fable", "opusplan", "opus", "sonnet", "haiku")
}
