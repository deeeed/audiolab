# Recording our own conversations

Some speaker models list AMI, VoxConverse and LibriSpeech in their training data. New recordings are the only fair test for them.

**Goal:** about 2 hours, in 12 conversations of 10 minutes.

| Conversations | Speakers | Place |
|---|---|---|
| 4 | 2 | Quiet room |
| 4 | 3 or 4 | Quiet room, then a café |
| 2 | 5 or 6 | Meeting room |
| 2 | 2 | Phone on speaker, or walking |

## Who and what
- Adults only. Each person signs the consent text below before recording.
- No work meetings. Nothing about employers, clients, health, or people who aren't there.
- No full names, addresses, phone numbers or account details. Use first names that aren't your own.
- Suggested topics: films, food, travel plans, how to fix something, a board game.
- No music or TV in the background.

## Recording
1. Put one phone in the middle of the table and record with the AudioLab playground at 16 kHz, mono, WAV.
2. If you can, give each person their own phone as a second recorder. It makes the speaker labels much faster to check.
3. Start each recording by having everyone count to three, one after the other.
4. Talk normally. Interruptions are useful.

## Consent text
> I am 18 or older. I agree to be recorded for a public audio benchmark. The recording and its transcript will be published under the Creative Commons Attribution 4.0 licence (CC BY 4.0). Anyone may download, share and reuse them, including for commercial use and to train software. My name will not be published, but my voice may be recognised. I can ask for my recording to be removed until it is published. After that, existing copies can't be recalled.
>
> Name, date, signature

Keep signed forms outside this repository. This text has not been checked by a lawyer.

## After recording
1. Listen to each recording and cut anything that breaks the rules.
2. Write the words and speaker turns by hand, then have a second person check them.
3. Add the clips to `dataset_manifest.json` with checksums, and change the slice to `ready`.
