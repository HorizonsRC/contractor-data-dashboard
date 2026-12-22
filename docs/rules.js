/*
  rules.js: tidying and counting rules for the Contractor Data dashboard.

  Plain calculations only. Nothing here touches the page, the map or ArcGIS Online, so the
  numbers can be checked on their own. Used by index.html as window.Rules.

  Rules.bios = Biosecurity Pest Plants      Rules.biod = Biodiversity
  Each one has:
    fields            the fields to ask each layer for
    prepare(raw)      tidies the raw records once, after loading
    options(data)     choices for the filter lists
    match(r, f, skip) does record r pass the filters f? (skip = { year: true } ignores the year)
    where(data, f)    the same filters as a map filter for each layer: { layer: { sql, count } }
    summarise(data,f) every total and chart figure for the filters f

  Do not put records, site names or locations in this file: this repo is public.
*/
(function (root) {
  "use strict";

  // ── Shared helpers ────────────────────────────────────────────────────────
  const isBlank = v => v == null || v === "";
  const round2  = n => Math.round(n * 100) / 100;
  const sum     = (rows, get) => rows.reduce((s, r) => s + (Number(get(r)) || 0), 0);
  const byText  = (a, b) => String(a).localeCompare(String(b));
  const unique  = values => [...new Set(values.filter(v => !isBlank(v)))].sort(byText);
  const countOf = values => new Set(values.filter(v => !isBlank(v))).size;
  const asOptions = values => values.map(v => ({ value: String(v), text: String(v) }));

  // First usable number or text among several possible field names.
  const num = (r, keys) => {
    for (const k of keys) if (k in r && !isBlank(r[k])) { const n = Number(r[k]); if (isFinite(n)) return n; }
    return 0;
  };
  const str = (r, keys) => {
    for (const k of keys) if (k in r && !isBlank(r[k])) return String(r[k]);
    return "";
  };

  // Copy of a record with spaces trimmed off its text values.
  const trimmed = r => {
    const out = {};
    for (const k in r) out[k] = typeof r[k] === "string" ? r[k].trim() : r[k];
    return out;
  };

  // Contractor names that differ only in capitals or spacing count as one: the most common spelling wins.
  const nameKey = s => String(s).trim().toLowerCase().replace(/\s+/g, " ");
  function setContractors(rows) {
    const counts = {};
    for (const r of rows) {
      if (isBlank(r.Cont_name)) continue;
      const c = counts[nameKey(r.Cont_name)] ||= {};
      c[r.Cont_name] = (c[r.Cont_name] || 0) + 1;
    }
    const best = {};
    for (const k in counts) best[k] = Object.keys(counts[k]).sort((a, b) => counts[k][b] - counts[k][a])[0];
    for (const r of rows) r.Contractor = isBlank(r.Cont_name) ? "" : best[nameKey(r.Cont_name)];
  }

  // Totals per group, split by a second field, biggest group first. For stacked bars.
  function stacked(rows, groupOf, splitOf, valueOf, splits, round) {
    const tot = {}, cell = {};
    for (const r of rows) {
      const g = groupOf(r), s = splitOf(r), v = Number(valueOf(r)) || 0;
      if (isBlank(g)) continue;
      tot[g] = (tot[g] || 0) + v;
      if (!splits.includes(s)) continue;
      (cell[g] ||= {})[s] = (cell[g][s] || 0) + v;
    }
    const labels = Object.keys(tot).sort((a, b) => tot[b] - tot[a]);
    return { labels, series: splits.map(s => ({ name: s, values: labels.map(g => round(cell[g]?.[s] || 0)) })) };
  }

  // One value per year. A year with no records gives a gap in the line, not a zero.
  const perYear = (rows, years, valueOf) => years.map(y => {
    const inYear = rows.filter(r => r.FinYr === y);
    return inYear.length ? valueOf(inYear) : null;
  });

  // Map filter for one layer, built from the values actually stored in the records each filter picks.
  // Spelling variants and old year formats are therefore covered, and the map can't drift from the
  // charts. cols = the field each filter uses in this layer; always = filters to apply even when not set.
  function layerFilter(recs, cols, match, f, always, special) {
    const parts = [];
    for (const key of new Set([...always, ...Object.keys(f).filter(k => f[k])])) {
      const own = special?.(key);
      if (own) { parts.push(own); continue; }
      const picked = recs.filter(r => match(r, { [key]: f[key] }));
      if (!cols[key]) { if (!picked.length) parts.push("1=0"); continue; }   // this layer doesn't record it
      parts.push(inList(cols[key], picked.map(r => r.src[cols[key]])));
    }
    return { sql: parts.join(" AND ") || "1=1", count: recs.filter(r => match(r, f)).length };
  }
  function inList(field, values) {
    const list = [...new Set(values.filter(v => v != null))].map(v => typeof v === "number" ? v : "'" + String(v).replace(/'/g, "''") + "'");
    return list.length ? `${field} IN (${list.join(",")})` : "1=0";
  }

  const AGE_LABELS = ["Adult (A)", "Juvenile (J)", "Seedling (S)"];
  const AGE_OPTIONS = [{ value: "A", text: "Adult" }, { value: "J", text: "Juvenile" }, { value: "S", text: "Seedling" }];
  const ageCode = v => String(v || "").trim().toUpperCase();

  // ── Biosecurity Pest Plants ───────────────────────────────────────────────
  // RPMP species lists by code. A species not listed here is counted under "Other".
  const PC_MAPPED   = new Set(["BAP","BSD","CON","DBY","DMP","EBT","GWO","MPT","MTP","OMB","SCP"]);
  const PC_UNMAPPED = new Set(["AUS","BBY","EGS","EGE","FHT","GOR","HWT","LAG","MPB","NTH","RSG","SCB","SSB","SYB","TUT","VTL","YBG","RAG"]);
  const ERAD        = new Set(["AFG","ALW","ARH","BPF","CBS","CHR","CPS","CAL","CSB","HBA","KNW","NAS","MFG","PLS","QPL","RCY","SNT","SPT","WNS"]);
  const PROGRAMMES  = ["Eradication", "Progressive Containment"];

  // Feilding is a legacy operating area whose sites now fall under PalmNth.
  const AREA_ALIAS = { "Feilding": "PalmNth" };
  // Contractor misspellings that the capitals-and-spacing merge can't catch.
  const CONT_ALIAS = { "rangitikei helicoptors": "Rangitikei Helicopters", "tararua heliwork": "Tararua Heliworks" };

  // Field names vary between layers, so each value has a list of names to look for.
  const F = {
    code:     ["SpeciesID","specieID","SpeciesCode","Species_ID","SpeciesId","Species","species"],
    size:     ["Size_of_in","Size_of_In","size_of_in","PlantsControlled","plantsControlled","Count"],
    adult:    ["adultCount","AdultCount","adult_count"],
    juvenile: ["juvenileCount","JuvenileCount","juvenile_count"],
    seedling: ["seedlingCount","SeedlingCount","seedling_count"],
    sqm:      ["Size_sqm","Size_Sqm","size_sqm","SizeSqm"],
    age:      ["Age_class","AgeClass","age_class"],
    project:  ["projectType","ProjectType","projecttype","Project_Type"],
    activity: ["activityType","ActivityType","activity_type"],
    cont:     ["Cont_name","ContractorName","Contractor_Name","cont_name","operatorName"],
    site:     ["BaseSiteID","baseSiteID","SiteID","siteID","Site_ID"],
    area:     ["operatingArea","OperatingArea","operatingarea","Operating_Area"],
    year:     ["FinYr","FinYear"],
    km:       ["Length_Km","Length_km","LengthKm","Distance_Km","Length__Km"],
    length:   ["Shape__Length","Shape_Length","SHAPE_Length","Shape__length"],
    shape:    ["Shape__Area","Shape_Area","SHAPE_Area","Shape__area"]
  };
  const BIOS_FIELDS = Object.values(F).flat();
  const BIOS_GEOM = { ground_points: "point", ground_lines: "line", aerial_points: "point", aerial_lines: "line", aerial_polygons: "polygon" };

  // "2023/2024" → "23-24"
  function finYear(s) {
    s = String(s || "").trim();
    const m = s.match(/^(\d{4})\/(\d{4})$/);
    return m ? m[1].slice(2) + "-" + m[2].slice(2) : s;
  }
  // Mapped and Unmapped Progressive Containment are one programme. Anything else is out of scope.
  function programmeOf(projectType) {
    if (/^Eradication/i.test(projectType)) return "Eradication";
    if (/^Progressive Containment/i.test(projectType)) return "Progressive Containment";
    return null;
  }
  // Site without its species prefix: "ABC-2-256" → "2-256", so one site with two species counts once.
  function physicalSite(baseSite) {
    const p = baseSite.split("-");
    return p.length >= 3 && /^\d+$/.test(p[1]) ? p[1] + "-" + p[2] : baseSite;
  }
  const speciesClass = code =>
    PC_UNMAPPED.has(code) ? "Other" : PC_MAPPED.has(code) ? "PC-Mapped" : ERAD.has(code) ? "Eradication" : "Other";

  // raw = { ground_points: [...], ground_lines: [...], ... }, lookup = { code: species name }
  function prepareBios(raw, lookup) {
    let recs = [];
    const cols = {};   // the field each filter uses, per layer
    for (const bucket in BIOS_GEOM) {
      const rows = (raw[bucket] || []).map(trimmed), geom = BIOS_GEOM[bucket];
      const codeField = F.code.find(k => rows.some(r => k in r));
      const col = names => names.find(k => rows.some(r => k in r));
      cols[bucket] = { year: col(F.year), contractor: col(F.cont), area: col(F.area), species: codeField, programme: col(F.project),
                       baseSite: col(["BaseSiteID", "baseSiteID"]), activity: col(F.activity), age: geom === "point" ? col(F.age) : undefined,
                       A: col(F.adult), J: col(F.juvenile), S: col(F.seedling) };
      for (const [i, r] of rows.entries()) {
        const code = isBlank(r[codeField]) ? "" : String(r[codeField]);
        const contractor = str(r, F.cont);
        const out = {
          bucket, geom, oid: r.OBJECTID, src: raw[bucket][i],
          Programme: programmeOf(str(r, F.project).trim()),
          FinYr: finYear(str(r, F.year)),
          Area: AREA_ALIAS[str(r, F.area)] || str(r, F.area),
          Cont_name: CONT_ALIAS[nameKey(contractor)] || contractor,
          BaseSiteID: str(r, ["BaseSiteID", "baseSiteID"]),
          Site: physicalSite(str(r, F.site)),
          SpeciesID: code,
          Species: code ? lookup[code] || code : "",
          Age: ageCode(str(r, F.age)),
          plants: geom === "point" ? num(r, F.size) : 0,
          ages: null,
          sqm: geom === "point" ? num(r, F.sqm) : geom === "polygon" ? num(r, F.shape) : 0,
          km: 0
        };
        // Aerial points hold adult/juvenile/seedling counts instead of one count. Surveys record
        // plants seen, not controlled, and are usually counted again at the later control run.
        if (geom === "point" && !/^survey$/i.test(str(r, F.activity).trim())) {
          const ages = { A: num(r, F.adult), J: num(r, F.juvenile), S: num(r, F.seedling) }, total = ages.A + ages.J + ages.S;
          if (total > 0) { out.ages = ages; if (!out.plants) out.plants = total; }
        }
        // Recorded length if there is one, otherwise the line's own length (the service is in metres).
        if (geom === "line") { const km = num(r, F.km); out.km = km > 0 ? km : Math.max(0, num(r, F.length)) / 1000; }
        recs.push(out);
      }
    }
    recs = recs.filter(r => r.Programme);
    setContractors(recs);
    // Class goes by species name, taken from the first record with that name.
    const classes = {};
    for (const r of recs) if (r.Species && !(r.Species in classes)) classes[r.Species] = speciesClass(r.SpeciesID);
    return { recs, classes, cols, years: unique(recs.map(r => r.FinYr)) };
  }

  const optionsBios = d => ({
    year:       asOptions(d.years),
    area:       asOptions(unique(d.recs.map(r => r.Area))),
    programme:  asOptions(PROGRAMMES.filter(p => d.recs.some(r => r.Programme === p))),
    species:    asOptions(unique(d.recs.map(r => r.Species)).filter(s => d.classes[s] !== "Other")),
    contractor: asOptions(unique(d.recs.map(r => r.Contractor))),
    age:        AGE_OPTIONS,
    baseSite:   asOptions(unique(d.recs.map(r => r.BaseSiteID)))
  });

  // Age class only applies to points: tracks and areas don't record it, so they are left alone.
  function matchBios(r, f, skip) {
    if (f.year && !skip?.year && r.FinYr !== f.year) return false;
    if (f.area && r.Area !== f.area) return false;
    if (f.programme && r.Programme !== f.programme) return false;
    if (f.species && r.Species !== f.species) return false;
    if (f.contractor && r.Contractor !== f.contractor) return false;
    if (f.baseSite && !r.BaseSiteID.toLowerCase().includes(f.baseSite.trim().toLowerCase())) return false;
    if (f.age && r.geom === "point" && !(r.ages ? r.ages[f.age] > 0 : r.Age === f.age)) return false;
    return true;
  }

  function whereBios(d, f) {
    const out = {};
    for (const bucket in BIOS_GEOM) {
      const recs = d.recs.filter(r => r.bucket === bucket), cols = d.cols[bucket];
      // Aerial points have a count per age class instead of one age class, and surveys don't count.
      const special = key => {
        if (key !== "age" || BIOS_GEOM[bucket] !== "point" || cols.age || !cols[f.age]) return null;
        const survey = cols.activity && inList(cols.activity, recs.map(r => r.src[cols.activity]).filter(v => /^\s*survey\s*$/i.test(v)));
        return `${cols[f.age]} > 0` + (survey && survey !== "1=0" ? ` AND (${cols.activity} IS NULL OR NOT ${survey})` : "");
      };
      // Programme always applies: work outside the two programmes isn't shown.
      out[bucket] = layerFilter(recs, cols, matchBios, f, ["programme"], special);
    }
    return out;
  }

  function summariseBios(d, f) {
    const recs = d.recs.filter(r => matchBios(r, f)), allYears = d.recs.filter(r => matchBios(r, f, { year: true }));
    const pts = recs.filter(r => r.geom === "point"), ptsAllYears = allYears.filter(r => r.geom === "point");
    const linesAllYears = allYears.filter(r => r.geom === "line");
    // With an age class chosen, count only that age from points that hold all three.
    const plants = r => f.age && r.ages ? r.ages[f.age] : r.plants;
    const ageTotal = a => Math.round(sum(pts, r => r.ages ? (f.age && f.age !== a ? 0 : r.ages[a]) : r.Age === a ? r.plants : 0));

    // RPMP species get their own bar. Everything else is added into one "Other" bar.
    const tot = {};
    for (const r of pts) { const v = plants(r); if (r.Species && v) tot[r.Species] = (tot[r.Species] || 0) + v; }
    const names = Object.keys(tot).sort((a, b) => tot[b] - tot[a]);
    const focus = names.filter(n => d.classes[n] !== "Other"), other = names.filter(n => d.classes[n] === "Other");
    const labels = [...focus], values = focus.map(n => Math.round(tot[n])), classes = focus.map(n => d.classes[n]);
    if (other.length) {
      labels.push(`Other (${other.length} species)`);
      values.push(Math.round(other.reduce((s, n) => s + tot[n], 0)));
      classes.push("Other");
    }

    return {
      years: d.years,
      kpis: {
        sites: countOf(recs.map(r => r.Site)), km: sum(recs, r => r.km), plants: sum(pts, plants), area: sum(recs, r => r.sqm),
        species: countOf(recs.map(r => r.SpeciesID)), contractors: countOf(recs.map(r => r.Contractor)), areas: countOf(recs.map(r => r.Area))
      },
      species: { labels, series: [{ name: "Plants controlled", values, classes }] },
      age: { labels: AGE_LABELS, series: [{ name: "Plants controlled", values: ["A", "J", "S"].map(ageTotal) }] },
      distance: stacked(linesAllYears, r => r.Contractor, r => r.FinYr, r => r.km, d.years, round2),
      effort: perYear(linesAllYears, d.years, rows => round2(sum(rows, r => r.km))),
      sitesByYear: perYear(ptsAllYears, d.years, rows => countOf(rows.map(r => r.Site))),
      plantsByYear: perYear(ptsAllYears, d.years, rows => Math.round(sum(rows, plants))),
      byArea: stacked(pts, r => r.Area || "(unspecified)", r => r.Programme, plants, PROGRAMMES, Math.round)
    };
  }

  // ── Biodiversity ──────────────────────────────────────────────────────────
  const BIOD_COMMON = ["Cont_name", "SiteID", "SiteName", "FinYr", "ProgrammeType", "ActivityType"];
  const BIOD_FIELDS = {
    points: [...BIOD_COMMON, "SpeciesID", "Age_class", "Size_of_in", "Size_sqm"],
    tracks: [...BIOD_COMMON, "Distance_Km", "Comments"]
  };
  const isAnimal = r => r.ActivityType === "Pest Animal Control";
  const noSpecies = v => isBlank(v) || v === "Null";

  // Some contractors write animal counts in the track comments ("3 rabbits, 1 hare") instead of
  // recording points. Each count found becomes an animal record so it is included in the totals.
  const ANIMAL_RE = /(\d+)\s*(?:x\s*)?(rabbit|hare|hedgehog|possum|deer|goat|pig|cat|stoat|weasel|ferret|mustelid|wallaby|rat|magpie)s?/gi;
  function animalsInComments(tracks) {
    const out = [];
    for (const t of tracks) {
      if (noSpecies(t.Comments)) continue;
      for (const m of String(t.Comments).matchAll(ANIMAL_RE)) {
        const sp = m[2].toLowerCase(), { Comments, Distance_Km, ...rest } = t;
        out.push({ ...rest, geom: "point", fromComment: true, SpeciesID: sp[0].toUpperCase() + sp.slice(1), Size_of_in: parseInt(m[1], 10) });
      }
    }
    return out;
  }

  // raw = { points: [...], tracks: [...] }
  function prepareBiod(raw) {
    const points = (raw.points || []).map(r => ({ ...trimmed(r), bucket: "points", geom: "point", oid: r.OBJECTID, src: r }));
    const tracks = (raw.tracks || []).map(r => ({ ...trimmed(r), bucket: "tracks", geom: "line", oid: r.OBJECTID, src: r }));
    setContractors([...points, ...tracks]);
    return {
      plants: points.filter(r => !isAnimal(r)),
      animals: [...points.filter(isAnimal), ...animalsInComments(tracks)],
      tracks,
      years: unique([...points, ...tracks].map(r => r.FinYr))
    };
  }

  function optionsBiod(d) {
    const recs = [...d.plants, ...d.animals, ...d.tracks], names = {};
    for (const r of recs) if (!isBlank(r.SiteID) && !(r.SiteID in names)) names[r.SiteID] = r.SiteName || r.SiteID;
    return {
      year:       asOptions(d.years),
      site:       Object.keys(names).sort((a, b) => byText(names[a], names[b])).map(id => ({ value: id, text: `${names[id]} (${id})` })),
      programme:  asOptions(unique(recs.map(r => r.ProgrammeType))),
      activity:   asOptions(unique(recs.map(r => r.ActivityType))),
      contractor: asOptions(unique(recs.map(r => r.Contractor))),
      species:    asOptions(unique([...d.plants, ...d.animals].map(r => r.SpeciesID).filter(s => !noSpecies(s)))),
      age:        AGE_OPTIONS
    };
  }

  // Species and age class only apply to points: tracks don't record them, so they are left alone.
  function matchBiod(r, f, skip) {
    if (f.year && !skip?.year && String(r.FinYr) !== f.year) return false;
    if (f.site && String(r.SiteID) !== f.site) return false;
    if (f.programme && String(r.ProgrammeType) !== f.programme) return false;
    if (f.activity && String(r.ActivityType) !== f.activity) return false;
    if (f.contractor && r.Contractor !== f.contractor) return false;
    if (r.geom === "point") {
      if (f.species && String(r.SpeciesID) !== f.species) return false;
      if (f.age && ageCode(r.Age_class) !== f.age) return false;
    }
    return true;
  }

  function whereBiod(d, f) {
    const cols = { year: "FinYr", contractor: "Cont_name", site: "SiteID", programme: "ProgrammeType", activity: "ActivityType" };
    const points = [...d.plants, ...d.animals].filter(r => !r.fromComment);   // comment counts have no point on the map
    return {
      points: layerFilter(points, { ...cols, species: "SpeciesID", age: "Age_class" }, matchBiod, f, []),
      tracks: layerFilter(d.tracks, cols, matchBiod, f, [])
    };
  }

  function summariseBiod(d, f) {
    const now = r => matchBiod(r, f), anyYear = r => matchBiod(r, f, { year: true });
    const plants = d.plants.filter(now), animals = d.animals.filter(now), tracks = d.tracks.filter(now);
    const plantsAllYears = d.plants.filter(anyYear), tracksAllYears = d.tracks.filter(anyYear);
    const all = [...plants, ...animals, ...tracks], size = r => r.Size_of_in, km = r => r.Distance_Km;

    // Top 15 species, the rest added into one "Other" bar.
    const tot = {};
    for (const r of plants) if (!noSpecies(r.SpeciesID)) tot[r.SpeciesID] = (tot[r.SpeciesID] || 0) + (Number(size(r)) || 0);
    const names = Object.keys(tot).sort((a, b) => tot[b] - tot[a]), rest = names.slice(15);
    const labels = names.slice(0, 15), values = labels.map(n => round2(tot[n])), classes = labels.map(() => "Species");
    if (rest.length) {
      labels.push(`Other (${rest.length} species)`);
      values.push(round2(rest.reduce((s, n) => s + tot[n], 0)));
      classes.push("Other");
    }

    const animalWork = [...animals, ...tracks.filter(isAnimal)];
    return {
      years: d.years,
      kpis: {
        sites: countOf(all.map(r => r.SiteID)), km: sum(tracks, km), plants: sum(plants, size), animals: sum(animals, size),
        area: sum(plants, r => r.Size_sqm), species: countOf(plants.map(r => r.SpeciesID).filter(s => !noSpecies(s))),
        contractors: countOf(all.map(r => r.Contractor))
      },
      species: { labels, series: [{ name: "Plants controlled", values, classes }] },
      age: { labels: AGE_LABELS, series: [{ name: "Plants controlled",
             values: ["A", "J", "S"].map(a => round2(sum(plants, r => ageCode(r.Age_class) === a ? size(r) : 0))) }] },
      distance: stacked(tracksAllYears, r => r.Contractor, r => r.FinYr, km, d.years, round2),
      effort: perYear(tracksAllYears, d.years, rows => round2(sum(rows, km))),
      speciesByYear: perYear(plantsAllYears, d.years, rows => countOf(rows.map(r => r.SpeciesID).filter(s => !noSpecies(s)))),
      plantsByYear: perYear(plantsAllYears, d.years, rows => round2(sum(rows, size))),
      animals: stacked(animals.filter(r => !noSpecies(r.SpeciesID)), r => r.SpeciesID, r => r.FinYr, size, d.years, round2),
      animalNote: { count: sum(animals, size), records: animals.length, km: sum(tracks.filter(isAnimal), km),
                    contractors: countOf(animalWork.map(r => r.Contractor)) }
    };
  }

  root.Rules = {
    bios: {
      fields: Object.fromEntries(Object.keys(BIOS_GEOM).map(b => [b, BIOS_FIELDS])), exactFields: false,
      prepare: prepareBios, options: optionsBios, match: matchBios, where: whereBios, summarise: summariseBios
    },
    biod: {
      fields: BIOD_FIELDS, exactFields: true,
      prepare: prepareBiod, options: optionsBiod, match: matchBiod, where: whereBiod, summarise: summariseBiod
    }
  };
})(typeof window !== "undefined" ? window : globalThis);
