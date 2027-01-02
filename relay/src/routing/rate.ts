/**
 * How many frames one connection may still send.
 *
 * An allowance that refills as time passes - a full one is [perMinute] frames, and it fills at that many a
 * minute - rather than a count wiped every sixty seconds. What is counted here is arrivals, and a network
 * that stalls hands over in one go what was sent at an honest pace: with the live traffic that followed in
 * the same minute, that closed a line which had done nothing wrong. A line under its rate has nearly all of
 * its allowance saved up when that happens. At the default rate it takes an IDE more than a minute of stall
 * to spend it, and the IDE has given the line up by then (see SILENCE_MS in the plugin's RelayLink).
 *
 * A stuck loop is still stopped: over any stretch it gets one allowance and what refills meanwhile. One
 * barely over the rate runs for longer than it did before that, at barely over the rate.
 */
export class FrameAllowance {
  private left: number

  private refilledAt: number

  private over = false

  constructor(
    private readonly perMinute: number,
    /** Milliseconds, monotonic: the wall clock can jump, and the allowance would jump with it. */
    private readonly clock: () => number = () => performance.now(),
  ) {
    this.left = perMinute
    this.refilledAt = clock()
  }

  /**
   * Count one frame - false if the connection is over its rate, and from then on for good. Frames go on
   * arriving while the close is on its way, and an allowance still refilling would let one through here and
   * there: the other side would be handed a feed with holes in it.
   */
  take(): boolean {
    if (this.over) return false

    const now = this.clock()
    this.left = Math.min(this.perMinute, this.left + ((now - this.refilledAt) * this.perMinute) / 60_000)
    this.refilledAt = now

    if (this.left < 1) {
      this.over = true
      return false
    }

    this.left -= 1
    return true
  }
}
