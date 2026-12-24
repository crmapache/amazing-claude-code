package io.github.crmapache.amazingclaudecode.claude

import com.intellij.ide.util.PropertiesComponent

/**
 * The chosen model, effort and permission mode.
 *
 * They live in the IDE's settings rather than in the panel's memory: the choice is made once, and
 * repeating it in every new tab - let alone after an editor restart - serves nothing. The storage is
 * shared across projects: a model is chosen to suit oneself, not the repository.
 */
internal object ClaudePreferences {

    data class Snapshot(
        val mode: String,
        val newTabModel: String,
        val newTabEffort: String,
        val composerLayout: String,
        val pasteCollapse: String,
        val sendKey: String,
        val gaugeVivid: Int,
        val hiddenIndicators: Set<String>,
        val improveInstructions: String,
        val language: String,
        val restoreTabs: Boolean,
        val shareEditor: Boolean,
        val spellcheck: Boolean,
        val timeline: Boolean,
    )

    fun snapshot(): Snapshot = Snapshot(
        mode = mode,
        newTabModel = newTabModel,
        newTabEffort = newTabEffort,
        composerLayout = composerLayout,
        pasteCollapse = pasteCollapse,
        sendKey = sendKey,
        gaugeVivid = gaugeVivid,
        hiddenIndicators = hiddenIndicators,
        improveInstructions = improveInstructions,
        language = language,
        restoreTabs = restoreTabs,
        shareEditor = shareEditor,
        spellcheck = spellcheck,
        timeline = timeline,
    )

    var model: String
        get() = read(MODEL_KEY)
        set(value) = write(MODEL_KEY, value)

    var effort: String
        get() = read(EFFORT_KEY)
        set(value) = write(EFFORT_KEY, value)

    var mode: String
        get() = read(MODE_KEY)
        set(value) = write(MODE_KEY, value)

    /**
     * The model a new tab is pinned to. Empty - the default - means "whatever was last chosen", which is
     * what [model] above holds and what the panel has always done.
     *
     * Two settings rather than one, and the empty one is the point. [model] is written by every applied
     * pick in the MODEL chip, so it answers "what did I last work on"; this one is written only from the
     * screen behind "New chats", so it answers "what do I want to start on". Folding them into a single
     * value would mean a pin that any pick in any tab quietly overwrote - which is precisely the thing
     * somebody pinning a model is asking not to happen.
     *
     * Filtered like [customModels], and for the same reason: the name travels as a launch argument, and
     * an argument holding a quote or a line feed is cut short by a shell nobody asked for (see
     * ClaudeLaunch).
     */
    var newTabModel: String
        get() = usableModelNames(listOf(read(NEW_TAB_MODEL_KEY))).firstOrNull().orEmpty()
        set(value) = write(NEW_TAB_MODEL_KEY, usableModelNames(listOf(value)).firstOrNull().orEmpty())

    /**
     * The effort a new tab is pinned to, empty meaning "whatever was last chosen" - the same pair as
     * [newTabModel] and [model] above, for the same reason.
     *
     * Held to the known levels on the way in AND on the way out: this one, too, leaves as a launch
     * argument, and what was stored here was written by an earlier version of the screen.
     */
    var newTabEffort: String
        get() = EffortLevels.normalize(read(NEW_TAB_EFFORT_KEY))
        set(value) = write(NEW_TAB_EFFORT_KEY, EffortLevels.normalize(value))

    /**
     * Where the input field sits: 'left' | 'bottom' | 'right' | 'compact'. Empty means a panel opened
     * for the first time, which behaves as it used to.
     */
    var composerLayout: String
        get() = read(COMPOSER_LAYOUT_KEY)
        set(value) = write(COMPOSER_LAYOUT_KEY, value)

    /**
     * From how many lines a pasted text folds into a chip in the input field: "0" never folds it, a
     * number folds a paste of that many lines and longer. Empty means the panel's own default (see
     * pasteCollapseLines in feed/reference.ts) - the same shape as composerLayout above, and for the same
     * reason: the panel has to behave sensibly before the IDE has said anything at all, the harness
     * included.
     *
     * Machine-wide, beside the rest: whether one wants to see a pasted log whole is a habit of the
     * person rather than a property of the repository.
     */
    var pasteCollapse: String
        get() = read(PASTE_COLLAPSE_KEY)
        set(value) = write(PASTE_COLLAPSE_KEY, value.trim())

