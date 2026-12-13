# Time and propagation model

## Coordinate axis

The engine stores simulation timestamps and durations as integer microseconds. Time zero has the label `2026-12-12T00:00:00.000Z`. This synthetic epoch fixes the initial phases and clocks. The model has no mapping to UTC, TAI or UTC leap seconds. All settlements share the same model coordinate time. The engine omits relativistic transformations and the proper times of physical clocks. See the [BIPM FAQ on Moon time](https://www.bipm.org/documents/d/guest/faq-moon-time).

A physical second in a scenario is one million simulation microseconds. Each local clock divides a full civil day or sol into 24 local hours. Their lengths in physical seconds depend on the world profile.

## Default cycles

| World | Display cycle | Solar cycle | Seasonal cycle |
| --- | --- | --- | --- |
| Earth | Civil day of 86,400 s | 86,400 s | 365.2425 Earth days |
| Moon | Civil day of 86,400 s | 29.53059 Earth days | 365.2425 Earth days |
| Mars | Mean solar sol of 88,775.244 s | 88,775.244 s | 686.9725 Earth days |

Earth and Moon start with zero civil offset and zero longitude. Mars uses 137.4° east. Longitude shifts the mean-solar clock and the corresponding solar phase eastward, with offsets rounded once to integer microseconds. Seasonal phase advances uniformly from zero and repeats after the configured cycle. Local minute recurrence uses integer arithmetic to find the first representable tick of the boundary on each day or sol.

The Moon's 24-hour civil clock is a scenario policy. Its solar phase follows a separate mean cycle. The Earth seasonal cycle is a fixed calendar-like mean shared with the Moon. The Mars seasonal phase is a synthetic fraction of its configured year. The model omits the solar longitude and solar-time corrections calculated by Mars24. See [NASA's Moon FAQ](https://science.nasa.gov/moon/top-moon-questions/), the [NASA GISS Mars24 technical notes](https://www.giss.nasa.gov/tools/mars24/help/notes.html) and the [Mars24 algorithm](https://www.giss.nasa.gov/tools/mars24/help/algorithm.html).

## Fixed and orbital delays

Fixed mode uses these symmetric one-way delays by default.

| Route | Delay |
| --- | ---: |
| Earth ↔ Moon | 1.3 s |
| Earth ↔ Mars | 600 s |
| Mars ↔ Moon | 600 s |

Orbital mode uses uniform circular, coplanar paths with these configuration values.

| Body | Radius | Period in Earth days | Initial phase |
| --- | --- | ---: | ---: |
| Earth, Sun-relative | 1 AU | 365.256363004 | 0 rad |
| Mars, Sun-relative | 1.523679 AU | 686.98 | 1.2 rad |
| Moon, Earth-relative | 384,400,000 m | 27.321661 | 0.5 rad |

The Moon's position adds its Earth-relative position to Earth's. At launch the engine samples both endpoints at the same coordinate time, divides their separation by 299,792,458 m/s and rounds the delay up to an integer microsecond. One AU is 149,597,870,700 m. The orbital periods and initial phases above are fixed model inputs. They are distinct from the seasonal cycle lengths. See [JPL astronomical parameters](https://ssd.jpl.nasa.gov/astro_par.html) and the [NASA Mars fact sheet](https://nssdc.gsfc.nasa.gov/planetary/factsheet/marsfact.html).

The approximation omits orbital eccentricity, inclination, real ephemerides and motion during signal flight. Integer storage gives exact event timestamps for the computed delays. The orbital geometry uses floating-point arithmetic, and its precision does not represent astronomical accuracy.

## Communication scope

The model gives messages a launch time, a delay and a delivery event. Scenario commands control outages. Settlements learn remote observations when the simulated messages arrive. The engine implements neither a physical clock synchronization protocol nor a delay-tolerant networking transport such as [Bundle Protocol v7](https://datatracker.ietf.org/doc/html/rfc9171).

## Browser playback and pause

Playback advances through bounded event batches so the interface remains responsive. If a tab has been suspended, pausing freezes the simulation at the displayed time and discards any remaining catch-up. Resuming starts from that state; it does not finish an invisible backlog. The simulation engine itself still processes every event when explicitly advanced to a requested timestamp.
