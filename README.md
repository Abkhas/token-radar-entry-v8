# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Abkhas/token-radar-entry-v8/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Abkhas/token-radar-entry-v8/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar is a dashboard that scores newly launched tokens and shows which ones are worth watching — per-token odds and value estimates, plus a per-protocol arithmetic trail for every row so each number can be checked.

## Run it

Build the board from a snapshot, then serve the dashboard:

```sh
node main.ts --input snapshot.json --output out
```

Then open `out/dashboard/index.html` in a browser (or serve `out/dashboard/` with any static server).

Built for the make.fun token-radar-01 bounty.