    /**
     * Which key sends a message out of the input field: "modEnter" for Cmd/Ctrl+Enter, anything else -
     * an empty value included - for Enter, which is what the panel did before the setting existed (see
     * normalizeSendKey in sendKey.ts).
     *
     * Machine-wide beside the layout and the paste above, and for the same reason: which key sends is a
     * habit of the person's hands, not a property of the repository.
     */
    var sendKey: String
        get() = read(SEND_KEY_KEY)
        set(value) = write(SEND_KEY_KEY, value.trim())

    /**
     * How much colour the context bar and the usage rings keep: a hundred is the green-to-red ladder,
     * nought is one calm tone whatever the reading, and between them the ladder is faded towards that
     * tone (see tokens.css and hooks/useCalmColors.ts). The full ladder unless somebody says otherwise -
     * it is what the panel has always shown, and what most people read the gauges by.
     *
     * Machine-wide beside the send key above: whether a red gauge presses on somebody all day is a
     * property of the person, not of the repository they happen to have open.
     */
    var gaugeVivid: Int
        get() {
            val stored = read(CALM_COLORS_KEY)
            // The switch this setting grew out of, read on purpose: somebody who kept it on asked for one
            // calm tone, and that is nought here. Taken for "nothing was said", it would hand them back
            // the very ladder they had switched off.
            if (stored == CALM_COLORS_WAS_ON) return GAUGE_VIVID_CALM

            return stored.toIntOrNull()?.coerceIn(GAUGE_VIVID_CALM, GAUGE_VIVID_FULL) ?: GAUGE_VIVID_FULL
        }
        set(value) {
            val vivid = value.coerceIn(GAUGE_VIVID_CALM, GAUGE_VIVID_FULL)
            // The full ladder clears the key rather than writing itself into it - see [write]: an absent
            // value and "as the panel has always drawn it" are the same answer.
            write(CALM_COLORS_KEY, if (vivid == GAUGE_VIVID_FULL) "" else vivid.toString())
        }

    /**
     * What the improve button asks for, in the person's own words. Empty means the built-in text (see
     * PromptImprover.BUILT_IN_INSTRUCTIONS), which is also what the screen shows while it is empty - a
     * setting whose default is invisible is a setting nobody edits.
     *
     * Machine-wide like the model and the mode above it: what a good prompt looks like is a habit of the
     * person, not a property of the repository.
     */
    var improveInstructions: String
        get() = read(IMPROVE_INSTRUCTIONS_KEY)
        set(value) = write(IMPROVE_INSTRUCTIONS_KEY, value.trim())

    /**
     * The language the panel speaks. Empty means "whatever the IDE speaks" (see [IdeLanguage]).
     *
     * Empty rather than "en" as the default, and that is the whole point of the setting: somebody
     * working in a Chinese IDE should be spoken to in Chinese without first having to discover that a
     * switch exists. An explicit choice always wins over the IDE's, including an explicit English.
     *
     * Machine-wide beside the model and the mode above: a language is a property of the person, not of
     * the repository, and choosing it once per project would be choosing it forever.
     */
    var language: String
        get() = read(LANGUAGE_KEY)
        set(value) = write(LANGUAGE_KEY, value.trim())

    /**
     * Which of the panel's two themes it wears: [THEME_DARK], [THEME_LIGHT], or empty - the default - for
     * "the IDE's", dark under a dark look and feel and light under a light one (see PanelTheme).
     *
     * Empty rather than dark by default for the reason the language above is empty rather than English:
     * somebody working in a light IDE should get a light panel without first having to discover that a
     * switch exists. An explicit choice wins over the IDE's either way.
     *
     * Machine-wide: how bright a screen somebody wants is a matter of their eyes and their room, not of
     * the repository that happens to be open. Read back through the same filter it is written through -
     * a word this version does not know means "the IDE's", never a third theme.
     */
    var theme: String
        get() = read(THEME_KEY).takeIf { it in THEMES }.orEmpty()
        set(value) = write(THEME_KEY, value.trim().takeIf { it in THEMES }.orEmpty())

