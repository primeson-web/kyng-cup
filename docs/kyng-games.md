# KYNG games and player level

Short organiser-run sessions (mixes) next to tournaments. Partners may change every match.

- `/admin/games/`: an approved organiser creates a game, copies its link, adds guests,
  records matches and confirms player levels.
- `/game/?code=…`: anyone with the link sees the game and the number of places taken.
  Signing in is needed to join and to see the line-up (first name and last initial).
- `/profile/`: "My level" and "My games". Games have their own statistics. They do not
  change tournament history, achievements or the season ranking.

Rules:

- Join order decides places. Players beyond the capacity wait and move up when someone leaves.
- Players can join until three hours after the start and leave until the start, while sign-up is open.
- A player with recorded matches cannot be removed until those matches are deleted.
- A guest has no account, so their matches do not appear in any profile.
- Level is Beginner or Advanced. The player sets it; an organiser confirms it. Changing the
  level removes the confirmation. APN and the APU profile link are typed in by the player.
  Nothing is fetched from padel-austria.at.
- Google blocks sign-in inside the Instagram and Facebook browsers, so the page asks
  the player to open the link in a normal browser.

All data lives in `player_private` and is reached only through the functions in
`supabase/migrations/20261223170000_kyng_games_and_levels.sql`. Apply that migration before
publishing the site. It adds tables and functions and changes no existing ones.

Checks: `node --experimental-strip-types --test tests/kyng-games*.test.mjs`.
