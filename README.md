# hag

Headless Claude agents use customer feedback, vendor fees and app telemetry to propose and test product changes. hag can ship them automatically and rolls them back if they miss their target within 24 hours.

![Wayfinder in hag: signal sources, product metrics and active bets](docs/wayfinder.png)

**Demo:** With Node.js 24+, run `npm ci && npm start` and open [Wayfinder](http://127.0.0.1:4310). It uses sample data and preset proposals. No API key needed.

**Claude:** Set `ANTHROPIC_API_KEY` and run `HAG_ENGINE=claude npm start` instead.