    /**
     * The panel's own text size in points, or [TEXT_SIZE_FOLLOW] - the default - for "the console
     * font's", which is what the panel has always followed (see IdeTypography).
     *
     * Asked for by somebody who wanted the panel bigger than their editor: the console font is shared with
     * the terminal and the run window, and turning it up for the panel turned all of them up. Whole points
     * only, and within the bounds the zoom accepts anyway - a size nobody can set by hand is a size that
     * cannot have been meant.
     */
    var textSize: Int
        get() = read(TEXT_SIZE_KEY).toIntOrNull()?.takeIf { it in TEXT_SIZE_MIN..TEXT_SIZE_MAX } ?: TEXT_SIZE_FOLLOW
        set(value) = write(TEXT_SIZE_KEY, if (value in TEXT_SIZE_MIN..TEXT_SIZE_MAX) value.toString() else "")

    /**
     * The font family the panel is set in, or empty - the default - to follow the IDE's console font, as
     * [textSize] follows its size. Machine-wide like it, and only a name: the page quotes it into CSS and
     * draws the list it was picked from (see fontFamilies.ts).
     */
    var fontFamily: String
        get() = fontName(read(FONT_FAMILY_KEY))
        set(value) = write(FONT_FAMILY_KEY, fontName(value))

    /**
     * Whether the tabs open when a project was last closed - and what was being typed in them - come back
     * when it is opened again (see TabMemory).
     *
     * On unless switched off, and stored the other way round for that reason: only "off" is ever written,
     * so an empty setting means "as the panel does by default". Machine-wide: whether somebody likes to
     * start clean is a habit of theirs, not of a repository.
     */
    var restoreTabs: Boolean
        get() = read(RESTORE_TABS_KEY) != RESTORE_TABS_OFF
        set(value) = write(RESTORE_TABS_KEY, if (value) "" else RESTORE_TABS_OFF)

    /**
     * Whether a message sent from the panel carries what the editor shows - the open file, and the lines
     * selected in it (see EditorContext).
     *
     * On unless switched off, stored the other way round like [restoreTabs]: it is what Claude Code in a
     * terminal does, and what the feedback that asked for it expected without being told. Machine-wide: it
     * is a way of working, not a property of a repository.
     */
    var shareEditor: Boolean
        get() = read(SHARE_EDITOR_KEY) != SHARE_EDITOR_OFF
        set(value) = write(SHARE_EDITOR_KEY, if (value) "" else SHARE_EDITOR_OFF)

    /**
     * Whether the panel's text fields underline misspelled words (see spellcheck in App.tsx).
     *
     * On unless switched off, stored the other way round like [shareEditor]: it is what the embedded browser
     * does by itself. Asked for by somebody who writes to Claude in several languages, where every word in
     * the other ones came up underlined. Machine-wide: it is about the person typing, not a repository.
     */
    var spellcheck: Boolean
        get() = read(SPELLCHECK_KEY) != SPELLCHECK_OFF
        set(value) = write(SPELLCHECK_KEY, if (value) "" else SPELLCHECK_OFF)

    /**
     * Whether the feed has its timeline - a dot per message of the person, down the left (see
     * ConversationTimeline.tsx).
     *
     * Off until switched on, unlike the switches above, so "on" is the word that is written: the strip takes its
     * room from every card, and the panel is often a narrow one. Machine-wide: it is about how one finds a way
     * back through a long conversation, not about any one repository.
     */
    var timeline: Boolean
        get() = read(TIMELINE_KEY) == TIMELINE_ON
        set(value) = write(TIMELINE_KEY, if (value) TIMELINE_ON else "")

    /**
     * The models somebody named by hand, because Claude Code does not name them (see CustomModels.tsx).
     *
     * Machine-wide beside the model and the mode above: which models exist is decided by how this
     * machine's Claude Code is set up - a proxy router, a gateway, a base URL of one's own - and not by
     * the repository that happens to be open.
     *
     * Filtered on the way in AND on the way out, and that is not belt and braces: what is stored was
     * written by an earlier version of this list, and one unusable name in it would go out as a launch
     * argument (see [usableModelNames]).
     */
    var customModels: List<String>
        get() = usableModelNames(read(CUSTOM_MODELS_KEY).split(','))
        set(value) = write(CUSTOM_MODELS_KEY, usableModelNames(value).joinToString(","))

