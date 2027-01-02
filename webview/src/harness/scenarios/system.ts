import {
  agent,
  apiRetry,
  bash,
  checkpoint,
  inHours,
  openSearch,
  rateLimit,
  replayed,
  scenario,
  shell,
  SESSION,
  sideAnswer,
  sideRetry,
  textReply,
  toolResult,
  toolUse,
  turnResult,
  user,
  wait,
} from '../events'
import type { Scenario, ScenarioStep } from '../types'

/** An answer of several screens in a narrow panel - long enough to be scrolled away from its message. */
const LONG_ANSWER = Array.from(
  { length: 8 },
  (_, index) =>
    `Part ${index + 1}. The totals move under the table, the discount keeps its own line, and the tax is counted from what is left - rounded once, at the very end, so that the lines still add up to the figure below them.`,
).join('\n\n')

/** What the messages of a long conversation say in turn: a word, a sentence, a paragraph, files alone, a few lines. */
const LONG_MESSAGES = [
  'Carry on',
  'Why is the discount counted before the tax?',
  'The totals jump when a line is removed. Find out where the height comes from, and do not touch the summary while you are at it - somebody else is in there today',
  '@src/checkout/totals.ts @src/checkout/summary.tsx',
  'First the table.\n\nThen the footer, and only then the empty state.',
]

/** [count] exchanges as they lie on disk, with a long answer every seventh time. */
const longConversation = (count: number): ScenarioStep[] =>
  Array.from({ length: count }, (_, index) => [
    agent({
      type: 'user',
      uuid: `long-${index + 1}`,
      message: { content: [{ type: 'text', text: LONG_MESSAGES[index % LONG_MESSAGES.length]! }] },
      timestamp: new Date(Date.UTC(2026, 7, 17, 9, index)).toISOString(),
    }),
    agent({
      type: 'assistant',
      uuid: `long-${index + 1}-answer`,
      message: {
        content: [{ type: 'text', text: index % 7 === 3 ? LONG_ANSWER : `Done - that was number ${index + 1} of them.` }],
      },
    }),
  ]).flat()

/**
 * What stands above it, as the IDE names it - the very messages the harness gives when the earlier pages are asked
 * for, by their uuids there (see answerHistoryPage in player.ts).
 */
const LONG_UNLOADED: [uuid: string, text: string, number: number][] = [
  ['h4-1', 'Where did this whole thing start?', 1],
  ['h4-3', 'Right, I remember now.', 2],
  ['h4-5', 'And the totals?', 3],
  ['h1-1', 'And what did we settle on back then? (page 1)', 4],
  ['h1-3', 'What about the discount line?', 5],
  ['h1-5', 'Good.', 6],
]

/**
 * A refusal as a gateway actually writes one, taken from a report: its own sentence, its own shape, and
 * the API's own body quoted inside it. The CLI puts `API Error: <code>` in front and passes the rest
 * through untouched (measured against a refusing endpoint on 2.1.273) - see the `gateway-sampling`
 * scenario below.
 */
const SPOILED_REQUEST =
  'API Error: 400 {"error":"Error communicating with Anthropic model \'claude-fable-5\': ' +
  'Error from client: AnthropicLLMClient\\nStatus code: 400\\nError body: ' +
  '{\\"type\\":\\"error\\",\\"error\\":{\\"type\\":\\"invalid_request_error\\",' +
  '\\"message\\":\\"temperature is deprecated for this model.\\"},\\"request_id\\":\\"req_011CXyz\\"}"}'

/** The same agent steps, but happening in another tab than the one on screen. */
const inTab = (sessionId: string, steps: ScenarioStep[]): ScenarioStep[] =>
  steps.map((step) => (step.kind === 'agent' ? shell({ type: 'agent', sessionId, event: step.event }) : step))

/** The three background conversations of the `tab-calls` scenario. */
const REFUNDS = 's-refunds'
const MIGRATION = 's-migration'
const E2E = 's-e2e'

