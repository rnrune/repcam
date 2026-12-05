# Øvelsesliste (v8.55)

Kilde: `Store.EX` i `store.js` (id, name, icon, cat, counted). Navn per språk: `n.<id>` i `i18n.js` (nb er fasit; nb-navnet i i18n og Store.EX må være likt, testes i test-v855.js).

**ID-er er faste** (historikk, kg per øvelse, fasit). Endre bare visningsnavn, aldri id. Ny øvelse = ny id + linje i Store.EX + `n.<id>` i alle språk (test-store.js sjekker nøkler).

**Navneregel (nb):** norsk bokmål, bare første bokstav stor (unntatt EZ og V), engelske lånord med bindestrek og flertall (Pull-ups, Chin-ups, Push-ups, Sit-ups, V-situps, Step-ups), norske sammensetninger i ett ord (Benkpress, Frontknebøy, Tåhev), utstyr/variant først i navnet når det skiller øvelser (EZ-curl, Goblet-knebøy, Sumo-markløft, Sittende roing).

**Kategorier:** overkropp, bein, core. Valgskjermen viser dem som lukkede grupper, alfabetisk (localeCompare) i hver, med søk (deler av navn, store/små, æøå/aa/oe) og «Mest brukt» (6: sist valgte først, så flest sett i historikken, uavgjort → sist brukt).

**counted:** true = har tellemodell (Reps.IDS). false = kan velges i læremodus (fasit) og logges i vanlig modus via «Legg inn sett»; telles ikke automatisk. Hold-øvelser (planke) er utelatt: de passer ikke reps-flyten.
