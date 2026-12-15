# Design direction (proposed — not final)

Status: proposed visual direction. Product name, logo and final brand identity
are still open (PRD §45). This file records the direction so it is ready for
step 8 (screens). Nothing here is implemented yet.

**Intent:** a personal financial assistant with banking capabilities, not
another conventional Mobile Money or banking app. It should feel intelligent,
secure, simple and accessible.

## 1. Colour palette — "Intelligent Finance"

| Token | Name | HEX | Use |
|---|---|---|---|
| `brand.primary` | Deep Indigo | `#171C46` | Brand, headers, financial cards |
| `brand.accent` | Mint Green | `#34D6A0` | Voice button, active states, accents (see contrast rules) |
| `surface.background` | Off-white | `#F7F8FA` | App background |
| `surface.card` | Pure White | `#FFFFFF` | Cards, content surfaces |
| `text.primary` | Charcoal | `#151922` | Primary text |
| `text.secondary` | Slate Grey | `#667085` | Secondary text |
| `status.success` | Emerald | `#087A55` | Successful transactions |
| `status.pending` | Amber | `#B45309` | Pending transactions, warnings |
| `status.error` | Crimson | `#C62828` | Failed transactions, critical alerts |

### Contrast check (WCAG 2.2)

Thresholds: **4.5:1** normal text (AA), **3:1** large text (≥24px, or ≥18.66px bold)
and UI components/icons.

| Foreground on background | Ratio | Result |
|---|---|---|
| Charcoal on Off-white | 16.55 | ✅ text |
| Charcoal on White | 17.59 | ✅ text |
| Slate on Off-white | 4.68 | ✅ text (just passes) |
| Slate on White | 4.97 | ✅ text |
| White on Indigo | 16.27 | ✅ text |
| Mint on Indigo | 8.73 | ✅ text |
| Indigo or Charcoal on Mint | 8.73 / 9.44 | ✅ text |
| **Mint on White** | **1.86** | ❌ fails, even for icons |
| **Mint on Off-white** | **1.75** | ❌ fails, even for icons |
| **White on Mint** | **1.86** | ❌ fails |
| Emerald / Amber / Crimson on White | 5.35 / 5.02 / 5.62 | ✅ text |
| Emerald / Amber / Crimson on Off-white | 5.03 / 4.73 / 5.29 | ✅ text |
| White on Emerald / Amber / Crimson | 5.35 / 5.02 / 5.62 | ✅ text |
| Slate on Indigo | 3.27 | ⚠️ large text/UI only |
| Emerald / Amber on Indigo | 3.04 / 3.24 | ⚠️ large text/UI only |
| **Crimson on Indigo** | **2.89** | ❌ fails |

### Rules that follow from the check

1. **Mint is never text or an icon on light backgrounds.** The mint voice button
   needs a dark icon: put an Indigo or Charcoal microphone on Mint, never white.
2. **Mint is fine on Indigo**, e.g. accents on the balance card and the dark theme.
3. If a mint-coloured text link is needed on a light background, use a darker
   mint like `#1D7658` (5.22:1 on Off-white). It sits close to Emerald (`#087A55`),
   so don't use it where it could be mistaken for "success".
4. **Status colours on the Indigo balance card:** don't use Crimson text there.
   Show status as a white/off-white pill containing the status colour, or use
   an icon plus a label.
5. Slate secondary text barely passes on Off-white. Don't lighten it, and don't
   put it on grey tints.
6. **Never rely on colour alone** for transaction status: always pair it with a
   text label ("Pending", "Failed") and an icon.

Dark-mode colours have not been defined or checked yet.

## 2. Typography — Inter only

| Element | Weight | Size |
|---|---|---|
| Total balance | Bold | 36px |
| Page heading | Semibold | 24px |
| Section heading | Semibold | 18px |
| Transaction amount | Semibold | 16px |
| Body | Regular | 14–16px |
| Supporting info | Regular | 12–14px |
| Button | Medium | 16px |

Use tabular (fixed-width) numbers for amounts so figures line up. Sizes must
scale with the user's text-size setting (accessibility).

## 3. Design language

Premium minimalism; generous white space; 16–20px card corners; rounded,
clearly labelled buttons; very subtle shadows; consistent outlined icons;
gradients only on the voice assistant; smooth, purposeful animation (respect
"reduce motion"); simple bottom navigation; light theme by default, dark theme
supported.

Avoid: heavy glassmorphism, unnecessary illustrations, heavy gradients,
overcrowded dashboards.

## 4. Home screen

Header (greeting, avatar, notifications) · balance card (total across connected
accounts, hide-balance toggle, disclose stale or unavailable balances) ·
connected accounts (MTN, Telecel, AT Money, banks) · prominent microphone ·
quick actions (Send, Request, Withdraw, Pay Bills) · smart rules · recent
activity · bottom navigation (Home, Activity, Voice, Automation, Profile).
The voice button is reachable from every major screen.

## 5. Voice assistant states

| State | Visual |
|---|---|
| Ready | Calm microphone icon |
| Listening | Animated mint waveform |
| Processing | Gentle pulse |
| Speaking | Responsive audio waveform |
| Clarification | Question shown with the transcript |
| Transaction prepared | Structured confirmation card |
| Authentication | **Microphone disabled**, secure provider handoff |
| Success | Green confirmation (with text, not colour alone) |
| Failure | Clear explanation and a recovery option |

## 6. Transaction confirmation card

Shows amount, recipient name (verified by the provider, never invented),
masked number (`055 ••• 0487`), from, to, fee, total payable, then
**Confirm and authorise**. The PIN step is always the provider's own approved
interface. Any change to amount, recipient, source or fee invalidates the
confirmation.

## 7. Automation rule cards

A simple card per rule (e.g. *Wallet Balance Protection*: source MTN MoMo,
maximum GH₵1,000, excess goes to bank, status Active) with a visual flow showing
where the money goes. Create, edit, pause or delete by voice or touch.

## 8. Agent dashboard

Same brand, built for operational speed: total float, physical cash, balance per
network, daily commissions, deposits, withdrawals, reconciliation status, and
network switching without leaving the app. Discreet mode with masked details.

## 9. Alternative directions (not chosen)

| Concept | Primary | Accent |
|---|---|---|
| Modern African Finance | `#064E3B` | `#D4AF37` |
| Future Finance | `#101828` | `#A3E635` |
| Everyday Finance | `#164E63` | `#2DD4BF` |
| Premium Digital Banking | `#312E81` | `#A78BFA` |

## Open items

- [ ] Product name and logo
- [ ] Define and contrast-check dark-mode colours
- [ ] Turn this into design tokens (at step 8)
- [ ] Usability and accessibility testing with real users
