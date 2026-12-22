# Contractor Data Dashboard

**Status: in development.** Sign-in, filters, map, map printing, totals and charts are written.
Tables and CSV export are still to come.

## Purpose

A web app for Horizons Regional Council staff to explore pest control work recorded by contractors.
It has two tabs, Biosecurity Pest Plants and Biodiversity, and will replace the Contractor Data
Collective Effort app in ArcGIS Experience Builder.

## Owner

- **Data owners:** Biosecurity Pest Plants and Biodiversity teams, Horizons Regional Council
- **Maintainer:** Biodata Information Advisor, Horizons Regional Council

## Data handling

- This repo is public and must never hold contractor records, site names, locations or notes.
- The page is empty until someone signs in to ArcGIS Online. It then reads the records live and keeps
  them only in that browser tab.
- Who can see the records is controlled by how the layers are shared in ArcGIS Online, not by this page.
- The sign-in client ID in `docs/index.html` is not a secret. Never add passwords, tokens or keys.

## Environment

A current web browser and a Horizons ArcGIS Online account. There is nothing to install and no Python.
The page loads ArcGIS Maps SDK for JavaScript 4.30 and Chart.js 4.4.0 from the web.

## Setup

1. In ArcGIS Online, create a Developer credentials item. Set its redirect URL to the page address below.
2. Put its client ID in `APP_ID`, near the top of the script in `docs/index.html`.
3. Share the contractor data layers with the staff who should see them.

## Deployment

GitHub Pages publishes the `docs` folder of the `main` branch. Anything pushed to `main` goes live at
https://horizonsrc.github.io/contractor-data-dashboard/ shortly afterwards.

When `docs/rules.js` changes, raise the number in `rules.js?v=` in `docs/index.html`. Otherwise browsers
can pair the new page with an old saved copy of the rules.

If that address changes, update the redirect URL on the Developer credentials item.

## Tests

None yet. The counting rules are in their own file, `docs/rules.js`, so they can be tested separately.

## Repo layout

```
docs/                          the published web page
  index.html                   page, sign-in, filters, map, printing and charts
  rules.js                     tidying, counting and filter rules
  bios_species_lookup.json     species codes and names
  hrc-map-logo.png             Horizons logo for the printed map
CHANGELOG.md
README.md
```

## Scripts

None. The app has no scheduled jobs: records are read when someone opens the page.
