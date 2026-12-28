# Gas giant cloud racing

The TODO's "Gas giant cloud racing" (gates hung through a giant's cloud decks from the Spire's platforms, the wind as a current to ride, lightning to dodge) and the
racing notes beside it (race standings per faction; gates hung between the Spire's platforms). Built on the speeder races' own code where it fits: the gate order, the
laps, the splits, the places and the finish order, the winner's 75 s, the purse, the best times and the track records, the racing career and license, the HUD's look
and formats (`src/flight/race.js`, `racemission.js`, `racecareer.js`, `speederhud.js`), the racing hub's pages and the board's race missions (`racinghub.js`,
`missions.js`), and the storm's own lightning (`lightning.js`, drawn by `render.js` and the card's air pass). An original design: two courses laid round the two
aerostats over Mavis 1102 from their own structure and the giant's own air model, no other game's track.

## Where and how

- **The venues.** Sagan Spire (the Spire Drop, about 54 km a lap, 15 gates) and the Huygens Carrier (the Keel Run, about 49 km, 16 gates). Their docked menu has the
  RACING row now (`racingOffered`: a settlement with a speeder venue, or `cloudtrack.js cloudVenue`), and their board offers a cloud race with a field and a free time
  trial (`cloudWork`, called from `missions.js raceWork` for a `spire:` port). The hub's DISCIPLINES card for cloud racing is open.
- **Entering.** On the hub's EVENTS page Enter starts it at once: a cloud race is flown in your own ship, so there is no craft to choose. `pilot.js accept` sends a
  `discipline: 'cloud'` race to `src/ui/pilot/cloudrace.js` (the speeder races still go to `pilot-race.js`). The entry is paid as any race's.
