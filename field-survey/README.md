# RFP Solution Builder | RFP Intelligence Lab

[Open the Vertex AI setup guide](https://adityakadam1997.github.io/rfp-solution-builder/vertex-setup.html) · [Open the prototype](https://adityakadam1997.github.io/rfp-solution-builder/) · [Watch the 101-second manual walkthrough](https://adityakadam1997.github.io/rfp-solution-builder/demo.html)

The [GitHub Pages version](https://github.com/adityakadam1997/rfp-solution-builder/tree/gh-pages) saves observations and work orders in the current browser. The cloud database and private Cloud Shell versions are separate deployments with independent records.

## Upload RFP

Choose Upload RFP and Try sample RFP to review DC-28. Alternatively paste numbered lines like "4.2 Provide 6 free 10G ports." Local extraction recognises simple text patterns without AI. For a synthetic PDF (4 MB maximum) or text (50,000 characters maximum), choose Analyse with Gemini. The public edition uses a user-supplied Gemini API key for this request. The private edition uses Cloud Shell credentials and the global Vertex AI endpoint for Gemini 3.5 Flash. Google usage may incur charges. Use fictional data only.

Review quantities, source excerpts and draft questions. Export questions as CSV. Approve a checklist to start an isolated survey. Select the tender from the dropdown in the same browser to reopen it. Approved text is stored in browser storage, while counts and numeric clause references go to the ledger. Only one target per category is supported (10G ports, independent feeds, physical hosts, usable DR TB). Confirm extracted text against the source. These sample checks and rates cannot establish whole-tender compliance. The original walkthrough covers DC-27. Live Google access and model responses remain unverified.

## Why our design changed

A bid writer can read a requirement for four free ports. Only the person at the rack can say whether those ports are free. We kept the traceable BOQ from our original proposal and moved the first decision to the technician. Synthetic tender DC-27 covers a primary private cloud and a recovery site.

## Try it in two minutes

1. On A12 enter one, review, edit to two, then confirm. Two missing ports × INR 1,800 = INR 3,600/month.
2. Save R12 with one power feed. No matched SKU exists. The draft holds that item for Facilities and leaves the rate blank.
3. Confirm C04 with three hosts and D07 with six usable TB. The two missing TB cost INR 6,400/month.
4. Open Bid pack. Expect three orders, INR 10,000/month in priced additions and an unpriced power dependency.
5. Recheck A12 with four ports. The same network order closes. The remaining priced amount is INR 6,400/month. Export the bid and activity CSV files. These sample rates exclude tax.

## Private Vertex AI test in Google Cloud Shell

This route is separate from the public AI Studio demo. It uses the signed-in Cloud Shell account and the chosen project's Agent Platform API, `aiplatform.googleapis.com`. An authorised user needs model access, quota and an active billing account. Confirm the scope of any promotional credit first. The session may incur Google Cloud charges.

Open a normal Cloud Shell terminal from your own Google Cloud console. Review the scripts, clone the repository and launch the private version, replacing YOUR_PROJECT_ID.

```bash
folder=$(mktemp -d)
git clone --depth 1 --branch main https://github.com/adityakadam1997/rfp-solution-builder.git "$folder" &&
bash "$folder/field-survey/vertex.sh" YOUR_PROJECT_ID
```

1. Authorize gcloud when prompted. The launcher installs the ws dependency temporarily and uses Node 24 via npx if the installed Node lacks SQLite.
2. Open Web Preview on port 8080 in a new tab. You should see **Vertex AI · Hands-free inspection**. The private form requires no key.
3. Select Gemini Live and Check connection. It sends a setup request with the six tools, without the microphone. After it passes, start the microphone, allow access and try the A12 correction described above.
4. End the session and press Ctrl+C in the terminal when done. Each Live connection has a three-minute limit. Reopening it can incur additional usage.

The relay uses the regional `gemini-3.8-live` model in `asia-south1`. It binds to loopback, checks the preview origin and session nonce, and connects only to the Google regional endpoint. The gcloud access token stays server-side. Microphone audio is forwarded to Google Cloud. Confirmed sample records use SQLite in `~/.rfp-survey-demo/` and remain separate from the public demo. This is a temporary personal preview. Do not expose the relay publicly or use production data.

To run the relay test offline with Node 24 and ws installed, run `node vertex-test.mjs`. It uses a mock local WebSocket endpoint. A passing test does not establish access to a Google Cloud project or promotional credit eligibility.

## Native audio on the public demo

Select Gemini Live and enter a session credential privately. The browser connects directly to Google. A compatible model, quota, microphone access and a secure context are required. Use a short-lived token when available. No shared credential is bundled. API usage can incur charges.

Ask “What does A12 require?” Say “I found one free port.” Correct it to two, wait for the readback, then say “Confirm survey.” Ask “What is next?” and “What is the bid impact?” To discard a pending change say “Cancel review.”

The microphone worklet produces 16 kHz PCM. Gemini generates native audio. The client uses the input transcript only to gate the exact save phrase on a later turn. Six functions read a requirement, review a count, save, cancel, find the next check and compute bid impact. A manual form uses the same write path. Connected speech verification is pending.

## Run locally

Use Node.js 24 from this directory. Run `node local.mjs`, then open http://127.0.0.1:8080. The local adapter uses demo.sqlite. The demo link opens the hosted recording. To run the repeatable test, run `npm install --no-save --package-lock=false linkedom@0.18.15` then `node checks.cjs`. The tests use a temporary in-memory database and require no API key.

## Implementation and limits

The hosted version uses a Worker route and D1. The route passes GET and POST requests to ledgerRequest in ledger.mjs. The local server uses the same handler with SQLite. The server validates the count, checks the last observed revision and persists the finding and work order in one row. A composite primary key prevents concurrent writers from silently replacing a revision. Repeating a count preserves the order. Passing a recheck closes the order. The bid matrix reads the newest revision per rack.

The anonymous workspace is identified by a random browser-held capability. The database stores its hash. Clearing site data loses access. This is a synthetic demo, with up to 200 revisions per workspace. Use sample data only. No customer document ingestion, external ITSM dispatch, production identity, commercial approval, Gemini Enterprise deployment or actual cloud provisioning is included.
