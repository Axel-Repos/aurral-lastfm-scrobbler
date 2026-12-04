# Last.fm Scrobbler for Aurral

A plugin for [Aurral](https://github.com/lklynet/aurral). It sends one Aurral user's plays to their Last.fm account. Failed sends are queued and retried hourly.

| Plugin | What it does |
| --- | --- |
| [Last.fm Scrobbler](lastfm-scrobbler) | Scrobbles one Aurral user's plays to Last.fm. |

## Install

Needs an Aurral with plugins, currently nightly.

1. In **Settings > Plugins**, paste `https://github.com/Axel-Repos/aurral-lastfm-scrobbler` under **Install from a link** and select **Check**.
2. Choose Last.fm Scrobbler and install it.
3. Open it, fill in its settings, and turn it on.

You need a Last.fm API key and shared secret from last.fm/api. Setup details are in [lastfm-scrobbler/README.md](lastfm-scrobbler/README.md).