    /**
     * The names of that list that can actually be launched with, in the order they were given.
     *
     * Not an opinion about what a provider will accept - nobody on this side knows that, and the whole
     * point of the list is that Claude Code does not know either. It is the one thing that IS knowable:
     * the name travels as an argument to the CLI, and an argument holding a line feed or a quotation
     * mark is cut short by a shell nobody asked for - silently, taking the rest of the command line with
     * it (see ClaudeLaunch). Whitespace would split one argument into two. A comma is out for a smaller
     * reason: it is what separates the entries in this setting.
     *
     * The panel refuses the same names at the button (see isModelName in catalog.ts), so that nothing is
     * offered here that would be dropped there. This half is the one that decides.
     */
    fun usableModelNames(names: List<String>): List<String> = names
        .map { it.trim() }
        .filter { name ->
            name.isNotEmpty() &&
                name.length <= MAX_MODEL_NAME &&
                name.none { it.isWhitespace() || it.isISOControl() || it in UNUSABLE_IN_MODEL }
        }
        .distinct()
        .take(MAX_CUSTOM_MODELS)

    /**
     * The path to the executable, given by hand. Empty means we look for it ourselves (see
     * [ClaudeExecutable]). Needed where the automatic search misses: an unusual install location, an
     * IDE shell whose PATH is not the terminal's.
     */
    var executablePath: String
        get() = read(EXECUTABLE_KEY)
        set(value) = write(EXECUTABLE_KEY, value)

    /**
     * Sounds switched off by hand. What is stored is what is off rather than what is on: by default
     * everything sounds, and an empty setting means "as intended" rather than "the person cleared every
     * checkbox". Otherwise a sound added in the next version would arrive switched off for everyone who
     * had ever opened this list.
     */
    var mutedSounds: Set<String>
        get() = read(MUTED_SOUNDS_KEY).split(',').map { it.trim() }.filter { it.isNotEmpty() }.toSet()
        set(value) = write(MUTED_SOUNDS_KEY, value.joinToString(","))

    /**
     * The indicators around the input field switched off by hand - the context bar and its figure, the
     * usage rings, the token counter, the bubble and the heart. The same shape as [mutedSounds] and for the
     * same reason: what is stored is what is OFF, so an indicator added in a later version arrives switched
     * on for everyone rather than hidden for whoever once opened the list.
     *
     * Which ids exist the panel decides (see indicators.ts) - it drops a name it does not know. This side
     * only keeps the value a plain list of words: it is written by a message, and a message can say
     * anything.
     */
    var hiddenIndicators: Set<String>
        get() = indicatorIds(read(HIDDEN_INDICATORS_KEY).split(','))
        set(value) = write(HIDDEN_INDICATORS_KEY, indicatorIds(value).joinToString(","))

    private fun indicatorIds(ids: Iterable<String>): Set<String> =
        ids.map { it.trim() }.filter { INDICATOR_ID.matches(it) }.take(MAX_INDICATORS).toSortedSet()

    private val INDICATOR_ID = Regex("[A-Za-z]{1,32}")
    private const val MAX_INDICATORS = 32

    /**
     * Each sound's volume in per cent. Only those differing from full are written down: a sound not
     * named here plays as it is.
     *
     * Kept apart from [mutedSounds] on purpose - clearing a checkbox must not wipe a configured volume:
     * turning the sound back on, a person expects their previous per cent rather than a hundred.
     */
    var soundVolumes: Map<String, Int>
        get() = read(SOUND_VOLUMES_KEY)
            .split(',')
            .mapNotNull { entry ->
                val (id, value) = entry.split('=', limit = 2).takeIf { it.size == 2 } ?: return@mapNotNull null
                val volume = value.trim().toIntOrNull()?.coerceIn(0, 100) ?: return@mapNotNull null
                id.trim().takeIf { it.isNotEmpty() }?.let { it to volume }
            }
            .toMap()
        set(value) = write(SOUND_VOLUMES_KEY, value.entries.joinToString(",") { "${it.key}=${it.value}" })

