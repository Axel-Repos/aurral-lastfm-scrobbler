Last.fm Scrobbler 1.0.0

Sends one Aurral user's plays to Last.fm. Installed off. Nothing is sent until you turn it on and fill the settings.

Setup: create a Last.fm API account at last.fm/api to get an API key and shared secret. Enter your Aurral username, the key and the secret. For the session, either paste a session key, or enter your Last.fm username and password and press Test once. Test signs in, saves the session inside the plugin folder, and sends no scrobble. Then clear the username and password fields.

Behavior: plays by other Aurral users are ignored. Tracks under 30 seconds are skipped. Failed sends are queued (up to 500) and retried hourly. Duplicates of the same play are dropped.
Limits: Aurral decides when a play counts. Last.fm rejects plays older than 14 days. Not tested against the real Last.fm service, only against a local stand-in.