export const scenariosSystem: Scenario[] = [
  /*
   * The search behind the magnifier (see Search.tsx, SearchCapsule.tsx and feed/search.ts). The two turns
   * give "this chat" something to find - the harness remembers what the scenario typed (see answerSearch
   * in player.ts) - and the third checkpoint opens the window. From there it is hands-on: "balance" finds
   * the first message and jumps to it, "refund" under "all chats" opens a past conversation, and the third
   * tab answers a description after a moment, failing every third time so the error strip can be seen.
   */
  scenario('search-chats', 'Searching the conversations', 'system', [
    checkpoint('A question about the balance', [
      user('Why does the Deepgram balance not show with a Member key?'),
      wait(500),
      ...textReply(
        'Balance needs an Owner or Admin key: a Member key transcribes fine but sees no money. That is the noAccess state, not an error.',
      ),
      turnResult(1800),
    ]),
    checkpoint('And one about the search button', [
      user('The search button in the compact layout crowds the Send button'),
      wait(500),
      ...textReply('The meters in that row do not shrink. Letting them give way first keeps Send on its edge.'),
      turnResult(1500),
    ]),
    checkpoint('The search window opens', [wait(300), openSearch()]),
  ]),

  /*
   * A skill written while the conversation is running - the thing this whole fast round exists for
   * (see ClaudeCommandHints and ProjectCatalog's hint round). The IDE looks at the disk every couple of
   * seconds and pushes the map unasked, so what matters here is what the panel does with a map arriving
   * mid-conversation: the new name has to be in the "/" hint without the conversation being restarted,
   * and a row already chosen with the arrow keys has to stay on the same command rather than slide onto
   * whatever moved into its place.
   *
   * Hands-on between the two last checkpoints: type "/" in the field and arrow down onto a row.
   */
  scenario('skill-appears', 'A skill written mid-conversation', 'system', [
    checkpoint('A turn, and the agent names what it knows', [
      shell({ type: 'commands', commands: ['clear', 'compact', 'context', 'cost', 'usage'] }),
      shell({
        type: 'commandHints',
        hints: {
          clear: { description: 'Start this conversation over', argumentHint: '' },
          compact: { description: 'Fold the conversation up and carry on with a summary', argumentHint: '' },
          'review-log': { description: 'Write the findings into the review journal', argumentHint: '' },
        },
      }),
      user('I am writing a skill for the release notes - give me a minute'),
      wait(400),
      ...textReply('Take your time. Say the word when it is on disk and I will run it.'),
      turnResult(900),
    ]),
    checkpoint('The skill lands on disk, and the map arrives by itself', [
      wait(200),
      shell({
        type: 'commandHints',
        hints: {
          clear: { description: 'Start this conversation over', argumentHint: '' },
          compact: { description: 'Fold the conversation up and carry on with a summary', argumentHint: '' },
          'release-notes': { description: 'Draft the release notes off the merged pull requests', argumentHint: '[tag]' },
          'review-log': { description: 'Write the findings into the review journal', argumentHint: '' },
        },
      }),
    ]),
  ]),

  /*
   * The screen after the last tab is closed (see Welcome.tsx). The shell's list simply comes back empty,
   * the way it does when the tab's cross is pressed in the IDE. The scene plays from the start every time
   * the screen opens, so to watch it again: "Let's start", then this checkpoint once more.
   */
  scenario('welcome', 'Every tab is closed', 'system', [
    checkpoint('The last tab is closed', [shell({ type: 'sessions', sessions: [] })]),
  ]),

  /*
   * Tabs calling from the background (see TabGlow in Header.tsx). Three conversations work behind the one
   * on screen, and each calls in its own way: one finishes, one waits for a permission, one breaks off.
   * The sound would come from the IDE; here what is left of it is the light on the tab it came from.
   *
   * The last checkpoint is the open tab calling somebody who was away: the IDE played its sound because the
   * window was not in front, and said so (`calledAway`). It stays lit while the pointer only crosses the
   * panel and goes out on the first click, key or scroll in it - not in the strip.
   *
   * Hands-on after the last checkpoint: open a glowing tab - its light fades - and come back.
   */
  scenario('tab-calls', 'Tabs calling from the background', 'system', [
    checkpoint('Three conversations at work behind this one', [
      shell({
        type: 'sessions',
        sessions: [
          { id: SESSION, title: 'Checkout sheet polish', titleSource: 'llm', kind: 'main', groupId: SESSION, depth: 0, status: 'idle', awaitsYou: false },
          { id: REFUNDS, title: 'Refund webhooks retry storm', titleSource: 'llm', kind: 'main', groupId: REFUNDS, depth: 0, status: 'running', awaitsYou: false },
          { id: MIGRATION, title: 'Orders table migration', titleSource: 'llm', kind: 'main', groupId: MIGRATION, depth: 0, status: 'running', awaitsYou: false },
          { id: E2E, title: 'E2E: guest checkout', titleSource: 'llm', kind: 'main', groupId: E2E, depth: 0, status: 'running', awaitsYou: false },
        ],
      }),
      ...[REFUNDS, MIGRATION, E2E].flatMap((id) => [
        shell({ type: 'status', sessionId: id, state: 'running' }),
        ...inTab(id, [agent({ type: 'assistant', message: { content: [{ type: 'text', text: 'On it.' }] } })]),
      ]),
      user('Keep an eye on the other three for me while I look at the sheet'),
      wait(400),
      ...textReply('Sure - the tab that calls will light up in the strip.'),
      turnResult(900),
    ]),
    checkpoint('The refunds one finishes', [
      wait(1500),
      ...inTab(REFUNDS, [...textReply('The retries back off now; the storm is gone.'), turnResult(4200)]),
      shell({ type: 'status', sessionId: REFUNDS, state: 'idle' }),
    ]),
    checkpoint('The migration waits for a permission', [
      wait(2200),
      ...inTab(MIGRATION, [toolUse('Bash', { command: 'pnpm db:migrate --env staging' }, 'tc-migrate')]),
      shell({
        type: 'permission',
        id: 'tc-perm',
        sessionId: MIGRATION,
        toolName: 'Bash',
        target: 'pnpm db:migrate --env staging',
        command: 'pnpm db:migrate --env staging',
        mode: 'default',
      }),
    ]),
    checkpoint('The e2e run breaks off', [wait(1700), shell({ type: 'processExited', sessionId: E2E, exitCode: 1 })]),
    checkpoint('This one finishes while you are away', [
      user('Tidy the spacing under the total while I grab a coffee'),
      wait(1200),
      ...textReply('Done - the total sits on the same baseline as the button now.'),
      turnResult(3100),
      shell({ type: 'calledAway', sessionId: SESSION, sound: 'turnFinished' }),
    ]),
  ]),

  /*
   * Long tab names that begin alike (see TabTitle in Header.tsx). Three conversations start with "Refactor
   * auth module", a fork carries its parent's name, one is Chinese, one is short. On a wide window every
   * name is whole; narrow the window and the names are cut in the middle, the last word staying, and a hover
   * over a cut one shows it whole.
   */
  scenario('tab-titles', 'Long tab names that begin alike', 'system', [
    checkpoint('Five conversations, three of them begin alike', [
      shell({
        type: 'sessions',
        sessions: [
          { id: SESSION, title: 'Refactor auth module token refresh', titleSource: 'llm', kind: 'main', groupId: SESSION, depth: 0, status: 'idle', awaitsYou: false },
          { id: 's-auth-fork', title: 'Refactor auth module token refresh', titleSource: 'llm', kind: 'branch', parentId: SESSION, groupId: SESSION, depth: 1, status: 'idle', awaitsYou: false },
          { id: 's-auth-tests', title: 'Refactor auth module tests', titleSource: 'llm', kind: 'main', groupId: 's-auth-tests', depth: 0, status: 'running', awaitsYou: false },
          { id: 's-auth-docs', title: 'Refactor auth module documentation', titleSource: 'user', kind: 'main', groupId: 's-auth-docs', depth: 0, status: 'idle', awaitsYou: false },
          { id: 's-login-zh', title: '修复登录页面的样式问题和跳转问题', titleSource: 'llm', kind: 'main', groupId: 's-login-zh', depth: 0, status: 'idle', awaitsYou: false },
          { id: 's-parser', title: 'Fix the parser', titleSource: 'llm', kind: 'main', groupId: 's-parser', depth: 0, status: 'idle', awaitsYou: false },
        ],
      }),
      user('Which of these was the token refresh one?'),
      wait(400),
      ...textReply('This one - the tab on the left, with its fork beside it.'),
      turnResult(900),
    ]),
  ]),

  scenario('session-crash', 'A broken session', 'system', [
    checkpoint('The user asks to run the tests', [user('Run the full set of tests'), wait(500)]),
    checkpoint('Bash: pnpm test', [toolUse('Bash', { command: 'pnpm test' }, 's13-1'), wait(900)]),
    checkpoint('-> the result', [toolResult('s13-1', 'Starting the suite...'), wait(700)]),
    checkpoint('Bash: vitest --coverage - it hangs', [
      toolUse('Bash', { command: 'pnpm vitest run --coverage' }, 's13-2'),
      wait(1500),
    ]),
    checkpoint('The session breaks off', [shell({ type: 'processExited', sessionId: SESSION, exitCode: 1 })]),
  ]),

  scenario('context-compaction', 'Compacting the context', 'system', [
    checkpoint('The user carries on with the refactoring', [user('Let us carry on with the big refactoring'), wait(500)]),
    // A real CLI first sends a separate "compacting" status - long before the outcome with the numbers.
    // Without this step there is no trace in the feed of the compaction happening at all: the CONTEXT card
    // appears right here, in a pending state. The pause is long on purpose: a compaction in real life takes
    // tens of seconds, and the percentage on the card is counted off a stopwatch. Over a second and a half
    // it would not move at all, and there would be nothing to look at on this step.
    checkpoint('The context is being compacted', [
      agent({ type: 'system', subtype: 'status', status: 'compacting' }),
      wait(6000),
    ]),
    checkpoint('The context has been compacted', [
      agent({
        type: 'system',
        subtype: 'compact_boundary',
        compact_metadata: { trigger: 'automatic', pre_tokens: 168000, post_tokens: 41000, duration_ms: 3200 },
      }),
      agent({ type: 'system', subtype: 'status', compact_result: 'completed' }),
      wait(800),
    ]),
    checkpoint('The finished answer', [
      ...textReply('The context has been compacted, but I remember the gist of the refactoring - let us carry on.'),
      turnResult(2200),
    ]),
  ]),

  scenario('error-turn', 'An error in a turn', 'system', [
    checkpoint('The user asks to deploy production', [user('Deploy production'), wait(500)]),
    checkpoint('Bash: deploy:prod', [toolUse('Bash', { command: 'pnpm run deploy:prod' }, 's15-1'), wait(1200)]),
    checkpoint('-> a deploy error', [toolResult('s15-1', 'Error: DEPLOY_TOKEN is not set', true), wait(400)]),
    checkpoint('The turn ended in an error', [
      agent({
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        result: 'The deploy failed: DEPLOY_TOKEN is not set.',
        duration_ms: 2600,
      }),
    ]),
  ]),

  /**
   * A failed CLI request speaks twice: first as the agent's line in the stream, then as the same string in
   * its own stderr. The point of the scenario is the second checkpoint: one red card is left in the feed
   * instead of a pair of identical paragraphs in a row, and the address in it is live - that is what one
   * follows to see what is wrong with the outside service.
   */
  scenario('error-echo', 'An error arrives twice', 'system', [
    checkpoint('The agent answers with the error text', [
      ...textReply('API Error: 500 Internal server error. This is a server-side issue, usually temporary — try again in a moment. If it persists, check https://status.claude.com.'),
      wait(600),
    ]),
    checkpoint('The same string arrives from the process', [
      shell({
        type: 'error',
        sessionId: SESSION,
        message:
          'API Error: 500 Internal server error. This is a server-side issue, usually temporary — try again in a moment. If it persists, check https://status.claude.com.',
      }),
      turnResult(4300),
    ]),
  ]),

  /**
   * Anthropic's servers are overloaded and the CLI waits the refusal out in order to repeat the request. The
   * point of the scenario is the first two checkpoints: before them the panel stayed silent in such a place,
   * showing a "Claude is thinking" with a running counter although the request never reached the model at
   * all and the conversation simply stood still.
   *
   * The pauses are genuine: the attempts run with a growing wait, as in real life, and the countdown to the
   * next one is visible live.
   */
  scenario('api-retry', 'An overloaded API', 'system', [
    checkpoint('The user asks to commit', [user('Commit and push'), wait(600)]),
    checkpoint('The server is overloaded, the retries run', [
      apiRetry(1, 600),
      wait(600),
      apiRetry(2, 1200),
      wait(1200),
      apiRetry(3, 2500),
      wait(2500),
      apiRetry(4, 5000),
      wait(5000),
    ]),
    checkpoint('The request got through, the agent answers', [
      ...textReply('The server has let up - committing and pushing.'),
      toolUse('Bash', { command: 'git commit -am "fix: close out stalled turns" && git push' }, 's16-1'),
      wait(900),
      toolResult('s16-1', 'main -> main'),
      turnResult(11800),
    ]),
  ]),

  /**
   * The same refusal, but the attempts have run out. The CLI closes such a turn not with the model's answer
   * but with a stub of its own holding the error's text - by it the retry card understands that the affair
   * ended in a surrender rather than a success.
   */
  scenario('api-retry-exhausted', 'An overloaded API: the attempts ran out', 'system', [
    checkpoint('The user asks to work through the log', [user('Work out why the build is failing'), wait(500)]),
    checkpoint('The retries do not help', [
      apiRetry(1, 600),
      wait(600),
      apiRetry(2, 1500),
      wait(1500),
      apiRetry(3, 4000),
      wait(4000),
    ]),
    checkpoint('The CLI gives up', [
      agent({
        type: 'assistant',
        message: {
          model: '<synthetic>',
          content: [
            {
              type: 'text',
              text: 'API Error: 529 Overloaded. This is a server-side issue, usually temporary — try again in a moment.',
            },
          ],
        },
      }),
      agent({
        type: 'result',
        subtype: 'success',
        is_error: true,
        result: 'API Error: 529 Overloaded. This is a server-side issue, usually temporary — try again in a moment.',
        duration_ms: 9200,
      }),
    ]),
  ]),

  /**
   * The subscription limit, in all three of its guises - the reason this scenario exists is that they
   * look alike in the stream and mean opposite things (see rate_limit_event in feed/build.ts).
   *
   * The reset time is deliberately a minute away: that is the whole story of the real case this came
   * from - the limit ran out at the very end of its window, and by the time anyone read the red slab the
   * work was long since going again.
   */
  scenario('usage-limit', 'The subscription limit runs out', 'system', [
    checkpoint('The user asks for a redesign', [user('Give the mobile home screen a redesign'), wait(500)]),
    checkpoint('The limit is used up: the work waits for the window', [
      toolUse('Bash', { command: 'unzip -o ~/Downloads/redesign.zip -d /tmp/redesign' }, 's-lim-1'),
      wait(400),
      toolResult('s-lim-1', 'inflating: Mobile Home.dc.html'),
      rateLimit({ status: 'rejected', resetsInSeconds: 90 }),
      wait(600),
    ]),
    // The same event again, and nothing appears: while the state holds the CLI repeats it on every turn.
    checkpoint('The event repeats - the feed says nothing new', [
      rateLimit({ status: 'rejected', resetsInSeconds: 90 }),
      wait(400),
    ]),
    checkpoint('Extra usage: the work goes on for money', [
      rateLimit({ status: 'rejected', resetsInSeconds: 90, isUsingOverage: true }),
      shell({
        type: 'usage',
        account: '',
        session: { percent: 100, resets: inHours(1 / 40) },
        extra: { active: true, enabled: true, percent: 23, window: 'five_hour' },
      }),
      wait(600),
      ...textReply('The limit is behind us - carrying on with the redesign.'),
      turnResult(4200),
    ]),
    // The weekly window, whose whole point is that it is a different ring: an exhausted week must not be
    // reported on the five-hour one, which at that moment is perfectly fine.
    checkpoint('The weekly window runs out instead: the other ring burns', [
      rateLimit({
        status: 'rejected',
        rateLimitType: 'seven_day',
        resetsInSeconds: 3 * 24 * 60 * 60,
        isUsingOverage: true,
      }),
      shell({
        type: 'usage',
        account: '',
        session: { percent: 18, resets: inHours(3) },
        week: { percent: 100, resets: inHours(72) },
        extra: { active: true, enabled: true, percent: 41, window: 'seven_day' },
      }),
      wait(600),
    ]),
    // The model's own week (Fable) is a third ring, and its window is the CLI's
    // `seven_day_overage_included`: when it runs out, that ring burns and the shared week stays a figure.
    checkpoint('The Fable week runs out instead: its own ring burns', [
      rateLimit({
        status: 'rejected',
        rateLimitType: 'seven_day_overage_included',
        resetsInSeconds: 2 * 24 * 60 * 60,
        isUsingOverage: true,
      }),
      shell({
        type: 'usage',
        account: '',
        session: { percent: 18, resets: inHours(3) },
        week: { percent: 64, resets: inHours(72) },
        models: [{ label: 'Fable', percent: 100, resets: inHours(48) }],
        extra: { active: true, enabled: true, percent: 41, window: 'seven_day_overage_included' },
      }),
      wait(600),
    ]),
    checkpoint('The window resets: the ring goes back to a percentage', [
      rateLimit({ status: 'allowed', resetsInSeconds: 18_000 }),
      shell({
        type: 'usage',
        account: '',
        session: { percent: 4, resets: inHours(5) },
        week: { percent: 31, resets: inHours(4.5 * 24) },
        models: [{ label: 'Fable', percent: 2, resets: inHours(7 * 24) }],
        extra: { active: false, enabled: true, percent: 23 },
      }),
      wait(400),
    ]),
  ]),

  /**
   * The person signs in as another account. The whole point is the second checkpoint: what the previous
   * account spent stops being shown at once rather than lingering on the ring - a weekly window the new
   * account has not opened yet is not named in its answers at all, and the panel used to keep somebody
   * else's percentage there for as long as the old reset time was ahead (see ProjectUsage.forget).
   */
  scenario('account-switch', 'The account is switched', 'system', [
    checkpoint('The first account, with its windows well under way', [
      shell({ type: 'auth', installed: true, loggedIn: true, email: 'first@example.com', plan: 'Max' }),
      shell({
        type: 'usage',
        account: '',
        session: { percent: 41, resets: inHours(2) },
        week: { percent: 18, resets: inHours(4 * 24) },
      }),
      wait(600),
    ]),
    checkpoint('Another account: the rings empty at once', [
      shell({ type: 'auth', installed: true, loggedIn: true, email: 'second@example.com', plan: 'Pro' }),
      shell({ type: 'usage', account: '', reset: true }),
      wait(700),
    ]),
    // Only the five-hour window comes back: the new account's week has not started, and an empty ring is
    // the honest answer for it.
    checkpoint('The new account answers - and only about what it has spent', [
      shell({ type: 'usage', account: '', session: { percent: 10, resets: inHours(4.5) } }),
      wait(600),
    ]),
  ]),

  /**
   * Choosing an account in the middle of the work. The IDE interrupts the running turn to move the tab, and
   * then carries the turn on by itself (see ClaudeSessionHub.carryOn): the stop was nobody's, so nobody would
   * come back to write "carry on" - before this, every tab that was working stood still until somebody went
   * through them one by one. The message is the panel's, and the card says PANEL over it, with the reason in
   * the hint; in the IDE the words come in the panel's language (see CarryOnWords.kt).
   */
  scenario('account-carry-on', 'A switch mid-turn carries the turn on', 'system', [
    checkpoint('A turn is running on the first account', [
      user('Make the checkout totals round to cents'),
      wait(300),
      ...textReply("I'll find where the totals are added up and run the tests around them."),
      toolUse('Bash', { command: 'pnpm vitest run src/checkout' }, 'carry-1'),
      wait(600),
    ]),
    checkpoint('Another account is chosen: the IDE stops the turn itself', [
      shell({ type: 'turnStopped', sessionId: SESSION, reason: 'account' }),
      wait(300),
      turnResult(4200),
      shell({ type: 'status', sessionId: SESSION, state: 'idle' }),
      wait(300),
    ]),
    checkpoint('And carries it on by itself, on the account now chosen', [
      shell({
        type: 'promptEcho',
        sessionId: SESSION,
        tokens: [
          {
            kind: 'text',
            value:
              'The interruption above was an automatic switch to another account, not a request to stop. ' +
              'Carry on from where you stopped. Anything you had running in the background did not survive ' +
              'the switch: start again whatever you still need.',
          },
        ],
        auto: 'accountSwitch',
      }),
      shell({ type: 'status', sessionId: SESSION, state: 'running' }),
      wait(400),
      ...textReply('Picking up where I was: the tests around the totals.'),
      toolUse('Bash', { command: 'pnpm vitest run src/checkout' }, 'carry-2'),
      toolResult('carry-2', '14 passed'),
      ...textReply('All fourteen pass. The totals now round to cents in one place.'),
      turnResult(9000),
    ]),
  ]),

  /**
   * The five-hour window runs out in the middle of a turn. The limit refuses the request, and the IDE plans to
   * carry the turn on by itself once the window resets (see ClaudeSessionHub.noteLimitRefusal): a row at the end
   * of the feed says when, with a way to say no - the player answers "Don't carry on" as the IDE would. At the
   * reset the panel's message goes in, PANEL over it, and the work goes on.
   */
  scenario('limit-carry-on', 'A limit carries the turn on at the reset', 'system', [
    checkpoint('A long turn is under way', [
      user('Move the checkout totals onto the new money type'),
      wait(300),
      ...textReply("I'll start with the totals and work outwards through their callers."),
      toolUse('Bash', { command: 'pnpm tsc --noEmit' }, 'limit-1'),
      wait(400),
      toolResult('limit-1', 'src/checkout/totals.ts(41,7): error TS2322'),
    ]),
    checkpoint('The five-hour limit refuses it: the IDE plans to carry on at the reset', [
      rateLimit({ status: 'rejected', resetsInSeconds: 40 * 60 }),
      agent({
        type: 'assistant',
        message: { model: '<synthetic>', content: [{ type: 'text', text: "You've hit your session limit · resets 11:20pm" }] },
        error: 'rate_limit',
      }),
      agent({
        type: 'result',
        subtype: 'success',
        is_error: true,
        result: "You've hit your session limit · resets 11:20pm",
        duration_ms: 4200,
      }),
      shell({ type: 'carryOnWait', sessionId: SESSION, until: Date.now() + 40 * 60 * 1000 + 30_000 }),
      wait(500),
    ]),
    checkpoint('When the CLI did not say when it resets, the panel says it is trying', [
      shell({ type: 'carryOnWait', sessionId: SESSION, until: Date.now() + 15 * 60 * 1000, guess: true }),
      wait(500),
    ]),
    checkpoint('The window resets: the panel carries the turn on by itself', [
      shell({ type: 'carryOnWait', sessionId: SESSION }),
      shell({
        type: 'promptEcho',
        sessionId: SESSION,
        tokens: [{ kind: 'text', value: 'The usage limit that stopped you has reset. Carry on from where you stopped.' }],
        auto: 'limit',
      }),
      shell({ type: 'status', sessionId: SESSION, state: 'running' }),
      wait(400),
      ...textReply('Back at it: the type error in the totals is next.'),
      turnResult(6000),
    ]),
  ]),

  /**
   * The process under an idle tab is replaced while agents work in its background - an account chosen, a
   * sign-in renewed, an MCP server added. The agents die with it without a word, and the agent that started
   * them would go on waiting for their reports for ever; the panel tells it what happened (see
   * ClaudeSessionHub, onProcessDropping).
   */
  scenario('restart-carry-on', 'A restart loses the background agents', 'system', [
    checkpoint('The turn ends with a review running in the background', [
      user('Review the checkout branch'),
      wait(300),
      toolUse(
        'Agent',
        { subagent_type: 'general-purpose', description: 'Review the checkout branch', run_in_background: true },
        'restart-1',
      ),
      agent({
        type: 'system',
        subtype: 'task_started',
        task_id: 'restart-task',
        tool_use_id: 'restart-1',
        description: 'Review the checkout branch',
        task_type: 'local_agent',
      }),
      toolResult('restart-1', 'Async agent launched successfully. Agent ID: a51c'),
      ...textReply('The review is running in the background - I will report when it is back.'),
      turnResult(3000),
    ]),
    checkpoint('Claude Code is restarted under it, and the panel says what was lost', [
      shell({ type: 'processReplaced', sessionId: SESSION }),
      wait(300),
      shell({
        type: 'promptEcho',
        sessionId: SESSION,
        tokens: [
          {
            kind: 'text',
            value:
              'Claude Code was restarted under this conversation, and the agents you had working in the ' +
              'background did not survive it. Start again whatever you still need of them, and carry on.',
          },
        ],
        auto: 'restart',
      }),
      shell({ type: 'status', sessionId: SESSION, state: 'running' }),
      wait(400),
      ...textReply('The review was lost with the restart - starting it again.'),
      turnResult(5000),
    ]),
  ]),

  /**
   * The token of the account in force has expired, and the panel is a sign-in screen again.
   *
   * The screen is here because it used to be a dead end. The sign-in fills the credential drawer of the
   * account in force (see ClaudeLogin), and it used to open a plain terminal instead - that is, the
   * CLI's default drawer. With an added account current those are two different places: the person
   * signed in, the browser said "you are all set up", and the panel went on offering to open the
   * terminal again, for ever.
   *
   * So the title names the account the button fills, and the press is answered: every third one refuses,
   * which is the state that used to leave the screen waiting on a terminal that never opened.
   */
  /**
   * The sign-in dies in the middle of the work - the case the whole of this door was built for.
   *
   * What makes it different from every other refusal: the login screen never comes up for it. It stands
   * on the CLI's own answer about the sign-in, and that answer is "signed in" for as long as a token
   * merely LIES in the store - a refresh the server refused leaves it exactly where it was. So the red
   * row in the feed is the only way back there is, and the button on it is what this scenario is for
   * (see ErrorItem.signIn). The accounts arrive first so the second button has somewhere to lead.
   *
   * The refused requests are repeated before that, as in life: the CLI does not give up on the first
   * 401, and the row above the field names the refusal while it waits.
   */
  scenario('auth-expired', 'The sign-in dies mid-conversation', 'system', [
    checkpoint('The user asks for the release notes', [
      shell({
        type: 'accounts',
        capability: 'supported',
        current: 'a2',
        accounts: [
          { id: '', alias: '', email: 'you@company.com', plan: 'max', health: 'present', isDefault: true },
          { id: 'a2', alias: 'Personal', email: 'you@personal.com', plan: 'pro', health: 'present' },
        ],
      }),
      user('Draft the release notes for the next version'),
      wait(600),
    ]),
    checkpoint('The request is refused and repeated', [
      apiRetry(1, 700, 401),
      wait(700),
      apiRetry(2, 1600, 401),
      wait(1600),
    ]),
    /*
     * The CLI's own placeholder rather than the model's answer: signed <synthetic>, with the machine word
     * beside it. The result under it repeats the same sentence, and one red row is left for the two of
     * them (see addError).
     */
    checkpoint('The turn dies on the sign-in, and the row offers a way back', [
      agent({
        type: 'assistant',
        message: {
          model: '<synthetic>',
          content: [
            { type: 'text', text: 'Failed to authenticate: OAuth session expired and could not be refreshed' },
          ],
        },
        error: 'authentication_failed',
      }),
      agent({
        type: 'result',
        subtype: 'success',
        is_error: true,
        result: 'Failed to authenticate: OAuth session expired and could not be refreshed',
        duration_ms: 4200,
      }),
    ]),
  ]),

  /**
   * The turn dies on a refusal nobody in the panel caused: a gateway between Claude Code and Anthropic
   * puts a sampling parameter into the request, and the models from Opus 4.7 onwards will not take one.
   *
   * Written down because the panel was reported for it. A refusal naming a parameter reads as the panel
   * having sent that parameter - so the row says in words where it comes from, and points at the screen
   * that decides what the requests are routed through (see ErrorItem.sampling). The gateway answers in
   * its own format rather than the API's, and the CLI passes the whole body through - that is what such a
   * refusal actually looks like, and reading it is the point of the scenario.
   */
  scenario('gateway-sampling', 'A gateway spoils the request', 'system', [
    checkpoint('The user asks for a change', [user('Rename the helper and update everything that calls it'), wait(800)]),
    checkpoint('The request comes back refused, and the row says whose parameter it is', [
      agent({
        type: 'assistant',
        message: { model: '<synthetic>', content: [{ type: 'text', text: SPOILED_REQUEST }] },
        error: 'unknown',
      }),
      agent({
        type: 'result',
        subtype: 'success',
        is_error: true,
        result: SPOILED_REQUEST,
        api_error_status: 400,
        duration_ms: 160,
      }),
    ]),
  ]),

  scenario('signed-out', 'The sign-in has expired', 'system', [
    checkpoint('The panel is locked out, and it says whose sign-in it wants', [
      shell({
        type: 'accounts',
        capability: 'supported',
        current: 'a2',
        accounts: [
          { id: '', alias: '', email: 'you@company.com', plan: 'max', health: 'present', isDefault: true },
          { id: 'a2', alias: 'Personal', email: 'you@personal.com', plan: 'pro', health: 'present' },
          { id: 'a4', alias: 'Work', email: 'you@work.com', plan: 'team', health: 'present' },
        ],
      }),
      shell({ type: 'auth', installed: true, loggedIn: false }),
      wait(700),
    ]),
    // By itself: nobody tells the panel that the browser came back, so it keeps asking the CLI until it
    // sees the sign-in (see ProjectAuth.poll).
    checkpoint('The sign-in lands, and the panel comes back on its own', [
      shell({ type: 'auth', installed: true, loggedIn: true, email: 'you@personal.com', plan: 'Pro' }),
      wait(500),
    ]),
  ]),

  /**
   * The CLI wiped its own ordinary sign-in - a refresh the server turned down - while the work went on on
   * another account. The row stays, signed out, instead of vanishing (see ClaudeAccounts.keepsSignedOutDefault):
   * open the menu, "Claude accounts". "Sign in again" plays the terminal and the landing (every third press
   * refuses), "Forget" takes the row off.
   */
  scenario('sign-in-lost', 'The ordinary sign-in was lost', 'system', [
    checkpoint('Work runs on Personal, and the ordinary sign-in is signed out but still on the list', [
      shell({
        type: 'accounts',
        capability: 'supported',
        current: 'a2',
        accounts: [
          { id: '', alias: 'Main', email: 'you@company.com', plan: '', health: 'absent', isDefault: true },
          { id: 'a2', alias: 'Personal', email: 'you@personal.com', plan: 'pro', health: 'present' },
          { id: 'a4', alias: 'Work', email: 'you@work.com', plan: 'team', health: 'present' },
        ],
      }),
      wait(500),
    ]),
  ]),

  /**
   * Fast mode (see feed/fastMode.ts): asked for in the model menu, the CLI says at each turn's start and end
   * whether it serves. The first turn runs fast - the mark on MODEL lights up; at the second the account's
   * usage credits are off, and the feed says so once rather than at every turn. The switch is live from the
   * first checkpoint: the model menu's "Fast mode", or `/fast` in the field.
   */
  scenario('fast-mode', 'Fast mode, on and then unavailable', 'system', [
    checkpoint('Fast mode is asked for, and the turn runs fast', [
      shell({ type: 'fastMode', sessionId: SESSION, on: true }),
      user('Rename formatPrice to formatAmount everywhere'),
      wait(300),
      agent({ type: 'system', subtype: 'init', session_id: 'demo-session', model: 'claude-opus-5-5', fast_mode_state: 'on' }),
      ...textReply('Renamed in four files - the tests still pass.'),
      agent({
        type: 'result',
        subtype: 'success',
        duration_ms: 1400,
        num_turns: 1,
        result: 'Renamed in four files.',
        session_id: 'demo-session',
        fast_mode_state: 'on',
      }),
    ]),
    checkpoint('Usage credits are off: it does not turn on', [
      user('Now the same for formatDate'),
      wait(300),
      agent({
        type: 'system',
        subtype: 'init',
        session_id: 'demo-session',
        model: 'claude-opus-5-5',
        fast_mode_state: 'off',
        fast_mode_disabled_reason: 'extra_usage_disabled',
      }),
      ...textReply('Renamed in two files.'),
      agent({
        type: 'result',
        subtype: 'success',
        duration_ms: 3100,
        num_turns: 1,
        result: 'Renamed in two files.',
        session_id: 'demo-session',
        fast_mode_state: 'off',
        fast_mode_disabled_reason: 'extra_usage_disabled',
      }),
    ]),
  ]),

  scenario('clear-conversation', '/clear wipes the conversation', 'system', [
    checkpoint('The user asks about the history', [user('Tell me what we have already discussed'), wait(500)]),
    checkpoint('The finished answer', [
      ...textReply('So far this is the first line in the conversation - there is not much to discuss.'),
      turnResult(1200),
      wait(600),
    ]),
    checkpoint('The user types /clear', [user('/clear'), wait(400)]),
    checkpoint('The conversation is wiped', [agent({ type: 'conversation_reset', new_conversation_id: 'demo-cleared' }), wait(300)]),
    // A /clear closes the turn the same way the real CLI does: without calling the model, with a
    // "(no content)" placeholder plus a result - otherwise the status and the Stop button hang forever, and
    // suppressNextMeta, which this scenario exists for, goes unchecked.
    checkpoint('The /clear turn ends', [
      agent({ type: 'assistant', message: { content: [{ type: 'text', text: '(no content)' }] } }),
      turnResult(300),
    ]),
  ]),

  /**
   * The CLI's guess at the next message (see PanelState.suggestion): gray in the empty field once the turn
   * is over, put into the field by Tab, gone with the first keystroke. The third checkpoint is the late one:
   * a message already started the next turn, and the guess for the turn before must not show up over it.
   */
  scenario('prompt-suggestion', 'The next message, guessed', 'system', [
    checkpoint('The agent answers and offers tests', [
      user('Add a retry with backoff to the payment webhook'),
      wait(300),
      ...textReply('Done: the webhook now retries up to three times with exponential backoff. Want me to add tests for it?'),
      turnResult(4200),
      wait(300),
    ]),
    checkpoint('The guess waits in the field', [
      agent({ type: 'prompt_suggestion', suggestion: 'yes, add tests for the retry' }),
      wait(300),
    ]),
    checkpoint('A guess late for the next turn stays away', [
      user('Also log every retry attempt'),
      wait(300),
      agent({ type: 'prompt_suggestion', suggestion: 'yes, add tests for the retry' }),
      wait(300),
      ...textReply('Every retry is now logged with its attempt number and delay.'),
      turnResult(2600),
    ]),
  ]),

  /**
   * A side question - /btw - asked while the agent works, and every way one can end. The point is the
   * second checkpoint onwards: the card stands over the field while the feed keeps moving above it, the
   * turn is never interrupted, and nothing of the thread lands in the feed.
   */
  scenario('side-question', 'A side question with /btw', 'system', [
    checkpoint('The agent is at work', [
      user('Move Apple Pay into the payment-method registry'),
      wait(300),
      toolUse('Read', { file_path: '/Users/you/demo-project/apps/web/src/checkout/paymentMethods.ts' }, 'side-read'),
      wait(400),
    ]),
    checkpoint('A question aside while it works', [user('/btw which file holds the card form?'), wait(900)]),
    checkpoint('The answer arrives, the work goes on', [
      sideAnswer({
        outcome: 'answered',
        text: 'The card form lives in `apps/web/src/checkout/CardForm.tsx`. The sheet renders it when the registry offers no other method, so it is also the fallback for browsers **without** the Payment Request API.',
      }),
      wait(300),
      toolResult('side-read', 'export const paymentMethods = [card]'),
      toolUse('Edit', { file_path: '/Users/you/demo-project/apps/web/src/checkout/paymentMethods.ts' }, 'side-edit'),
      wait(400),
    ]),
    checkpoint('A follow-up, while the API is retried', [
      user('/btw and does it validate on blur?'),
      wait(400),
      sideRetry(2, 10, 8000),
      wait(900),
    ]),
    checkpoint('The follow-up is answered from the thread', [
      sideAnswer({ outcome: 'answered', text: 'Yes - each field checks itself on blur, and the button stays disabled until all three pass.' }),
      wait(300),
    ]),
    checkpoint('A question that needs the files', [
      user('/btw what does the e2e config say about retries?'),
      wait(300),
      sideAnswer({
        outcome: 'empty',
        text: '(The model tried to call a tool instead of answering directly. Try rephrasing or ask in the main conversation.)',
      }),
      wait(300),
    ]),
    checkpoint('The conversation went away before answering', [
      user('/btw is the old branch merged?'),
      wait(300),
      sideAnswer({ outcome: 'failed', reason: 'ended', message: 'the process ended' }),
      wait(300),
    ]),
    checkpoint('The turn finishes on its own', [
      toolResult('side-edit', 'ok'),
      ...textReply('Apple Pay is in the registry now, and the card form stays for browsers without the API.'),
      turnResult(5200),
    ]),
  ]),

  scenario('bash-mode', 'A command through !', 'system', [
    checkpoint('Checking the status oneself, without the agent', [
      bash('git status -sb', '## main...origin/main\n M webview/src/App.tsx\n?? webview/src/feed/bash.ts'),
      wait(600),
    ]),
    checkpoint('The command failed', [
      bash('pnpm typecheck', 'src/App.tsx(42,7): error TS2322: Type "string" is not assignable to type "number".', {
        exitCode: 2,
        stderr: 'ELIFECYCLE  Command failed with exit code 2.',
      }),
      wait(600),
    ]),
    checkpoint('Asking the agent - the output travels with the question', [
      user('Fix this error'),
      wait(600),
    ]),
    checkpoint('The finished answer', [
      ...textReply('I see - in App.tsx a string landed where a number is expected. Fixing it.'),
      turnResult(1800),
    ]),
  ]),

  /**
   * A tab opened from the history: the panel replays the saved conversation and then declares the replay
   * finished. The point of the scenario is the second checkpoint: before it the background subagent looks
   * as though it were working (a chip in the header, a counter, a "Waiting for subagent" under the feed)
   * although there is nothing to work in this tab. Its outcome arrives through a system event while the
   * conversation holds only lines, so only the replay's end can close the card.
   */
  scenario('resumed-conversation', 'A conversation from the history', 'system', [
    checkpoint('The replay of a past conversation', [
      ...replayed([
        // The person's line arrives as a record from the conversation: there was nobody here to put it into
        // the feed on send, as in a live conversation.
        agent({
          type: 'user',
          message: { content: [{ type: 'text', text: 'Take a fresh look at the settings panel' }] },
          timestamp: '2026-08-17T09:41:07.000Z',
        }),
        wait(300),
        toolUse('Agent', { subagent_type: 'Explore', description: 'Review plan: UI consistency' }, 'r-1'),
        wait(300),
        toolResult('r-1', 'Async agent launched successfully. Agent ID: a90aa'),
        wait(300),
        ...textReply('Started the review in the background - I will come back with the findings.'),
        turnResult(4200),
      ]),
    ]),
    /**
     * The same past conversation further on: the agent asked the person with options and they answered. The
     * question card must not appear over the input field here at all - this one was answered somewhere in
     * the past (see AskItem.historic), and what stands in the feed instead is the answer, as the person's
     * own line, exactly as the panel wrote it at the time (see addReplayedAnswers).
     *
     * On disk that answer is the tool's own result and nothing else - there is no message from the person
     * anywhere near it - so that is the shape it arrives in here.
     */
    checkpoint('The replay held a question with options - and an answer to it', [
      ...replayed([
        toolUse(
          'AskUserQuestion',
          {
            questions: [
              {
                question: 'Keep the previous order of the sections in the settings?',
                header: 'Order',
                multiSelect: false,
                options: [
                  { label: 'Keep it', description: 'Move nothing, only fix the look' },
                  { label: 'Rebuild it', description: 'Group them by meaning afresh' },
                ],
              },
            ],
          },
          'r-ask',
        ),
        wait(300),
        agent({
          type: 'user',
          message: {
            content: [
              {
                type: 'tool_result',
                tool_use_id: 'r-ask',
                content:
                  'Your questions have been answered: "Keep the previous order of the sections in the settings?"="Keep it". You can now continue with these answers in mind.',
              },
            ],
          },
          toolUseResult: { answers: { 'Keep the previous order of the sections in the settings?': 'Keep it' } },
          timestamp: '2026-08-17T09:44:12.000Z',
        }),
        wait(300),
        ...textReply('All right, I am leaving the order alone - only fixing the look.'),
        turnResult(2600),
      ]),
    ]),
    /**
     * And the end of that conversation: the agent asked again, and nobody ever answered - the IDE was closed
     * on the question. On disk the call is left with no result and with nothing after it, which is the one
     * thing that tells this question from the one above (see revivedAsk in feed/build.ts).
     *
     * Nothing pops up yet: while the replay is still reading, every question in it is a record. The card
     * comes back at the next checkpoint, when the reading ends.
     */
    checkpoint('The replay ends on a question nobody answered', [
      ...replayed([
        ...textReply('One thing left to settle before I touch the dock.'),
        wait(300),
        toolUse(
          'AskUserQuestion',
          {
            questions: [
              {
                question: 'Where should the cards above the input field go in the narrow layout?',
                header: 'Cards',
                multiSelect: false,
                options: [
                  { label: 'Into the dock', description: 'Right above the field, as they are now' },
                  { label: 'Into the side rail', description: 'Off to the side, leaving the field alone' },
                ],
              },
            ],
          },
          'r-ask-open',
        ),
      ]),
    ]),
    /**
     * A tab is opened with the end of a past conversation rather than the whole of it, so the reading
     * finishes on a boundary: the mark above the feed stands for everything still on disk, and pressing it
     * asks for the next page (answered here by the harness itself - see player.ts).
     *
     * And the question the conversation was abandoned on comes back over the input field, answerable: there
     * is nobody left to answer through the call, so the answer goes on as the next message instead.
     */
    checkpoint('The replay has finished - and its unanswered question is back', [
      shell({ type: 'replayFinished', sessionId: SESSION, cursor: 'r-top' }),
    ]),
  ]),

  /**
   * A conversation long enough for the timeline to have more prompts than room (see ConversationTimeline):
   * forty of them loaded and six more above, which is exactly how many the harness has to give when the earlier
   * pages are asked for (see answerHistoryPage in player.ts) - so the numbers have to hold all the way up.
   */
  scenario('long-conversation', 'A long conversation with its timeline', 'system', [
    checkpoint('Forty messages of forty-six are loaded', [
      // Off by default, and this scenario is about it.
      shell({ type: 'timeline', on: true }),
      ...replayed(longConversation(40)),
      shell({
        type: 'replayFinished',
        sessionId: SESSION,
        cursor: 'long-1',
        promptsAbove: 6,
        unloadedPrompts: LONG_UNLOADED,
      }),
    ]),
    checkpoint('One more message, and its answer is being printed', [
      user('And one more thing: put the totals under the table'),
      wait(600),
      ...textReply(LONG_ANSWER),
      turnResult(9000),
    ]),
  ]),

  /**
   * The same, opened with next to nothing of it: long answers fill the first page, and most of the person's messages
   * are still on disk. Every one has its dot all the same, hollow, and a click brings in the pages down to it.
   */
  scenario('reopened-conversation', 'A reopened conversation, most of it still on disk', 'system', [
    checkpoint('Two messages of eight are loaded', [
      shell({ type: 'timeline', on: true }),
      ...replayed(longConversation(2)),
      shell({
        type: 'replayFinished',
        sessionId: SESSION,
        cursor: 'long-1',
        promptsAbove: 6,
        unloadedPrompts: LONG_UNLOADED,
      }),
    ]),
  ]),

  scenario('rich-markdown', 'An answer with markdown', 'system', [
    checkpoint('The user asks for a useDebounce hook example', [
      user('Show me an example of a useDebounce hook'),
      wait(600),
    ]),
    checkpoint('A finished answer with code and a list', [
      ...textReply(
        [
          'Here is a simple version:',
          '',
          '```ts',
          'function useDebounce<T>(value: T, delay: number): T {',
          '  const [debounced, setDebounced] = useState(value)',
          '',
          '  useEffect(() => {',
          '    const id = setTimeout(() => setDebounced(value), delay)',
          '    return () => clearTimeout(id)',
          '  }, [value, delay])',
          '',
          '  return debounced',
          '}',
          '```',
          '',
          'Briefly about what happens here:',
          '- on every change of `value` the timer starts afresh',
          '- the value updates only once the user has stopped typing',
          '- `delay` can be tuned for a particular field',
          '',
          // Bold, italic, both at once - and the characters that merely look like markup beside them:
          // a glob, a multiplication, an identifier with underscores. All three have to stay text.
          '**One caveat.** *The timer lives in the effect*, so a component that unmounts mid-wait ***never***',
          'sets the value. Search for it in _any_ of *.ts and *.tsx; the ceiling is MAX_LIST_DEPTH, and',
          '2 * 3 * 4 stays arithmetic.',
          '',
          // Links to files: only the words are on screen, in a link's colour, and the hover names the file.
          // The last one leads to no file and stays as it was written.
          'Where it is written down:',
          '- [Why the timer lives in the effect](docs/guides/how_the_debounce_hook_works.md#why-the-effect)',
          '- **[`useDebounce.ts`](webview/src/hooks/useDebounce.ts:12)**, and the call in [the search field](webview/src/components/Search.tsx#L40-L52)',
          '- [a section of this answer](#one-caveat)',
        ].join('\n'),
      ),
      turnResult(2400),
    ]),
    /**
     * A ready prompt handed over whole - one block that holds another, which is the only way to put an
     * example of markdown inside markdown. Worth looking at: the outer fence carries two words
     * ("markdown ultracode"), the inner three-backtick block stays text inside the slab, and the whole
     * prompt has exactly one "copy" button on it.
     *
     * It used to come out inside out: the outer fence stayed text, the headings of the prompt turned into
     * headings of the answer, and the template nested in it became the only code block on the screen.
     */
    checkpoint('The user asks for a prompt to take elsewhere', [
      user('Write me a prompt for a full audit, ready to paste into a new session'),
      wait(500),
    ]),
    checkpoint('A ready prompt, a block inside a block', [
      ...textReply(
        [
          'Here it is, copy the whole block:',
          '',
          '````markdown ultracode',
          '# A full audit of the codebase',
          '',
          'Find the defects, check them, describe them. Change nothing.',
          '',
          'Report in this shape:',
          '',
          '```',
          '## Findings',
          '### [BUG-01] A short name',
          'Where: path:line',
          '```',
          '',
          'Sort by severity.',
          '````',
          '',
          'The word `ultracode` on the first line is enough to turn the mode on for that run.',
        ].join('\n'),
      ),
      turnResult(3100),
    ]),
    /**
     * An answer about fences, which is where an unbalanced one comes from in real life: the agent writes a
     * five-backtick example inside an ordinary block, and the block it opens is never closed the same way.
     * Worth looking at: the example stands inside one slab, and everything after it - the headings, the
     * bold leads, the numbered list - is prose. It used to be swallowed whole and drawn as monospaced text
     * with its asterisks and hashes bare.
     */
    checkpoint('An answer that quotes fences inside a block', [
      user('Check how the panel reads a fence longer than the one that opened the block'),
      wait(500),
    ]),
    checkpoint('An unbalanced fence costs its own line and nothing more', [
      ...textReply(
        [
          '**The input:**',
          '',
          '```',
          '`````',
          'plain text',
          '`````',
          '```',
          '',
          '- **Seen:** the copy comes back with a shorter fence',
          '- **Verdict:** the block is the same block',
          '',
          '## What is left unchecked',
          '',
          '1. **Speed** on a long answer',
        ].join('\n'),
      ),
      turnResult(1900),
    ]),
    /**
     * Mathematics, and the half of it that matters more: the dollars that are only dollars.
     *
     * Worth looking at, in this order. The formula standing on its own is a slab of its own, and in a
     * narrow panel it scrolls sideways rather than being cut off. The one inside a line sits in the line
     * without pushing it apart. And the paragraph under them - a price twice in one sentence, two shell
     * variables, a template literal - stays exactly the text it was typed as, which is what every
     * conversation in this panel that never mentions mathematics depends on.
     *
     * The answer arrives in pieces, as they all do here, so the half-written formula is on screen for a
     * moment on the way. It has to stand there as its own source and turn into a formula in one step, in
     * the frame the closing dollars arrive - never as a red parse error blinking through the printing.
     *
     * The library itself is fetched the first time this checkpoint draws and never before: open any other
     * scenario and none of it is loaded at all.
     */
    checkpoint('The user asks about a formula', [
      user('Remind me what the loss looks like for logistic regression'),
      wait(500),
    ]),
    checkpoint('An answer with mathematics in it', [
      ...textReply(
        [
          'For one example it is the negative log-likelihood:',
          '',
          '$$',
          'L(y, \\hat{y}) = -\\bigl[ y \\log \\hat{y} + (1 - y) \\log (1 - \\hat{y}) \\bigr]',
          '$$',
          '',
          'where $\\hat{y} = \\sigma(z)$ and $\\sigma(z) = \\frac{1}{1 + e^{-z}}$, so the gradient',
          'collapses to $\\hat{y} - y$ and that is the whole trick.',
          '',
          'Over a batch you average it:',
          '',
          '$$\\mathcal{L} = \\frac{1}{n} \\sum_{i=1}^{n} L(y_i, \\hat{y}_i)$$',
          '',
          // The other half of the feature, and the one every conversation here pays for: none of this is
          // mathematics, and all of it would have been under a looser reading.
          'On the billing side nothing changed: the run still costs $5 and the retry $10, `$HOME` and',
          '$PATH are read the same way, and the log line is still written as $${cost.toFixed(2)} in the',
          'template string.',
        ].join('\n'),
      ),
      turnResult(2600),
    ]),
    /**
     * Code in the colours of its language (see highlight/index.ts). Worth looking at: Dart, JSON and bash
     * each coloured as themselves, the path in the bash line still a button that opens the file, the
     * fence that names nothing left plain - and the same blocks in the light theme.
     *
     * Every language is fetched the first time a block in it is drawn: a block stands plain for a frame
     * and takes its colours when the language arrives.
     */
    checkpoint('The user asks for a Flutter widget', [
      user('Give me a minimal stateless widget, its pubspec entry, and the command to test it'),
      wait(500),
    ]),
    checkpoint('Code coloured by its language', [
      ...textReply(
        [
          'The widget:',
          '',
          '```dart',
          "import 'package:flutter/material.dart';",
          '',
          '/// A greeting that knows who it greets.',
          'class Greeting extends StatelessWidget {',
          '  const Greeting({super.key, required this.name});',
          '',
          '  final String name;',
          '',
          '  @override',
          '  Widget build(BuildContext context) {',
          "    return Text('Hello, $name!', textScaler: const TextScaler.linear(1.5));",
          '  }',
          '}',
          '```',
          '',
          'The dependency, as `flutter pub deps --json` reports it:',
          '',
          '```json',
          '{ "name": "flutter_test", "version": "0.0.0", "dev": true, "dependencies": [] }',
          '```',
          '',
          'And the test run:',
          '',
          '```bash',
          '# Only the widget tests, without the integration suite',
          'flutter test test/widget_test.dart --reporter=expanded',
          '```',
          '',
          'A fence that names no language stays as it was:',
          '',
          '```',
          'class NotColoured {}',
          '```',
        ].join('\n'),
      ),
      turnResult(2900),
    ]),
  ]),

  /**
   * The CLI moves the conversation to another model by itself - the guard that fires when a model's
   * safeguards flag the message (a security audit reads as "cyber" to them). Recorded from a live run:
   * both models, the wording of the reason and the order of the events are the CLI's own.
   *
   * The point of the scenario is that the swap becomes visible. It used to be silent: the selector simply
   * started naming another model, and the agent - which does not see this event at all and knows only what
   * its system prompt tells it - went on insisting it was working as Fable. What is worth looking at is
   * the MODEL card in the feed and the MODEL button under the panel: the accent on it and its tooltip.
   */
  scenario('model-fallback', 'The CLI swaps the model itself', 'system', [
    checkpoint('The conversation runs on the chosen Fable', [
      shell({
        type: 'init',
        projectName: 'amazing-claude-code',
        workingDirectory: '/Users/max/Documents/Projects/amazing-claude-code',
        preferences: { model: 'fable', effort: 'xhigh', mode: 'bypassPermissions' },
      }),
      // Without the catalogue the choice cannot be expanded: "fable" alone does not say which identifier
      // it stands for, and the caption under the panel would go on naming the previous model (see
      // modelInForce in catalog.ts).
      shell({
        type: 'models',
        models: [
          { value: 'default', label: 'Default (recommended)', description: 'Use the model this session starts with.', resolved: 'claude-fable-5' },
          { value: 'fable', label: 'Fable', description: 'Fable 5 · Fast and capable', resolved: 'claude-fable-5' },
          { value: 'opus', label: 'Opus', description: 'Opus 5 · Best for everyday, complex tasks', resolved: 'claude-opus-5' },
        ],
      }),
      agent({ type: 'system', subtype: 'init', model: 'claude-fable-5' }),
      user('Audit the remote-access chain: the relay, the crypto, the mobile client'),
      wait(500),
    ]),
    checkpoint('Fable starts the work', [
      agent({
        type: 'assistant',
        message: {
          model: 'claude-fable-5',
          content: [{ type: 'text', text: 'Taking the whole chain: the session core, the relay and the crypto. Starting with the structure.' }],
        },
      }),
      wait(900),
    ]),
    checkpoint('The safeguards fire - the CLI swaps the model', [
      agent({
        type: 'system',
        subtype: 'model_refusal_fallback',
        originalModel: 'claude-fable-5',
        fallbackModel: 'claude-opus-4-8',
        content:
          "Fable 5's safeguards flagged this message. Our intentionally broad safeguards allow us to deliver more capabilities faster, but can sometimes flag legitimate coding, cybersecurity, and biology tasks. Switched to Opus 4.8. Send feedback with /feedback or learn more: https://support.claude.com/en/articles/15363606",
      }),
      wait(700),
    ]),
    checkpoint('The work carries on, on the other model', [
      agent({
        type: 'assistant',
        message: {
          model: 'claude-opus-4-8',
          content: [{ type: 'text', text: 'Found the whole chain. Reading the crypto core - it is the most critical part.' }],
        },
      }),
      turnResult(46800),
    ]),
  ]),

  /**
   * A 1M model chosen by hand, and the answers that come back signed without that mark - the CLI writes
   * the window into a choice ("opus[1m]") but not into the signature under an answer ("claude-opus-5").
   *
   * The point of the scenario is that nothing moves: the MODEL button says "Opus 5 1M" from the choice
   * onwards and stays that way when the answers start arriving. It used to drop to a bare "Opus" a few
   * seconds in - a model that stands in no menu at all - and that read as the panel resetting the choice
   * by itself.
   */
  scenario('model-1m-stays', 'A 1M choice stays put', 'system', [
    checkpoint('The 1M model is chosen', [
      shell({
        type: 'init',
        projectName: 'amazing-claude-code',
        workingDirectory: '/Users/max/Documents/Projects/amazing-claude-code',
        preferences: { model: 'opus[1m]', effort: 'high', mode: 'acceptEdits' },
      }),
      shell({
        type: 'models',
        models: [
          { value: 'default', label: 'Default (recommended)', description: 'Use the model this session starts with.', resolved: 'claude-opus-5' },
          { value: 'opus', label: 'Opus', description: 'Opus 5 · Best for everyday, complex tasks', resolved: 'claude-opus-5' },
          { value: 'opus[1m]', label: 'Opus (1M context)', description: 'Opus 5 with 1M context', resolved: 'claude-opus-5[1m]' },
          { value: 'fable', label: 'Fable', description: 'Fable 5 · Fast and capable', resolved: 'claude-fable-5' },
        ],
      }),
      agent({ type: 'system', subtype: 'init', model: 'claude-opus-5' }),
      user('Walk through the whole feed builder and tell me what is worth simplifying'),
      wait(600),
    ]),
    checkpoint('The answer arrives signed without the window mark', [
      agent({
        type: 'assistant',
        message: {
          model: 'claude-opus-5',
          content: [{ type: 'text', text: 'Read the builder whole. Three places are worth simplifying - starting with the first.' }],
        },
      }),
      turnResult(9400),
    ]),
  ]),
  /**
   * The usage statistics' question - the card above the field that asks once, and the screen behind "What
   * is sent". The IDE says the question has never been answered (the `usageStats` message it sends on
   * every panel opening); the harness answers the card's buttons the way the IDE would, so a press on
   * Allow takes the card away and the switch on the settings screen shows the answer.
   */
  scenario('usage-consent', 'Usage statistics: the question asked once', 'system', [
    checkpoint('The panel opens on a machine that was never asked', [
      shell({ type: 'usageStats', consent: 'unknown', lastSent: 0 }),
      user('Tidy up the imports in the checkout module'),
      wait(400),
      turnResult(3100),
    ]),
  ]),
]