    /**
     * Whether this IDE may be reached from outside at all.
     *
     * Off unless it has been turned on, and it stays that way: a channel that can send a message to the
     * agent is a channel that can run commands on this machine, and nobody should acquire one by
     * installing a plugin. It is a scalar, so it lives here beside the model and the mode rather than
     * in a component of its own; what is not a scalar - the paired devices - is in RemoteState.
     */
    var remoteEnabled: Boolean
        get() = read(REMOTE_ENABLED_KEY) == "true"
        set(value) = write(REMOTE_ENABLED_KEY, if (value) "true" else "")

    /**
     * Which relay to use. Empty means the public one. Being able to change it is the other half of
     * publishing the relay's source: reading the code of a server you are obliged to use is only half
     * an answer.
     */
    var remoteRelayUrl: String
        get() = read(REMOTE_RELAY_KEY)
        set(value) = write(REMOTE_RELAY_KEY, value.trim())

    /**
     * Whether the microphone button and its hotkeys exist at all.
     *
     * Off until it is turned on, like remote access above and for a smaller version of the same reason:
     * it needs a key of somebody's own, it listens to a microphone, and neither should arrive with an
     * installed plugin. Off also means no listener on the IDE's event queue - see VoiceHotkeys.
     */
    var voiceEnabled: Boolean
        get() = read(VOICE_ENABLED_KEY) == "true"
        set(value) = write(VOICE_ENABLED_KEY, if (value) "true" else "")

    /** Which language dictation listens in - a nova-3 code, or `multi`. See VoiceLanguages. */
    var voiceLanguage: String
        get() = read(VOICE_LANGUAGE_KEY)
        set(value) = write(VOICE_LANGUAGE_KEY, value.trim())

    /**
     * Whether Deepgram is asked to keep dictations out of its model training (`mip_opt_out`).
     *
     * Off until it is turned on, which is Deepgram's own default: the plugin does not decide on somebody's
     * behalf how their account takes part in that program. A machine setting like the rest of voice input,
     * and the phone dictates by it too - see VoiceGrant.
     */
    var voiceTrainingOptOut: Boolean
        get() = read(VOICE_TRAINING_OPT_OUT_KEY) == "true"
        set(value) = write(VOICE_TRAINING_OPT_OUT_KEY, if (value) "true" else "")

    /**
     * The input device by its mixer name. Empty means whatever the system calls the default, which is
     * what almost everybody wants and what follows a headset being plugged in.
     */
    var voiceDevice: String
        get() = read(VOICE_DEVICE_KEY)
        set(value) = write(VOICE_DEVICE_KEY, value.trim())

    /**
     * The four bindings, written the way HotkeyBinding writes them.
     *
     * Four rather than two because the keyboard and the mouse are independent triggers of the same two
     * modes: somebody with a side button on their mouse wants it for push-to-talk without giving up the
     * chord, and a release from one device must not stop what the other started.
     */
    var voicePushHotkey: String
        get() = read(VOICE_PUSH_KEY)
        set(value) = write(VOICE_PUSH_KEY, value.trim())

    var voiceHoldHotkey: String
        get() = read(VOICE_HOLD_KEY)
        set(value) = write(VOICE_HOLD_KEY, value.trim())

    var voicePushMouse: String
        get() = read(VOICE_PUSH_MOUSE_KEY)
        set(value) = write(VOICE_PUSH_MOUSE_KEY, value.trim())

    var voiceHoldMouse: String
        get() = read(VOICE_HOLD_MOUSE_KEY)
        set(value) = write(VOICE_HOLD_MOUSE_KEY, value.trim())

    /** What a model name may not hold, and how much of it there may be - see [usableModelNames]. */
    /** The ends of the gauges' colour: the whole ladder, and one calm tone whatever the reading. */
    const val GAUGE_VIVID_FULL = 100
    const val GAUGE_VIVID_CALM = 0

    /** What the switch this setting grew out of wrote while it was on. */
    private const val CALM_COLORS_WAS_ON = "true"

    /** The two themes a choice can name - see [theme]. Nothing chosen is the IDE's. */
    const val THEME_DARK = "dark"
    const val THEME_LIGHT = "light"
    private val THEMES = setOf(THEME_DARK, THEME_LIGHT)

    /**
     * The text size's bounds, and the answer meaning "the console's" - see [textSize]. The bounds are the
     * zoom's own (IdeTypography keeps the page between 0.6 and 2.5 of its 13-point design), rounded
     * inwards to whole points.
     */
    const val TEXT_SIZE_FOLLOW = 0
    const val TEXT_SIZE_MIN = 8
    const val TEXT_SIZE_MAX = 32
    const val FONT_FAMILY_MAX = 100

