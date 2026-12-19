package gh.voicefinance.app.flow

/** What to do with one screen. */
sealed class FlowDecision {
    /** Type this and press Send. what: "menu", "page", "bank", or a Field name in lower case. */
    data class Reply(val value: String, val what: String, val label: String?) : FlowDecision()

    /** MTN asks for the PIN: stop, read the live summary, the person types the PIN. */
    data class PinHandoff(val summary: ConfirmationSummary) : FlowDecision()

    /** A screen the app must not answer (a one-time code, a password, a final Confirm/Cancel choice): the person does it. */
    data class Handoff(val reason: String) : FlowDecision()

    /** MTN said no before any money could move. Never retried. */
    data class Failed(val error: CarrierError) : FlowDecision()

    /**
     * The session broke after the amount was entered, or MTN's answer is unclear: money may or may
     * not have moved. The person checks My Approvals; nothing is dialled again by itself.
     */
    data class PendingCheckApprovals(val error: CarrierError?) : FlowDecision()

    /** A screen the flow doesn't expect, before the amount: the person carries on themselves. */
    data class Lost(val reason: String) : FlowDecision()
}

/**
 * Walks one flow's steps against MTN's live screens. One instance per attempt (one clientTxnId).
 * The PIN firewall in UssdDriver runs before this on every screen and is not changed by it.
 */
class MtnFlowRunner(val intent: MtnFlowIntent, private val maxReplies: Int = 20) {

    private companion object {
        val PIN = Regex("""\bpin\b""")
    }

    val steps: List<FlowStep> = MtnFlowRegistry.steps(intent)
    private var at = 0
    private var pages = 0
    private var replies = 0
    private var lastScreen: String? = null
    /** Set once the amount is typed: from then on a broken session may have moved money. */
    var pastAmount = false
        private set

    val currentStep: FlowStep get() = steps[at.coerceAtMost(steps.lastIndex)]

    /** hasTextBox: whether the screen has a box to type into (MTN's final messages don't). */
    fun next(screenText: String, hasTextBox: Boolean): FlowDecision {
        val screen = UssdMenuParser.parse(screenText)
        // A second PIN stop (UssdDriver's firewall runs first): whatever step comes next, a
        // question about the PIN is never answered.
        if (screen.asks(PIN)) return FlowDecision.PinHandoff(ConfirmationSummary.read(screen.raw))
        if (MtnFlowRegistry.asksSensitive(screen)) return FlowDecision.Handoff("sensitive_prompt")
        if (screen.raw.isEmpty() || screen.raw == lastScreen || replies >= maxReplies) return broken(screen, "repeat_or_too_many")
        lastScreen = screen.raw
        if (!hasTextBox) return broken(screen, "no_text_box")

        while (at < steps.size) {
            when (val step = steps[at]) {
                is FlowStep.PinHandoff -> {
                    // "1. Confirm 2. Cancel" before the PIN: choosing is the person's decision.
                    if (screen.isMenu && screen.find(listOf(UssdMenuParser.words("Confirm", "Accept", "Yes", "Proceed"))) != null) {
                        return FlowDecision.Handoff("confirm_screen")
                    }
                    return broken(screen, "expected_pin")
                }
                is FlowStep.Choose -> {
                    val allowed = screen.copy(options = screen.options.filter { MtnFlowRegistry.sensitiveOption(it.label) == null })
                    if (screen.isMenu) {
                        allowed.find(step.patterns)?.let { option ->
                            at++
                            pages = 0
                            return reply(option.index, "menu", option.label)
                        }
                        val next = screen.nextKey
                        if (next != null && pages < step.maxPages) {
                            pages++
                            return reply(next, "page", null)
                        }
                        return broken(screen, "option_not_found:${step.name}")
                    }
                    if (step.typeIfAsked != null && screen.asks(Field.BANK_NAME.asked)) {
                        at++
                        pages = 0
                        return reply(step.typeIfAsked, "bank", step.name)
                    }
                    return broken(screen, "expected_menu:${step.name}")
                }
                is FlowStep.Enter -> {
                    if (!screen.isMenu && screen.asks(step.field.asked)) {
                        at++
                        if (step.field == Field.AMOUNT) pastAmount = true
                        return reply(step.value, step.field.name.lowercase(), null)
                    }
                    if (step.optional) {
                        at++
                        continue
                    }
                    return broken(screen, "expected_field:${step.field.name}")
                }
            }
        }
        return broken(screen, "past_last_step")
    }

    private fun reply(value: String, what: String, label: String?): FlowDecision {
        replies++
        return FlowDecision.Reply(value, what, label)
    }

    /** A screen the flow can't go on from: a carrier error, a possibly-moved payment, or lost. */
    private fun broken(screen: ParsedScreen, reason: String): FlowDecision {
        val error = MtnErrorClassifier.classify(screen.raw)
        if (pastAmount && MtnErrorClassifier.isAmbiguous(error)) return FlowDecision.PendingCheckApprovals(error)
        if (error != null) return FlowDecision.Failed(error)
        return FlowDecision.Lost(reason)
    }
}
