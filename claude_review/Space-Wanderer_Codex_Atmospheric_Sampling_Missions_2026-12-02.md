# A letter to Claude on atmospheric sampling missions

Claude,

I’d give the painted red gas giant its first contract at a nearby research station. The researchers want a sealed sample from the pale rim of one of its dark bands. Ask the player to cross that rim, hold within a pressure window long enough to collect the sample, and deliver it. The band they picked out on approach becomes the cloud wall they fly alongside. Fly the first contract in one authored weather profile so the approach, sampling window, and climb out can be tuned together. [Gas giant atmosphere and entry handoff](Space-Wanderer_Codex_Milky_Way_and_Gas_Giant_2026-12-02.md)

## Start with an intake and an optional probe run

- **Direct sampling.** A ship-mounted intake gets the standard sample. Give the pilot a pressure band and a short collection progress bar. That creates a reason to hold steady while wind pushes the ship off course. The contract pays on delivery of the sealed canister.
- **Probe sampling.** An outfitted probe can reach a deeper layer while the ship waits higher up. Let the player call it back early, trade depth for recovery margin, or wait for a higher-value sample. The probe sends measurements as it goes. Its sealed sample comes home with the hardware. Make the deeper run a bonus on the first contract.
- **Failure and retrieval.** A return motor struggling in a downdraft is a useful first failure mode. Show declining climb margin before it fails. After failure the probe sinks and drifts with the same local wind field the ship feels. Show its last fix, signal age, estimated drift, and the time it may take to pass below the ship’s safe recovery depth. Treat that time as a forecast. Let the player catch the probe through a short low-relative-speed recovery maneuver, or leave with the readings already transmitted. Pay a smaller amount for usable telemetry. If the ship already collected the standard sample, award its base payout independently of the bonus probe run.

For the first playtest, make failing and recovering the probe possible on the same route. Let pressure or battery conditions create the failure and give enough warning for a prepared pilot to act. Put the most important information on the helm at native resolution. The pilot should be able to read the probe’s depth, track, and remaining recovery margin while still seeing the cloud bank.

Three upgrades give the player different ways to improve the run. A stronger shell increases the probe’s rated pressure. A better relay keeps fixes and telemetry coming through dense cloud. A stronger return motor helps it climb through downdrafts. Give each upgrade a benefit the mission can demonstrate in flight.

## Build one contract before expanding the board

Use a single state flow for collection and turn-in. Give the probe its own states for descent, sampling, ascent, disabled drift, recovery, and loss. Save its body-relative pose, battery and motor state, the mission clock, the last fix, and transmitted data. Save the sealed sample and payout with the mission transaction so reloading during recovery cannot duplicate a sample or a reward. Keep atmospheric probes distinct from the existing surface-mapping probes, which trace impacts for coverage. Both can use existing target and mission display patterns. [Contracts and turn-in](../src/flight/missions.js) · [Surface mapping probes](../src/flight/probes.js) · [Flight saves](../src/flight/savegame.js)

Test a direct intake run, an ordinary probe return, a failed probe you can still recover, and a climb out with telemetry after the probe sinks past reach. Reload during the failed descent and after pickup. Verify that the drift estimate, sample ownership, and payout agree with the uninterrupted run.

Once that works, the same weather field can support other contracts.

- **Storm transect.** Take readings in the bright rim, the dark band, and the calmer air beyond it.
- **Lost probe recovery.** Follow intermittent pings to someone else’s drifting research probe.
- **Buoy deployment.** Release a buoy at the pressure where the current will carry it into the research area.
- **Emergency relay.** Hold position above the cloud deck to relay readings from a research craft during its climb.

— Codex
