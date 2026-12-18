# Bank of Ghana licence: preparation pack (decision 1)

**Decided (Dec 2026):** we will apply for **our own licence** under the Payment Systems and
Services Act, 2019 (Act 987), rather than only working under a partner's licence.

This page is not legal advice. It collects what the Bank of Ghana publishes, maps it to this
app, and lists what a lawyer must confirm. The licence category in particular must be
confirmed with a lawyer and the Bank of Ghana's FinTech and Innovation Office before applying.

Sources were read on **18 December 2026**. Check them again before acting: the Bank can change
them at any time.

- Licence categories: https://www.bog.gov.gh/fintech-innovation/licence-categories/
- Licence requirements (with the capital and fees table, published as an image uploaded in
  February 2025): https://www.bog.gov.gh/fintech-innovation/licence-requirements/
- Regulatory sandbox: https://www.bog.gov.gh/fintech-innovation/innovation-hub/regulatory-sandbox/
  (framework of 19 August 2022, FAQs, and the first cohort's invitation of 26 January 2023)
- Applications: the ORASS portal, https://orassportal.bog.gov.gh/PublicForm/PublicForm.aspx

## 1. The categories that could fit this app

The app is non-custodial: it never holds customer money. It helps customers start payments
from their own wallets and bank accounts, and they approve each one on the provider's prompt.
On that basis, the categories worth discussing with a lawyer are these. Quotes are from the
Bank's categories page.

| Category | What the Bank lists for it (relevant parts) | Integrity capital deposit | Fees (processing / licence / renewal) |
|---|---|---|---|
| **PSP-Standard** | "Connects to an Enhanced PSP to offer the following services: Mobile payment Apps (Liability shift on PSP enhanced)". "Reserved for Ghanaians and wholly owned Ghanaian entities". | None required | GH₵500 / GH₵1,000 / GH₵200 |
| **PSP-Medium** | "Connects to an Enhanced PSP": all PSP-Standard activities, payment aggregation connected to an Enhanced PSP, **biller/merchant aggregation**, POS deployment, "Mobile payment Apps (with liability shift on PSP Enhanced)". | GH₵0.8 million | GH₵8,000 / GH₵15,000 / GH₵5,000 |
| **PSP-Enhanced** | All PSP-Medium activities, plus a marketplace for regulated financial services, merchant acquiring and aggregation, payment processing, inward international remittances, third-party payment gateways. | GH₵2 million | GH₵12,000 / GH₵40,000 / GH₵7,000 |
| PFTSP (Payment and Financial Technology Service Provider) | Technology services *to* licensed institutions: digital product development, credit scoring, AML/CFT platform, fraud management, KYC/CDD. "Permitted to connect to DEMIs, PSPs, Banks and Financial Institutions". | None required | GH₵10,000 / GH₵20,000 / GH₵5,000 |

Every licence runs for **5 years**. The table's fees are given in thousands of cedis
("GHS '000") and the capital in millions. Not listed above because they don't fit a
non-custodial app:
- Dedicated Electronic Money Issuer: holds e-money in wallets, GH₵20 million.
- PSP (Scheme): card schemes and switching, GH₵8 million.
- Digital Credit Services Provider.

**What this means for us (to confirm with a lawyer):**
- **PSP-Standard looks closest to "a mobile payment app" and is cheapest.**
  - It needs no capital deposit, but it is reserved for wholly Ghanaian-owned entities.
  - It must connect to an Enhanced PSP, which carries the liability.
- **PSP-Medium adds biller aggregation.** That matters for bill payments (ECG, water, school
  fees). It needs a GH₵0.8 million deposit, and still connects to an Enhanced PSP.
- **So decision 2 doesn't go away.** With either licence we still need an **Enhanced PSP**
  (or a bank or network) to connect to. The partner question becomes "which Enhanced PSP do
  we connect to", not "whose licence do we work under".
- **PFTSP is the licence for selling the technology to a bank or wallet** (the other route in
  decision 1). It isn't for serving customers directly.

## 2. The regulatory sandbox (worth considering first)

The Bank of Ghana runs a **regulatory sandbox**: a supervised, live test with a limited group of
customers, with some requirements relaxed case by case. From the Bank's FAQs:
- **Who can apply:** banks, PSPs, e-money issuers, other licensed institutions, and
  **"unlicensed FinTech Start-Ups"**.
- **What it admits:** new digital business models, immature technology, or products that
  address a financial-inclusion challenge. The first cohort focused on "Payments,
  Remittances, Crowdfunding and Micro-lending", and the FAQs also mention women's financial
  inclusion.
- **How long:** typically **6 months**, extendable by up to 3 months. Admission isn't
  automatic.
- **Afterwards:** the Bank writes a report on how the product performed. The FAQs describe
  the sandbox as helping start-ups prepare to meet licensing requirements.
- **How to apply:** online at https://bog.gh.app.emtech.com. The first window ran from 13
  February to 14 March 2023. Later windows are announced separately, so **check whether one
  is open now**.
- **Contact:** FinTech and Innovation Office, Bank of Ghana, Cedi House 12th floor, Accra.
  fintech@bog.gov.gh, +233 30-2739650 (from the January 2023 press release).

A voice assistant for people who can't easily read menus, in Twi as well as English, is a
financial-inclusion case. Testing it under the Bank's supervision before a full application
is worth discussing with the lawyer.

## 3. What the Bank asks for, and where we stand

From the licence requirements page. "In the app" means the code already does something
toward it. Everything else is a company document, a certificate or a person you must provide.

| Requirement (as listed) | Status |
|---|---|
| Company profile: registration (Registrar-General), registered address with digital address, district assembly operating permit, premises lease, auditors, bankers, third-party providers | You: company documents |
| Governance: shareholders and percentages, **at least 30% Ghanaian equity** (PSP-Standard: wholly Ghanaian-owned), proof of funds, **at least three directors**, board charter, organisation chart | You |
| Key management: CEO, Technology and Systems Manager, Compliance and Risk Manager, Finance Manager, AML Reporting Officer. Personal questionnaires, CVs, certificates, tax clearance, fit-and-proper checks | You: people |
| Business plan: market analysis, products, **transaction limits**, **onboarding process**, fees; 5-year financial projections | You write it. The app already has the limits and onboarding flow to describe (`docs/PRD-PROGRESS.md`); fees are decision 11 |
| ICT systems and an architecture diagram highlighting security and control | In the app: architecture and controls in `docs/SECURITY-REVIEW.md` and the code; a diagram is still to draw |
| Security and control: **transaction monitoring tool, fraud monitoring and detection tool, at least two-factor authentication** | In the app: fraud checks and pauses (FRAUD-001), each payment approved on the provider's prompt, audit log, admin review queues. **Two-factor sign-in for production is not built yet**: today it's phone number plus a one-time code, shown on screen because there's no SMS provider (decision 6) |
| Business continuity and disaster recovery plan | You, with the production host (decision 8): backups and recovery |
| **Data Protection Certificate** (Data Protection Act, 2012, Act 843) | You: register with the Data Protection Commission. The app's privacy controls help (data deletion, masking, no PINs) |
| ISO 27001 / PCI DSS "where applicable" (PSP-Medium: ISO 27001 where applicable; PSP-Standard: simple SSL) | Lawyer to confirm. The app handles no card data |
| **Vulnerability assessment and penetration test (VAPT) report** | You: an independent tester. Our own security review isn't a substitute |
| ICT risk assessment; enterprise risk management (operational, fraud, legal…); business impact assessment | You, using the app's security review as input |
| **AML/CFT policy** (Act 1044 and the 2018 guidelines) | You. The admin portal's compliance register tracks it |
| **Consumer protection policy** (Consumer Recourse Mechanism Guidelines, 2017) | You. In the app: dispute and problem reports with case numbers, "Report a problem" |
| ICT policies: data protection, acceptable use, monitoring, cyber security, remote working, data collection and sharing, security incident procedure | You: written policies |
| Service level agreements with every partner and third-party provider | You, once decision 2 is made |

## 4. Questions for the lawyer

1. Which category fits a non-custodial voice app that starts payments from customers' own
   wallets and bank accounts: PSP-Standard, PSP-Medium, or something else?
2. Does reading balances and initiating payments through a partner's API need its own
   authorisation beyond that category?
3. Do bill payments (biller aggregation) push us to PSP-Medium?
4. What should we do in the meantime: apply to the regulatory sandbox first, or apply for the
   licence directly?
5. Which Enhanced PSPs (or banks and networks) can we connect to, and what does the
   "liability shift on PSP Enhanced" mean for our agreement with them?
6. Data Protection Commission registration: anything specific to voice data? (The app keeps
   no recordings, only text.)
7. Can foreign cloud hosting be used for customer data under Act 843, or must it stay in
   Ghana? This affects decision 8.

## 5. What changes in the app

Nothing yet: the app stays on the MTN sandbox and simulated providers. These follow once the
category is confirmed:
- **Two-factor sign-in** for production (needs decision 6, an SMS provider; the Bank asks for
  at least two factors).
- The limits, fees and onboarding text in the business plan become settings in the app.
- The partner connection (decision 2), through the provider contract the app already has
  (`npm run provider:contract`).
