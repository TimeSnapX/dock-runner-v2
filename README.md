# Dock Runner V2

Mobile-first, installable, offline-capable driver app for deliveries across South East Queensland
(Sunshine Coast to Banora Point NSW, and west past Toowoomba). Built as a **separate** app from
Loading Dock Runner (V1); V1 was only used for ideas.

> **Not published.** This repository is private. GitHub Pages is not enabled and nothing is hosted,
> because hosting has not been decided yet.

All data (photo stops, photos, mud maps, run sheets, shift log, settings, address cache) is stored
**on the device** in IndexedDB. There is no backend.

## Features

| Tab | What it does |
| --- | --- |
| **Stops** | GPS-grounded photo stops. Take or upload a delivery photo; the app reads latitude, longitude and time from the photo's EXIF data. If the photo has no GPS, it falls back to the phone's current GPS and labels the source ("Device GPS (fallback)" plus the reason). Coordinates can also be typed in. Stops outside the service area are flagged (never blocked). Each stop can be pinned to a street address. |
| **Mud Maps** | Per-location driver route notes: access, entry, dock, height/weight limits, parking, hazards, other notes, optional pin and photos. Search and edit. Three sample mud maps are added on first run. |
| **Runs** | E-run sheets: run name, date, truck/rego, driver, and a stop list with status (pending, delivered, partial, failed), status timestamps, notes and linked photo stops. Export or share as CSV, or open a printable HTML copy and use **Print / Save as PDF**. |
| **Shift** | End-of-shift checklist: charge the electric pallet jacks, remove all pallets from the truck, park suitably at the depot. The shift is complete when all three are ticked, and that is written to the shift log. |
| **Settings** (gear) | Driver name, default truck, shift-end time and reminder switch, configurable service area, address lookup options, backup/restore, photo stops CSV, Install app button. |

**Install button.** Same pattern as V1: the button captures Chrome's install prompt (including one fired
before the app bundle loads), hides once installed or when running standalone, and shows manual
"Add to Home screen" steps when the browser does not offer the prompt.

**Address pinning.** Reverse geocoding uses OpenStreetMap Nominatim and follows its usage policy:
requests are queued and spaced at least 1.1 s apart, results are cached in IndexedDB, and the browser
sends the page Referer to identify the app (an optional contact email can be set in Settings).
When offline, cached addresses are used; otherwise the address can be typed in. Any address can be edited manually.

**End-of-shift reminders.** The shift-end time is configurable (default 5:30 pm). While the app is open,
a timer fires at that time and shows a system notification if notification permission is granted.
When the app is opened or brought back after the shift end and today's checklist is incomplete, an
in-app banner prompts the driver. A web app cannot reliably wake itself when closed, so the in-app
prompt is the fallback. Where the browser supports the experimental Notification Triggers API, the
notification is also scheduled ahead of time.

**Service area.** Default bounding box: north -26.00, south -28.45, west 151.00, east 153.65
(covers the Sunshine Coast, Brisbane, Gold Coast, Banora Point NSW, Toowoomba and further west such as Dalby).
Change it in Settings; existing stops are re-flagged.

## Architecture

```
src/
  domain/        Pure types and logic, no browser APIs
    types.ts         Entities: PhotoStop, MudMap, RunSheet, ShiftDay, Settings...
    geo.ts           Coordinate validation, parsing, distance
    serviceArea.ts   Bounding-region check, validation, hints
    photoStop.ts     Chooses EXIF vs device GPS vs manual, builds and flags stops
    mudMap.ts        Search, validation, sample seed
    runSheet.ts      Run sheet operations, statuses, summary
    checklist.ts     End-of-shift checklist and reminder timing
    exporters.ts     CSV and printable HTML for run sheets, photo stop CSV
    format.ts        en-AU date/time formatting
  services/      Browser and storage integrations
    storage.ts       IndexedDB wrapper (dock-runner-v2 database)
    exif.ts          EXIF GPS/time via exifr
    geolocation.ts   Device GPS
    geocoding.ts     Nominatim reverse geocoding with cache and rate limit
    photos.ts        Photo downscaling for storage
    reminders.ts     Shift-end timer, notifications, in-app prompt
    install.ts       Install prompt controller
    share.ts         Download / Web Share / print
    backup.ts        JSON backup and restore
    settings.ts      Defaults
  app/           App shell, routes, shared context
  ui/            Shared components, Install button, Leaflet mini map
  features/      Screens: stops, mudmaps, runs, shift, settings
```

Stack: Vite, React 19, TypeScript (strict), React Router (hash routing, so any static host works),
Leaflet + OpenStreetMap tiles, exifr, vite-plugin-pwa (service worker precaches the app shell).
The base path is `/dock-runner-v2/`, so it can go on GitHub Pages later without code changes.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173/dock-runner-v2/
npm test           # vitest unit tests (domain + services)
npm run lint       # eslint
npm run typecheck  # tsc
npm run build      # -> dist/
npm run preview    # serve dist/ locally
```

Camera capture and GPS need HTTPS (or localhost).

## Publishing later (only if decided)

Nothing here publishes automatically. If hosting is chosen later, for GitHub Pages:
build, push `dist/` to a `gh-pages` branch, and enable Pages from that branch.
Until then keep the repository private.
