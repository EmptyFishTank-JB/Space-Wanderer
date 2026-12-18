# Side thrusters on the Talon, the Outrigger, the Eleven and the Pill

Each now has four, as the tile and the saucer do: `ship.sideJets` (side_fl, side_fr, side_rl, side_rr, with `firesWhen`), parts `side_thruster_*` in both levels of detail, material `side_glow` with its `lit` color.

**One change the game needs:** `src/vehicles/boarding.js` only steps and draws side jets for a craft that has a boarding file (`newBoard` gives no `sj` without one, `stepBoard` returns before the jets, and `hullRigOf` returns null). These four have no boarding yet, so their jets stay dark until the jets are run for any craft with `sideJets`.