    /** One line, no control characters, no longer than any family's name gets. */
    internal fun fontName(value: String): String = value.filterNot(Char::isISOControl).trim().take(FONT_FAMILY_MAX)

    private const val UNUSABLE_IN_MODEL = "\"'`\\,"
    private const val MAX_MODEL_NAME = 120
    private const val MAX_CUSTOM_MODELS = 30

    init {
        forgetRetired()
    }

    /**
     * Wipe what a retired feature left in the IDE's settings - for now, the address the old feedback form
     * remembered between visits. The form is gone, and with it the only reason to keep a person's address
     * here, so it goes on the first read of any preference rather than staying behind for good. Cheap to
     * repeat: an absent key stays absent.
     */
    internal fun forgetRetired() {
        runCatching { PropertiesComponent.getInstance().unsetValue(RETIRED_FEEDBACK_EMAIL_KEY) }
    }

    private fun read(key: String): String = PropertiesComponent.getInstance().getValue(key).orEmpty()

    private fun write(key: String, value: String) {
        // An empty value means "as Claude Code has it by default": then the flag is not passed at
        // launch at all.
        PropertiesComponent.getInstance().setValue(key, value.ifEmpty { null })
    }

    private const val MODEL_KEY = "acc.model"
    private const val EFFORT_KEY = "acc.effort"
    private const val MODE_KEY = "acc.mode"
    private const val NEW_TAB_MODEL_KEY = "acc.newTab.model"
    private const val NEW_TAB_EFFORT_KEY = "acc.newTab.effort"
    private const val COMPOSER_LAYOUT_KEY = "acc.composerLayout"
    private const val PASTE_COLLAPSE_KEY = "acc.pasteCollapse"
    private const val SEND_KEY_KEY = "acc.sendKey"
    private const val CALM_COLORS_KEY = "acc.calmColors"
    private const val HIDDEN_INDICATORS_KEY = "acc.indicators.hidden"
    private const val IMPROVE_INSTRUCTIONS_KEY = "acc.improve.instructions"
    private const val LANGUAGE_KEY = "acc.language"
    private const val THEME_KEY = "acc.theme"
    private const val TEXT_SIZE_KEY = "acc.textSize"
    private const val FONT_FAMILY_KEY = "acc.fontFamily"
    private const val RESTORE_TABS_KEY = "acc.restoreTabs"
    private const val RESTORE_TABS_OFF = "off"
    private const val SHARE_EDITOR_KEY = "acc.shareEditor"
    private const val SHARE_EDITOR_OFF = "off"
    private const val SPELLCHECK_KEY = "acc.spellcheck"
    private const val SPELLCHECK_OFF = "off"
    private const val TIMELINE_KEY = "acc.timeline"
    private const val TIMELINE_ON = "on"
    private const val CUSTOM_MODELS_KEY = "acc.models.custom"
    private const val EXECUTABLE_KEY = "acc.executable"
    private const val MUTED_SOUNDS_KEY = "acc.sounds.muted"
    private const val SOUND_VOLUMES_KEY = "acc.sounds.volumes"
    private const val REMOTE_ENABLED_KEY = "acc.remote.enabled"
    private const val REMOTE_RELAY_KEY = "acc.remote.relayUrl"
    private const val VOICE_ENABLED_KEY = "acc.voice.enabled"
    private const val VOICE_LANGUAGE_KEY = "acc.voice.language"
    private const val VOICE_DEVICE_KEY = "acc.voice.device"
    private const val VOICE_TRAINING_OPT_OUT_KEY = "acc.voice.trainingOptOut"
    private const val VOICE_PUSH_KEY = "acc.voice.push"
    private const val VOICE_HOLD_KEY = "acc.voice.hold"
    private const val VOICE_PUSH_MOUSE_KEY = "acc.voice.pushMouse"
    private const val VOICE_HOLD_MOUSE_KEY = "acc.voice.holdMouse"

    /** Kept only so that it can be wiped - see [forgetRetired]. */
    private const val RETIRED_FEEDBACK_EMAIL_KEY = "acc.feedback.email"
}
