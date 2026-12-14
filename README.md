# Newrun Lift 9.2 – manuell logging

Ingen kamera, ingen telling, ingen klipp. Velg øvelse → juster kg/reps (appen husker forrige gang) → **ett trykk** lagrer settet. «Avslutt økt» (to trykk) sender økta til Strava, uendret fra 8.x.

## Flyt
- Åpner rett på «Hva skal du løfte?»: de seks mest brukte øvelsene som store knapper, med «Sist: 8 reps × 80 kg». «Alle øvelser» åpner søk og full liste.
- Valgt øvelse: kg (steg 2,5) og reps er forhåndsutfylt fra siste sett i øvelsen. Stor «Lagre sett N»-knapp nederst. Bekreftelse øverst med «Angre». Bytt øvelse med chips øverst.
- Økta starter når første øvelse velges og avsluttes med «Avslutt økt», eller av seg selv etter 30 min uten trykk (sluttid = siste trykk).
- Historikk (rediger/slett/legg til sett, Strava-status) og Profil (språk, tema, Strava, eksport) som før.

- 9.1: «Neste øvelse» på loggskjermen kvitterer øvelsen som ferdig (hake) og åpner velgeren med forslag til neste øvelse fra rekkefølgen i historikken. Lagrer aldri et sett; uten sett bytter den bare.
- 9.2: (1) **Endre rekkefølge** i Historikk: ▲/▼ per øvelse flytter hele blokka med alle settene; rekkefølgen lagres ved å fordele økta sine eksisterende tidsstempler på nytt, så Strava (beskrivelse og treningsfil) får samme rekkefølge. (2) **Supersett**: velg 2+ øvelser i velgeren; appen bytter automatisk til neste øvelse etter hvert lagret sett (A→B→A→B…) til «Neste øvelse» eller «Avslutt økt»; settene får feltet `ss` (gruppe-id) og ligger som én blokk i Historikk. (3) **Forslag** til neste øvelse: 1) det som kom etter øvelsen i siste tidligere økt, 2) det som oftest kom etter, 3) mest brukt; ferdige øvelser hoppes over og begrunnelsen vises. Ingen skjemaendring (schema '9') – ingen migrering.

## Filer
- logg.js – loggelogikk uten DOM (mest brukt, forhåndsutfylling, lagre, angre).
- migrate.js – trygg engangsmigrering fra 8.x (sikkerhetskopi i repcam.bak858, bare kjente kamera-nøkler ryddes, historikk/Strava røres aldri).
- store.js, strava.js, strava-config.js, wake.js – uendret fra 8.58.
- app.js, index.html, style.css, i18n.js – nytt/beskåret grensesnitt.
- worker/ – Strava-tokenveksling (feedback-/Dropbox-rutene er fjernet fra kildekoden).

## Verifisering
node verify.js           # syntaks, statiske sjekker, enhetstester (store, strava, logg, migrering, Strava-fasit)
node verify.js --e2e     # + Playwright (iPhone 13 stående), skjermbilder i SHOTS (standard /workspace/newrun-v9-shots)

tests/fixtures/ls-858.json er et syntetisk localStorage-bilde slik 8.58 lagret det (lages av make-ls-858.js); strava-golden.json er fasit generert fra 8.58-koden (main).
Cache: ingen service worker; alle filer har ?v=9.2 i index.html (øk ved hver endring).
