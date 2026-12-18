# Twi review pack

The app's Twi was written as a draft and has not been checked by a native speaker.
This folder holds everything a reviewer needs, and the way their answers get back into the app.

## For the reviewer

Open **`twi-review.csv`** in Google Sheets (File → Import) or Excel. Each row is one piece of
text from the app.

| Column | What it is |
|---|---|
| `id` | Where the text lives. **Please don't change it.** |
| `where` | The part of the app (for example `onboarding` is sign-up, `bills` is paying bills). |
| `kind` | What you may change (see below). |
| `gaps` | Words in curly brackets that the app fills in, like `{name}` or `{amount}`. |
| `english` | The English text. |
| `twi_now` | The Twi the app shows today. **Please don't change it.** |
| `twi_corrected` | **Write your Twi here** if it should change. Leave it empty if the Twi is right. |
| `status` | `OK` if right, `Changed` if you wrote a correction, `Question` if you're unsure. |
| `note` | Anything you want to tell us, such as your question. |
| `reviewed_before` | `yes` if this row was already reviewed. |

The `kind` column says what you may change:
- **Change freely:** write the whole Twi text as it should be.
- **Keep every {gap}:** write the Twi, but keep each word in curly brackets exactly as it is
  (you can move it). For example `Tua {amount} ma {name}` could become `Fa {amount} ma {name}`.
- **Example: a developer applies changes:** this text changes with the situation (for example
  one payment or many). It's shown as an example. Write how it should read and we'll make
  the change by hand.

What matters most:
- Words people must not misunderstand: PIN, code, confirm, approve, fee, amount, and anything
  about scams or safety. If the draft says "PIN", please keep it.
- Amounts and names must stay where the app puts them (the `{gaps}`).
- Short is better: the text has to fit on a small phone screen.
- Mixed English and Twi is fine where that's how people really speak (for example "Mobile
  Money", "provider", "code").

You don't have to do all ~1,400 rows at once. Rows without a status are simply not reviewed yet.
Good places to start, in this order (filter the `where` column):
1. `safety`, `dispute`: scam warnings, approvals and problems with a payment.
2. `voice` and `assistant_replies`: what the assistant asks and says while you pay by voice.
3. `onboarding` and `spoken_signup`: sign-up, which every new user sees.
4. `notifications_text` and `notices`: messages that arrive when the app is closed.
5. Everything else (`business`, `automation`, `insights` and so on) after that.

**Saving:** in Excel choose **File → Save As → "CSV UTF-8"**. Plain "CSV" damages ɛ and ɔ.
In Google Sheets choose **File → Download → Comma-separated values**. Send the file back.

## For the developer

```sh
npm run twi:export                         # write twi-review.csv from the app's current text
npm run twi:check -- returned.csv          # read a returned sheet and report, saving nothing
npm run twi:check -- returned.csv --write  # also save the accepted changes into the app
```

`twi:check` reports four lists:
- **Not applied:** for example a missing `{gap}`, an edited `id`, or a damaged file.
- **Applied, worth a second look:** for example a dropped word like PIN or a number, or text much
  longer than the English.
- **Questions from the reviewer.**
- **For a developer to apply by hand:** the "example" rows, in `app/src/i18n.ts`,
  `app/src/notifications/text.ts` or `app/src/onboarding/spoken.ts`.

`--write` saves accepted corrections and passes in `app/src/review/tw-review.ts`. The app applies
them over the drafts in `app/src/i18n.ts`, which stay as written. Earlier reviews are kept
unless a new sheet changes them. Then run the tests and `npm run twi:export` again, so the sheet
shows the corrected Twi and which rows are done.

## The words the app listens for (second sheet)

**`twi-listening.csv`** is about what people *say* to the app, not what it shows. It has two kinds
of row (`part` column):

- **word:** a Twi word the app listens for, such as `soma` (send) or `tua` (pay), with its
  meaning and what it's used for. If people spell or say it differently, write that in
  `twi_corrected`. If there are other common ways to say the same thing, list them in
  `other_ways`, separated by `;`.
- **sentence:** a test sentence the app must understand (from the test kit), with what it should
  mean. If it isn't how people really talk, write a natural version in `twi_corrected`. Add
  other ways people would say the same thing in `other_ways`, separated by `;`.

`status` is `OK`, `Changed` or `Question` as before; `note` is for anything else. Don't change
`id`, `part`, `twi_now`, `meaning` or `used_for`. Save it the same way (CSV UTF-8).

The same sentences are in `eval/recording-script.md`, which says how to record them for testing
speech services.

### For the developer

```sh
npm run twi:listening-export                         # write twi-listening.csv
npm run twi:listening-check -- returned.csv          # report, saving nothing
npm run twi:listening-check -- returned.csv --write  # save sentence changes into the test kit
```

- Corrected sentences replace the text in `eval/understanding-cases.json` and are marked
  reviewed; the old draft is kept as `draft_text`. Each extra way becomes a new test case
  (`<id>-r1`, `-r2` …) that must give the same result.
- Word changes are listed for a developer to make by hand in the rules (`src/server/demo-interpreter.ts`
  and `src/*-commands.ts`); the check doesn't change code.

Then run `npm run eval:understanding` to see the new score, and `npm run twi:listening-export`
so the sheet shows what's been reviewed. Lower scores after a review are expected and useful:
they show where the rules don't yet match how people speak.
