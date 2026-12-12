# RFP Solution Builder — field survey

[Open the prototype](https://rfp-field-survey.adityakadam600.chatgpt.site/) · [91-second manual walkthrough](https://rfp-field-survey.adityakadam600.chatgpt.site/demo.html)

Build with Google Gemini, PS01. This prototype compares physical observations against two synthetic tender clauses. It creates work orders in browser storage. These are local records. No external ITSM requests are sent.

## Run
Serve this folder over HTTPS or run `python -m http.server 8080 --bind 127.0.0.1` from this directory and open http://127.0.0.1:8080 in Chrome. No install or credential is required for manual entry. The video is hosted separately.

## Try it
1. A12, clause 4.2 requires four free 10G ports. Enter one, review, edit to two, then confirm. The log should contain one Network Operations work order with a shortfall of two.
2. Reload and repeat the same count. The order ID should be unchanged.
3. R12, clause 5.1 requires two independent power feeds. Enter two to meet the clause. One feed would create a Facilities order.
4. Download CSV. Records persist per browser and origin until site data is cleared. The most recent observation is first.

## Optional Gemini Live
Select Gemini Live, enter your own short-lived token or development API key, and choose a supported Live model ID. Allow microphone access. Check project quota and eligible billing before connecting. The browser connects directly to Google's Gemini Developer API and only holds the credential for the session. Never commit credentials. Use short-lived tokens for shared demos.

Ask “What does A12 require?” Say “I found two free ports.” After the readback, say “Confirm survey” in a separate turn. If the transcription is ambiguous, confirmation is blocked. Retry or use the button. The browser sends PCM audio at 16 kHz, plays 24 kHz model audio and executes read_requirement, review_count, cancel_review and save_survey. The save guard checks the pending draft and input transcript.

Manual flow tested in Chrome. Voice handlers exercised with local fixtures. Authenticated audio, Gemini Enterprise account integration, shared storage and service desk integration are outstanding.

[Google Live API WebSockets guide](https://ai.google.dev/gemini-api/docs/live-api/get-started-websocket)
