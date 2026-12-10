# KYNG SMASH v2 — Rally challenge
Run a static HTTP server from the repo root, e.g. `python3 -m http.server 8080 --directory public`, then open `http://localhost:8080/challenge/`. No database, dependencies or 3D assets. Run the isolated tests with `node --test tests/kyng-smash.test.mjs`.

## Rules
30-second round after a three-second countdown. Release an upward swipe from your half when the incoming ball crosses the hit line. Timing windows narrow across Warm Up, Rally, Pressure and KYNG MODE. Good shots have deterministic angle deviation and reduced speed; Perfect shots earn +100 on a successful target hit. Static 50-point target, moving 100/200-point targets, and rotating gold (+350 base), double (100 base, activates 5 s boost), danger (-200). Center accuracy +100, wall bounces +150 each up to two, combo multiplier increases every three hits up to ×5. KYNG MODE and double boost each give ×2, but do not stack. Misses reset combo. Feed/target sequences use a fixed seed and a fixed timeline independent of score. Best score stored locally under kyng-smash-v2-best (not authoritative). No shared leaderboard yet.

## Renderer contract (Claude / Three.js)
Engine exports Game, WIDTH, HEIGHT, DURATION. Court coordinates x right, y down, 320×480. Call step(seconds) once per render frame and shoot(dx,dy) on gesture release, with displacement in court units. Read ball.state (incoming/outgoing), ball.x/y, timing (error, perfect, good, quality in ticks), serve (contact timing parameters), targets, score, combo, multiplier, stage, king, boost and time. preview(dx,dy) returns a short direction indicator only; never expose the actual predicted impact. drainEvents() yields serve, strike, hit, miss and king events. Renderer must not mutate engine state or adjust scoring; visual height may be cosmetic. Keep UI clock, rules and gameplay input synchronized with engine.

## Verification
20 isolated simulation cases cover timing, expiry, collisions/scoring, multipliers, determinism, difficulty, and full round score differentiation. Browser and deployment acceptance on physical devices still required. Balancing is provisional; initial simulations are not a human playtest.