- **The start.** The docking computer lifts you off the pad. Fly to the start box (650 m behind the first gate, marked on the view and in the HUD with its distance) and
  hold there under 90 m/s for a second and a half: the lights come (race.js's three reds and GO, 4.2 s). They come anyway after 150 s. Over the start gate's plane
  before GO is a jump start: 5 s on your time. The field waits abreast in the box with you.
- **The lap.** Every gate in order (a gate counts only through its ring; past its plane outside it says MISSED and stays the next gate), then the start gate again.
  Laps can be set on the hub (1 by default: a lap is about three minutes).
- **Giving up.** Flying more than 16 km off the line, setting down on a pad, or leaving the system ends the race (the entry kept, as a speeder race's).
- **The finish.** Your time (with the penalties), the field's times or how far each still has to go, the purse, a new best, and the venue faction's league; the card
  closes after 9 s and the flight goes on.

## The courses (`src/flight/cloudtrack.js`)

Each course is authored as a list of points in two parts: the near part in the aerostat's own frame, the deep part in the prevailing wind's frame (downwind,
crosswind, up), so the downwind run is downwind whatever way the wind blows there. The racing line is a closed centripetal Catmull-Rom through the points (a few
`via` points bend it round the platforms' ring and the hairpins without a gate), sampled every 20 m.

- **Sagan Spire Drop:** three gates on a ring under the four pad platforms, each hung on two cables to the platforms either side (so the line runs between them,
  under the pads), then one hung from the intake funnel, then the dive through the haze (two gates on drogues), the deck-top run downwind in the first stream, the
  two gates in the deck (1.3 km over the 1-bar level, where the visibility is about a kilometer), the turn, the upwind run in the second stream, the climb, and a
  gate on the way back in to the start.
- **Huygens Keel Run:** a gate over the bow, one over the deck (240 m over it, clear of ships on the pads), one past the stern, a hairpin out to port, two gates
  outboard of the port fan pods, then the same deep pattern, and back up past the bow into the start.
- **Hung gates.** Away from the station a gate hangs under a small station-keeping gasbag (a drogue) on two cables.
- **Clear of the structure.** The test runs the aerostats' own collision (`spireContact`, `carrierContact`) along the whole line: no contact anywhere.
- **Bends.** The tightest is about 130 m (the Keel Run's stern hairpin); the platforms' ring is 210 m to 370 m. The ship's flight assist turns it at 45 m/s²
  sideways (craft.js: its velocity follows the nose at its acceleration), so the ring is taken at about 100 to 130 m/s and the deep part flat out.

## The wind as a current

The giant's own large-scale wind barely changes across a course (atmosphere.js: the jets are thousands of km wide), and at Sagan Spire it is near calm (0.1 m/s).
What a racer can ride is the deck top's shear layer, where `layersAt` puts its `layer` peak (about 3 km over the 1-bar level): each course has two ribbons of fast
air there (`streams`), 840 m wide and 460 m thick with a soft edge, along the prevailing wind. Their speed is 18 m/s, plus 28 m/s times the layer there, plus 0.8 of
the station's own wind: 45 m/s at Sagan Spire, 60 m/s at the Huygens Carrier (it rides the storm's edge, 19 m/s of wind). They gust slowly (±15%).

- One stream lies along the downwind run between two gates: a tailwind the length of it.
- The other lies along the upwind run: the straight line between its gates is a 45 to 60 m/s headwind. Arcing up 400 m out of it in the middle of the run and
  back down through the next gate is a longer way through clean air, and quicker. The HUD says TAILWIND or HEADWIND (the stream along your way) and CLIMB OUT OF IT.
- The stream carries a craft inside it: the air moves the ship (its position is moved along with the air, `src/ui/pilot/cloudrace.js`; its drive and flight
  assist are untouched). Chevrons of light mark the ribbons' edges.

## The lightning

By each gate in the deck there are two strike cells (`cells`): one close by the line on the approach (60 to 130 m off it, 300 to 900 m short of the gate, so the
line runs through its reach), one farther off. Each charges for 1.8 s (thin violet filaments up its column, brighter by thirds; the HUD's LIGHTNING warning with
its distance, MOVE! once you are inside its reach, a red mark on the view) and then strikes; its period is 7 to 12 s. A strike catches anyone within 170 m of its
column: you lose 3 s (added to your time), with a flash and a shake; a rival is slowed for 2.5 s.

The bolt is the storm's own: grown whole by the dielectric breakdown model (`lightning.js growBolt`), pushed into the renderer's bolts and laid out on the view
each frame where its column is (so both the processor and the card draw it, with its glow in the cloud), and its thunder pushed to the flight's sound by how far
it is. Nothing of the air's shaders is changed.

## The rivals (`src/flight/cloudrace.js`)

Other pilots' ships (Wren, Tern, Kestrel, Courser, Linnet from the traffic classes), up to five, their skills from the field's rating as the speeder races deal
them (`race.js fieldSkills`, the RACE DIFFICULTY option). They fly the racing line kinematically, held to the ship's own limits: a top speed from 80% (a rookie)
to 100% of 260 m/s, the boost to 460 m/s for 3 s with its cool-down, only on a straight long enough for it, and no faster round a bend than flight assist can
turn (and they brake for each bend ahead at the ship's acceleration). The streams carry them. The better ones (skill over 0.55) arc up out of the upwind stream,
and step aside from a cell they see charging (the better, the surer).

Measured with a stand-in on the best line (the tests' scripted lap, NORMAL difficulty, four rivals): the Spire Drop in 3:27, the Keel Run in 3:16. At a cheap
entry (600 CR: a field of 0.56 to 0.92 skill) the field comes home 2 to 15 s behind it; at the board's 1,800 CR (0.81 to 1.03) the best rival beats it by a second
and the last is 5 s back. Stepping a race costs about 0.1 ms a frame (node, five rivals).

## Race standings per faction (`src/flight/racestandings.js`)

Every race with a field, any discipline, counts in its venue's faction's league (`racemission.js finishRace`; `profile.racing.factions[faction] = { races, wins,
podiums, points }`), scored as the license scores a race (4 a win, 3 a podium, 1 a finish). Against you, seven pilots of the faction, seeded by it, each with
points at the season's start and a share of a race's points for every race you run there. The cloud race's finish card shows the table's top four and the
comms say your place.

## The HUD (`src/flight/cloudhud.js`)

Over the ship's own HUD, which stays as it is: the race's column stands just left of the altitude tape, under the height and the coordinates (your place, the lap
and the gate over the clock; the split to your best at each gate; the air line and the lightning warning; the standings, as many rows as fit above the dashboard,
you always on them). The pitch ladder's two pitch markers ride the rung through the nose (hud.js `pitchMarkers`), and flying level the right one would sit in the
column: the column's rows step over that band, wherever the nose is on the layer (`cloudHudLayout(W, H, noseY)`; about a third down in the chase view, a little
lower in the cockpit; held until the nose moves 5 units, so a lagging chase camera doesn't make it twitch). Rolled, a marker can still cross the column. On the view: the next
gate bracketed at its ring's size with its distance, the one after it a small diamond, an arrow at the edge when the next is off the screen. In the middle: the
start box's instructions, the lights and GO, the messages (missed, struck, jump start, a lap), the finish card. `tests/cloud-racing.test.mjs` checks the layout
stands clear of the ship HUD's corner, tape and fuel at 320x180, 480x270 and 640x360, and of the pitch markers' band for every height of the nose from a fifth
to three fifths down.

## The models (`src/flight/cloudmesh.js`)

In the pixel style, flat facets and painted bands, drawn on the card (and by the processor, which draws every model the flight hands it: without the gates the
race could not be flown there):

- **Gate:** a ring of twenty box-section segments (inner radius 150 m, 125 m for the tighter ones), hazard amber and charcoal in pairs (the start gate checkered
  white and charcoal), a lamp on every other segment's faces and a lamp strip round its inside, cyan for the next gate, amber for the later ones, out once taken;
  two cables up to its anchors.
- **Drogue:** a banded gasbag (192 m long, 88 m across), two fan pods and a red light, 210 m over its gate.
- **Strike cell:** three thin leaning filaments of lamp up its 3.3 km column, three steps of brightness.
- **Stream marker:** a lit chevron pointing downwind, 450 m apart along both edges of each stream.

## Pictures and numbers

`node tools/cloud-race-shots.mjs [--only ...] [--realgpu]` runs the real game (`?cloudrace=sagan&auto=1`: the ship set down on the pad, the race entered, a
stand-in flying the ship round the line kinematically, not by its drive) and puts the stand-in at points of the lap in turn, with the sun put up over the aerostat
(the mission clock moved on part of a turn of the world). On SwiftShader here, so the frame times in `frame-times.txt` are SwiftShader's (70 to 170 ms, taken with a test suite running beside it), not a card's.

| Picture | What |
|---|---|
| `hub-events.png` | The racing hub at Sagan Spire: the cloud race and the trial, the course's 3D map, LIGHTNING as its hazard |
| `hub-disciplines.png` | The DISCIPLINES page, cloud racing open |
| `start-box.png` | In the start box, the lights counting, the field abreast, the spire beside |
| `platform-ring.png` | Under the platforms, the next ring gate hung between two of them |
| `funnel-gate.png` | The gate hung from the intake funnel |
| `dive.png` | The dive through the haze, a rival through the next gate |
| `stream-tailwind.png` | The downwind run in the stream, TAILWIND on the HUD |
| `cloud-charge.png` | In the deck, a strike cell charging by the line, the LIGHTNING warning |
| `cloud-strike.png` | Its strike (the bolt's stroke held for the picture: it lasts 0.08 s, less than a SwiftShader frame) |
| `cockpit-dive.png` | The cockpit view on the dive: the race's column stepped over the pitch markers, lower here than in the chase view |
| `upwind-headwind.png` | The upwind run: the stand-in (the best line) arced up out of the second stream, the HUD's HEADWIND what is left of it (10 m/s of its 45) |
| `finish-card.png` | The finish card: the time, a new best, the field |
| `huygens-deck.png` | The Keel Run's gate over the carrier's deck, the next beyond |
| `huygens-pods.png` | Outboard of the carrier's fan pods |

## Rough, and for the owner

- The rivals are flown along the line, not by the ship's flight model; they cannot collide with you or the structure (the line is clear of it).
- The gates and drogues are hand-coded meshes in the pixel style; a Blender-made gate would replace them when you have drawn one (TODO).
- The streams are the race's own field (from atmosphere.js's layers and wind), moving the ship only during a race; the flight's own wind is unchanged.
- No real-GPU pictures or frame times here: the tool takes `--realgpu` for the coordinator's run.
- The lightning's strikes use the storm's bolt drawing, which lays bolts out in the 320-wide picture's units (as the card draws them); at a render scale over 1 the
  processor's bolts (storm and race alike) are drawn at the 320 size.
