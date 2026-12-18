# Recording script

Read each line once, naturally, as you would ask the app. Save each clip as `<id>.wav`
(for example `en-send-phone.wav`). Run every clip through the speech service being tested and
put its transcripts in a CSV (`id,transcript`), then:

    npm run eval:understanding -- --transcripts transcripts.csv --label "<service name>"

Several speakers (women and men, different ages and regions) give fairer numbers. Twi and mixed
lines are unreviewed drafts: have a native speaker check them first.

## English

- `en-send-phone`: Send 5 cedis to 0558800487
- `en-send-name`: Send Ama 20 cedis
- `en-send-name-to`: Transfer 150 cedis to Kofi
- `en-pay-decimal`: Pay Kwame 12.50 cedis
- `en-send-from`: Send 50 cedis to Ama from my Telecel
- `en-send-cheapest`: Send 100 cedis to 0244123456 from the cheapest account
- `en-send-no-amount`: Send money to Ama
- `en-send-plus233`: Send 30 cedis to +233 20 123 4567
- `en-send-nickname`: Send 200 cedis to my landlord
- `en-send-ghs`: Transfer GHS 75 to 0277001122
- `en-balance`: What is my balance?
- `en-balance-how`: How much money do I have?
- `en-airtime-self`: Buy me 10 cedis airtime
- `en-airtime-other`: Buy 5 cedis airtime for Kofi
- `en-data`: Buy 20 cedis data bundle for me
- `en-bill-ecg`: Pay my ECG bill 100 cedis
- `en-bill-water`: Pay 60 cedis for water
- `en-cash-out`: Withdraw 50 cedis
- `en-summary`: How much did I spend this month?
- `en-unusual`: Is there anything unusual?
- `en-rule`: Keep only 1000 cedis in my MTN and move the rest to GCB savings
- `en-multi`: Send Ama 100 cedis and buy me 20 cedis airtime
- `en-help`: Help
- `en-cancel`: Cancel that
- `en-dispute`: I sent money to the wrong number, I want it back

## Twi

- `tw-send-1`: Fa sidi 20 kɔma Ama
- `tw-send-2`: Mɛpɛ sɛ mede cedis 50 kɔma Kofi
- `tw-send-phone`: Fa sika 30 kɔma 0244123456
- `tw-send-cheap`: Fa sika 100 kɔma Ama, fa akawnt a ka a ɛsua koraa
- `tw-send-words`: Mɛpɛ sɛ mede cedis ɔha kɔma Ama.
- `tw-balance`: Me sika sɛn?
- `tw-summary`: Sika sɛn na mede maa me maame bosome a atwam?
- `tw-cashout`: Yi sika 50 ma 0201234567
- `tw-dispute`: Ɔde sika no too me so mfomsoɔ mu, san de kɔma no
- `tw-airtime`: Tɔ airtime cedis 10 ma me

## Mixed English and Twi

- `mx-send-1`: Mɛpɛ sɛ me sendi Ama 50 cedis
- `mx-send-2`: Please soma Kofi 40 cedis
- `mx-send-3`: Send 25 cedis kɔma Akua
- `mx-balance`: Me balance sɛn?
- `mx-airtime`: Buy me airtime 5 cedis, mepɛ no ntɛm
- `mx-bill`: Tua me ECG bill 80 cedis
