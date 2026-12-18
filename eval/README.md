# Speech and understanding test kit

This kit turns decisions 3 (Twi speech service) and 5 (AI provider) in
`docs/DECISIONS-NEEDED.md` into a comparison of numbers. Every candidate is scored on
the same fixed requests.

- `understanding-cases.json`: 41 requests (25 English, 10 Twi, 6 mixed), each with what it
  should be understood as: intent, amount, recipient and account.
  **The Twi and mixed sentences are unreviewed drafts.** Have a native speaker check them
  before relying on results.
- `recording-script.md`: the same requests as a reading list for recording speakers
  (`npm run eval:understanding -- --script` regenerates it).
- `baseline-keyword-rules.md`: today's free keyword rules on the typed text. This is the
  number any candidate has to beat.

## Comparing AI providers (decision 5)

    npm run eval:understanding                                # keyword rules, free
    npm run eval:understanding -- --ai claude --allow-ai-cost  # Claude: spends API credits

The AI run needs `ANTHROPIC_API_KEY` **and** `--allow-ai-cost`, and makes one request per
case. Another provider can be compared by adding an `Interpreter`
(`src/server/assistant.ts`) for it.

## Comparing speech services (decision 3)

1. Record speakers reading `recording-script.md`, one clip per line, named by its id.
2. Run the clips through each speech service and save its transcripts as `id,transcript` lines.
3. Score them:

       npm run eval:understanding -- --transcripts service-a.csv --label "Service A" --out service-a.md

The report gives the word error rate (how many words the service got wrong) and how often
the request was then understood correctly, for each language. The second number matters
more: a misheard filler word is harmless, but a misheard amount is not.

How a request is scored: the candidate proposes, then the app's own rules check the
proposal. A proposal the rules refuse counts as "unclear", never as correct.
